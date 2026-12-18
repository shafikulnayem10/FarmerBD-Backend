import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, FindOptionsWhere, LessThanOrEqual, Repository } from 'typeorm';
import { FuelType } from '../common/enums/fuel-type.enum.js';
import { todayInDhaka } from '../common/utils/dhaka-time.js';
import { DeliverySettings } from './entities/delivery-settings.entity.js';
import { DistrictLocation } from './entities/district-location.entity.js';
import { FuelPrice } from './entities/fuel-price.entity.js';
import { computeDeliveryFee, haversineKm, type DeliverySettingsValues } from './pricing-math.js';

export interface DeliveryQuote {
  fee: number;
  distanceKm: number;
  fuelPrice: number;
  fromDistrict: string;
  toDistrict: string;
  settingsSnapshot: DeliverySettingsValues;
}

export const FUEL_PRICE_UNAVAILABLE = 'FUEL_PRICE_UNAVAILABLE';

/**
 * The single source of delivery fees. Cart estimates, checkout snapshots,
 * delivery fares, transporter earnings and ERP reports all come from
 * quoteDeliveryFee() (at checkout) and are then read from the order snapshot.
 * Reference data (districts, settings, default diesel price) is seeded by
 * migration 0002, not at application boot.
 */
@Injectable()
export class PricingService {
  constructor(
    @InjectRepository(FuelPrice)
    private readonly fuelPriceRepo: Repository<FuelPrice>,
    @InjectRepository(DeliverySettings)
    private readonly settingsRepo: Repository<DeliverySettings>,
  ) {}

  async quoteDeliveryFee(
    manager: EntityManager,
    fromDistrict: string | null,
    toDistrict: string,
  ): Promise<DeliveryQuote> {
    if (!fromDistrict) {
      throw new ConflictException({
        message: 'The farmer has no district set, so delivery cannot be priced',
        code: 'PICKUP_DISTRICT_MISSING',
      });
    }
    const [from, to] = await Promise.all([
      manager.findOne(DistrictLocation, { where: { district: fromDistrict } }),
      manager.findOne(DistrictLocation, { where: { district: toDistrict } }),
    ]);
    if (!from || !to) {
      throw new ConflictException({
        message: 'District location not found for delivery pricing',
        code: 'DISTRICT_LOCATION_MISSING',
      });
    }
    const fuelPrice = await this.findCurrentFuelPrice(manager, FuelType.DIESEL);
    if (!fuelPrice) {
      throw new ConflictException({
        message: 'Delivery cannot be priced because no diesel price is set. Please try again later.',
        code: FUEL_PRICE_UNAVAILABLE,
      });
    }
    const settings = await this.getDeliverySettings(manager);
    const settingsSnapshot: DeliverySettingsValues = {
      mileageKmPerLiter: settings.mileageKmPerLiter,
      operatingFactor: settings.operatingFactor,
      baseFare: settings.baseFare,
      minFare: settings.minFare,
      roadDistanceFactor: settings.roadDistanceFactor,
    };
    const { fee, distanceKm } = computeDeliveryFee(
      haversineKm(from, to),
      fuelPrice.pricePerLiter,
      settingsSnapshot,
    );
    return {
      fee,
      distanceKm,
      fuelPrice: fuelPrice.pricePerLiter,
      fromDistrict,
      toDistrict,
      settingsSnapshot,
    };
  }

  /** Public estimate for GET /deliveries/fare-estimate. */
  async estimate(fromDistrict: string, toDistrict: string) {
    const quote = await this.quoteDeliveryFee(this.fuelPriceRepo.manager, fromDistrict, toDistrict);
    return { fee: quote.fee, distanceKm: quote.distanceKm, fuelPrice: quote.fuelPrice };
  }

  async getCurrentFuelPrice(fuelType: FuelType = FuelType.DIESEL) {
    const price = await this.findCurrentFuelPrice(this.fuelPriceRepo.manager, fuelType);
    if (!price) {
      throw new NotFoundException('No fuel price has been set yet');
    }
    return this.toFuelPriceResponse(price);
  }

  async getFuelPriceHistory(fuelType: FuelType | undefined, page: number, limit: number) {
    const where: FindOptionsWhere<FuelPrice> = {};
    if (fuelType) {
      where.fuelType = fuelType;
    }
    const [prices, total] = await this.fuelPriceRepo.findAndCount({
      where,
      order: { effectiveFrom: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return {
      data: prices.map((price) => this.toFuelPriceResponse(price)),
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async addFuelPrice(
    manager: EntityManager,
    adminId: string,
    data: { fuelType: FuelType; pricePerLiter: number; effectiveFrom: string },
  ) {
    const existing = await manager.findOne(FuelPrice, {
      where: { fuelType: data.fuelType, effectiveFrom: data.effectiveFrom },
    });
    if (existing) {
      throw new ConflictException(`A ${data.fuelType} price already exists for ${data.effectiveFrom}`);
    }
    const price = manager.create(FuelPrice, { ...data, createdBy: adminId });
    const saved = await manager.save(price);
    return this.toFuelPriceResponse(saved);
  }

  async getDeliverySettings(manager: EntityManager = this.settingsRepo.manager) {
    const settings = await manager.findOne(DeliverySettings, { where: {} });
    if (!settings) {
      throw new NotFoundException('Delivery settings are not set up. Run the database migrations.');
    }
    return settings;
  }

  private async findCurrentFuelPrice(manager: EntityManager, fuelType: FuelType) {
    return await manager.findOne(FuelPrice, {
      where: { fuelType, effectiveFrom: LessThanOrEqual(todayInDhaka()) },
      order: { effectiveFrom: 'DESC' },
    });
  }

  private toFuelPriceResponse(price: FuelPrice) {
    return {
      id: price.id,
      fuelType: price.fuelType,
      pricePerLiter: price.pricePerLiter,
      effectiveFrom: price.effectiveFrom,
      createdBy: price.createdBy,
    };
  }
}
