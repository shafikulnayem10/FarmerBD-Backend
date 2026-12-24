import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { AddressesService } from '../buyers/addresses.service.js';
import { BuyersService } from '../buyers/buyers.service.js';
import { ProductStatus } from '../common/enums/product-status.enum.js';
import { roundMoney, roundQuantity } from '../common/utils/money.js';
import { PricingService } from '../pricing/pricing.service.js';
import { Product } from '../products/entities/product.entity.js';
import { PublicProductScope } from '../products/public-product-scope.js';
import { AddCartItemDto } from './dtos/add-cart-item.dto.js';
import { UpdateCartItemDto } from './dtos/update-cart-item.dto.js';
import { CartItem } from './entities/cart-item.entity.js';
import { Cart } from './entities/cart.entity.js';

export const MAX_CART_ITEMS = 50;

export interface CartGroup {
  farmerId: string;
  farmName: string | null;
  farmerDistrict: string | null;
  items: Record<string, unknown>[];
  subtotal: number;
  deliveryFee: number | null;
  deliveryDistanceKm: number | null;
  deliveryMessage: string | null;
  /** Machine-readable reason when deliveryFee is null (e.g. FUEL_PRICE_UNAVAILABLE). */
  deliveryErrorCode: string | null;
}

@Injectable()
export class CartService {
  constructor(
    @InjectRepository(Cart)
    private readonly cartRepo: Repository<Cart>,
    @InjectRepository(CartItem)
    private readonly itemRepo: Repository<CartItem>,
    private readonly buyersService: BuyersService,
    private readonly addressesService: AddressesService,
    private readonly pricing: PricingService,
    private readonly scope: PublicProductScope,
  ) {}

  /**
   * Cart with live delivery quotes from PricingService (the same formula used
   * at checkout). Fees are an estimate here; checkout re-quotes and snapshots.
   */
  async getCart(userId: string, addressId?: string) {
    const cart = await this.getOrCreateCart(userId);
    const items = await this.itemRepo.find({
      where: { cartId: cart.id },
      relations: { product: { farmer: true } },
      withDeleted: true,
      order: { createdAt: 'ASC' },
    });
    const visible = await this.scope.visibleIds(
      this.itemRepo.manager,
      items.map((item) => item.productId),
    );
    const address = addressId
      ? await this.addressesService.findOwnAddress(userId, addressId)
      : await this.addressesService.getDefaultAddress(userId);
    const addressDistrict = address ? address.district : null;

    const groups: CartGroup[] = [];
    let unavailableCount = 0;
    for (const item of items) {
      const product = item.product;
      let group = groups.find((g) => g.farmerId === product.farmerId);
      if (!group) {
        group = {
          farmerId: product.farmerId,
          farmName: product.farmer.farmName,
          farmerDistrict: product.farmer.district,
          items: [],
          subtotal: 0,
          deliveryFee: null,
          deliveryDistanceKm: null,
          deliveryMessage: null,
          deliveryErrorCode: null,
        };
        groups.push(group);
      }
      const isAvailable =
        visible.has(product.id) &&
        product.status === ProductStatus.ACTIVE &&
        item.quantity >= product.minOrderQuantity &&
        item.quantity <= product.availableQuantity;
      const lineTotal = roundMoney(product.pricePerUnit * item.quantity);
      group.items.push({
        id: item.id,
        productId: product.id,
        name: product.name,
        unit: product.unit,
        pricePerUnit: product.pricePerUnit,
        quantity: item.quantity,
        lineTotal,
        minOrderQuantity: product.minOrderQuantity,
        availableQuantity: visible.has(product.id) ? product.availableQuantity : 0,
        isAvailable,
        unavailableReason: isAvailable ? null : this.unavailableReason(product, item.quantity, visible.has(product.id)),
      });
      if (isAvailable) {
        group.subtotal = roundMoney(group.subtotal + lineTotal);
      } else {
        unavailableCount += 1;
      }
    }

    let itemsTotal = 0;
    let deliveryTotal = 0;
    let allPriced = Boolean(addressDistrict);
    for (const group of groups) {
      itemsTotal = roundMoney(itemsTotal + group.subtotal);
      if (!addressDistrict || group.subtotal === 0) {
        continue;
      }
      try {
        const quote = await this.pricing.quoteDeliveryFee(
          this.itemRepo.manager,
          group.farmerDistrict,
          addressDistrict,
        );
        group.deliveryFee = quote.fee;
        group.deliveryDistanceKm = quote.distanceKm;
        deliveryTotal = roundMoney(deliveryTotal + quote.fee);
      } catch (error) {
        if (!(error instanceof ConflictException)) throw error;
        // Never invent a fee: show none and explain why (Stage 2 section 4).
        allPriced = false;
        const body = error.getResponse() as { message?: string; code?: string };
        group.deliveryMessage = body.message ?? 'Delivery cannot be priced';
        group.deliveryErrorCode = body.code ?? null;
      }
    }

    return {
      id: cart.id,
      addressId: address?.id ?? null,
      deliveryDistrict: addressDistrict,
      groups,
      itemsTotal,
      deliveryTotal: allPriced ? deliveryTotal : null,
      grandTotal: allPriced ? roundMoney(itemsTotal + deliveryTotal) : null,
      unavailableCount,
      feeIsEstimate: true,
      message: !addressDistrict
        ? 'Add a default delivery address to see the delivery fee'
        : allPriced
          ? null
          : 'Delivery fee for some farmers cannot be calculated right now',
    };
  }

