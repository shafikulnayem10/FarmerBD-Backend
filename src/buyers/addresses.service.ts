import {BadRequestException,Injectable,NotFoundException,} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Not, Repository } from 'typeorm';
import { isDistrictInDivision } from '../common/constants/bd-locations.js';
import { BuyersService } from './buyers.service.js';
import { CreateAddressDto } from './dtos/create-address.dto.js';
import { UpdateAddressDto } from './dtos/update-address.dto.js';
import { BuyerProfile } from './entities/buyer-profile.entity.js';
import { DeliveryAddress } from './entities/delivery-address.entity.js';

@Injectable()
export class AddressesService {
  constructor(
    @InjectRepository(DeliveryAddress)
    private readonly addressRepo: Repository<DeliveryAddress>,
    private readonly buyersService: BuyersService,
  ) {}

  async getMyAddresses(userId: string) {
    const profile = await this.buyersService.getOrCreateProfile(userId);
    const addresses = await this.addressRepo.find({
      where: { buyerId: profile.id },
      order: { isDefault: 'DESC', createdAt: 'DESC' },
    });
    return addresses.map((address) => this.toAddressResponse(address));
  }

  async createAddress(userId: string, dto: CreateAddressDto) {
    const profile = await this.buyersService.getOrCreateProfile(userId);
    this.checkLocation(dto.division, dto.district);

    const saved = await this.withBuyerLock(profile.id, async (addresses) => {
      const count = await addresses.count({
        where: { buyerId: profile.id },
      });

      const address = addresses.create({
        buyerId: profile.id,
        label: dto.label,
        recipientName: dto.recipientName,
        phone: dto.phone,
        division: dto.division,
        district: dto.district,
        upazila: dto.upazila,
        addressLine: dto.addressLine,
        isDefault: count === 0 || dto.isDefault === true,
      });
      const created = await addresses.save(address);

      if (created.isDefault) {
        await this.clearOtherDefaults(addresses, profile.id, created.id);
      }
      return created;
    });
    return this.toAddressResponse(saved);
  }

  async updateAddress(userId: string, addressId: string, dto: UpdateAddressDto) {
    const profile = await this.buyersService.getOrCreateProfile(userId);

    const saved = await this.withBuyerLock(profile.id, async (addresses) => {
      // Read inside the lock, so a change that just finished is not overwritten.
      const address = await this.findAddress(addresses, profile.id, addressId);

      if (dto.isDefault === false && address.isDefault) {
        throw new BadRequestException(
          'Choose another address as default instead of removing the default',
        );
      }

      address.label = dto.label ?? address.label;
      address.recipientName = dto.recipientName ?? address.recipientName;
      address.phone = dto.phone ?? address.phone;
      address.division = dto.division ?? address.division;
      address.district = dto.district ?? address.district;
      address.upazila = dto.upazila ?? address.upazila;
      address.addressLine = dto.addressLine ?? address.addressLine;
      if (dto.isDefault === true) {
        address.isDefault = true;
      }

      this.checkLocation(address.division, address.district);

      const updated = await addresses.save(address);
      if (dto.isDefault === true) {
        await this.clearOtherDefaults(addresses, updated.buyerId, updated.id);
      }
      return updated;
    });
    return this.toAddressResponse(saved);
  }

  async deleteAddress(userId: string, addressId: string) {
    const profile = await this.buyersService.getOrCreateProfile(userId);

    await this.withBuyerLock(profile.id, async (addresses) => {
      const address = await this.findAddress(addresses, profile.id, addressId);
      const wasDefault = address.isDefault;
      await addresses.remove(address);

      if (wasDefault) {
        const next = await addresses.findOne({
          where: { buyerId: profile.id },
          order: { createdAt: 'DESC' },
        });
        if (next) {
          next.isDefault = true;
          await addresses.save(next);
        }
      }
    });
    return { message: 'Address deleted successfully' };
  }

  async findOwnAddress(userId: string, addressId: string) {
    const profile = await this.buyersService.getOrCreateProfile(userId);
    return this.findAddress(this.addressRepo, profile.id, addressId);
  }

    async getDefaultAddress(userId: string) {
    const profile = await this.buyersService.getOrCreateProfile(userId);
    return await this.addressRepo.findOne({
      where: { buyerId: profile.id, isDefault: true },
    });
  }
  /**
   * Runs one address-book change as a single transaction. Holding the buyer row
   * makes a buyer's changes wait for each other, so there is exactly one default.
   * NO KEY UPDATE does not block inserts that only reference the buyer.
   */
  private withBuyerLock<T>(
    buyerId: string,
    work: (addresses: Repository<DeliveryAddress>) => Promise<T>,
  ): Promise<T> {
    return this.addressRepo.manager.transaction(async (manager) => {
      await manager.findOne(BuyerProfile, {
        where: { id: buyerId },
        select: { id: true },
        lock: { mode: 'for_no_key_update' },
      });
      return work(manager.getRepository(DeliveryAddress));
    });
  }

  private async findAddress(
    addresses: Repository<DeliveryAddress>,
    buyerId: string,
    addressId: string,
  ) {
    const address = await addresses.findOne({
      where: { id: addressId, buyerId },
    });
    if (!address) {
      throw new NotFoundException('Address not found');
    }
    return address;
  }

  private async clearOtherDefaults(
    addresses: Repository<DeliveryAddress>,
    buyerId: string,
    keepId: string,
  ) {
    await addresses.update(
      { buyerId, id: Not(keepId) },
      { isDefault: false },
    );
  }

  private checkLocation(division: string, district: string) {
    if (!isDistrictInDivision(division, district)) {
      throw new BadRequestException(
        'district does not belong to the selected division',
      );
    }
  }

  private toAddressResponse(address: DeliveryAddress) {
    return {
      id: address.id,
      label: address.label,
      recipientName: address.recipientName,
      phone: address.phone,
      division: address.division,
      district: address.district,
      upazila: address.upazila,
      addressLine: address.addressLine,
      isDefault: address.isDefault,
      createdAt: address.createdAt,
      updatedAt: address.updatedAt,
    };
  }
}