  async addItem(userId: string, dto: AddCartItemDto) {
    await this.withLockedCart(userId, async (manager, cartId) => {
      const product = await manager.findOne(Product, { where: { id: dto.productId } });
      if (!product || !(await this.scope.isPublic(manager, product.id))) {
        throw new NotFoundException('Product not found');
      }
      if (product.status !== ProductStatus.ACTIVE) {
        throw new ConflictException({ message: 'This product is out of stock', code: 'OUT_OF_STOCK' });
      }
      const existing = await manager.findOne(CartItem, { where: { cartId, productId: product.id } });
      if (!existing && (await manager.count(CartItem, { where: { cartId } })) >= MAX_CART_ITEMS) {
        throw new BadRequestException(`A cart can hold at most ${MAX_CART_ITEMS} products`);
      }
      const newQuantity = roundQuantity(existing ? existing.quantity + dto.quantity : dto.quantity);
      this.checkQuantity(product, newQuantity);

      if (existing) {
        await manager.update(CartItem, existing.id, { quantity: newQuantity });
      } else {
        await manager.save(manager.create(CartItem, { cartId, productId: product.id, quantity: newQuantity }));
      }
    });
    return this.getCart(userId);
  }

  async updateItem(userId: string, itemId: string, dto: UpdateCartItemDto) {
    await this.withLockedCart(userId, async (manager, cartId) => {
      const item = await this.findOwnItem(manager, cartId, itemId);
      const product = await manager.findOne(Product, { where: { id: item.productId } });
      if (!product) {
        throw new NotFoundException('Product not found');
      }
      this.checkQuantity(product, dto.quantity);
      await manager.update(CartItem, item.id, { quantity: roundQuantity(dto.quantity) });
    });
    return this.getCart(userId);
  }

  async removeItem(userId: string, itemId: string) {
    await this.withLockedCart(userId, async (manager, cartId) => {
      const item = await this.findOwnItem(manager, cartId, itemId);
      await manager.delete(CartItem, item.id);
    });
    return this.getCart(userId);
  }

  async clearCart(userId: string) {
    await this.withLockedCart(userId, async (manager, cartId) => {
      await manager.delete(CartItem, { cartId });
    });
    return this.getCart(userId);
  }

  private unavailableReason(product: Product, quantity: number, isPublic: boolean) {
    if (!isPublic) return 'NO_LONGER_AVAILABLE';
    if (product.status !== ProductStatus.ACTIVE) return 'OUT_OF_STOCK';
    if (quantity < product.minOrderQuantity) return 'BELOW_MIN_ORDER';
    return 'INSUFFICIENT_STOCK';
  }

  private async getOrCreateCart(userId: string): Promise<Cart> {
    const profile = await this.buyersService.getOrCreateProfile(userId);
    const existing = await this.cartRepo.findOne({ where: { buyerId: profile.id } });
    if (existing) {
      return existing;
    }
    try {
      return await this.cartRepo.save(this.cartRepo.create({ buyerId: profile.id }));
    } catch (error) {
      const again = await this.cartRepo.findOne({ where: { buyerId: profile.id } });
      if (again) return again;
      throw error;
    }
  }

  /**
   * Runs one cart change in a transaction with the cart row locked. Checkout
   * takes the same lock, so changes and checkout happen one after another.
   */
  private async withLockedCart(userId: string, change: (manager: EntityManager, cartId: string) => Promise<void>) {
    const { id } = await this.getOrCreateCart(userId);
    await this.cartRepo.manager.transaction(async (manager) => {
      const cart = await manager.findOne(Cart, { where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!cart) {
        throw new NotFoundException('Cart not found');
      }
      await change(manager, cart.id);
    });
  }

  private async findOwnItem(manager: EntityManager, cartId: string, itemId: string) {
    const item = await manager.findOne(CartItem, { where: { id: itemId, cartId } });
    if (!item) {
      throw new NotFoundException('Cart item not found');
    }
    return item;
  }

  private checkQuantity(product: Product, quantity: number) {
    if (quantity < product.minOrderQuantity) {
      throw new BadRequestException(`Minimum order quantity for this product is ${product.minOrderQuantity}`);
    }
    if (quantity > product.availableQuantity) {
      throw new BadRequestException(`Only ${product.availableQuantity} ${product.unit} available`);
    }
  }
}