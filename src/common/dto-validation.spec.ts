import { ValidationPipe, type ArgumentMetadata } from '@nestjs/common';
import { RegisterDto } from '../auth/dtos/register.dto.js';
import { BuyNowDto, CheckoutDto } from '../buyer-orders/dtos/checkout.dto.js';
import { AddCartItemDto } from '../cart/dtos/add-cart-item.dto.js';
import { UpdateDeliveryStatusDto } from '../deliveries/dtos/delivery.dtos.js';
import { CreateProductDto } from '../products/dtos/create-product.dto.js';
import { UpdateStockDto } from '../products/dtos/update-stock.dto.js';
import { buildValidationPipe, ValidationFailedException } from './pipes/validation.js';

/** Runs the same global pipe the app uses, so these rules are what the API enforces. */
const pipe: ValidationPipe = buildValidationPipe();
const UUID = '0f8fad5b-d9cb-469f-a165-70867728950e';

async function check(metatype: ArgumentMetadata['metatype'], value: unknown): Promise<{ ok: boolean; fields: string[] }> {
  try {
    await pipe.transform(value, { type: 'body', metatype, data: '' });
    return { ok: true, fields: [] };
  } catch (error) {
    if (error instanceof ValidationFailedException) {
      return { ok: false, fields: error.details.map((d) => d.field) };
    }
    throw error;
  }
}

const goodRegister = { fullName: 'Karim', email: 'Karim@Example.com', phone: '01712345678', password: 'Str0ng!Pass', role: 'FARMER' };

describe('Registration rules', () => {
  it('accepts the three self-service roles', async () => {
    for (const role of ['FARMER', 'BUYER', 'TRANSPORTER']) {
      expect((await check(RegisterDto, { ...goodRegister, role })).ok).toBe(true);
    }
  });

  it('rejects ADMIN and roles that do not exist (no WHOLESALER/RETAILER)', async () => {
    for (const role of ['ADMIN', 'WHOLESALER', 'RETAILER', '']) {
      expect(await check(RegisterDto, { ...goodRegister, role })).toEqual({ ok: false, fields: ['role'] });
    }
  });

  it('rejects mass-assignment of server-owned fields', async () => {
    const result = await check(RegisterDto, { ...goodRegister, status: 'ACTIVE', id: UUID, tokenVersion: 9 });
    expect(result.ok).toBe(false);
    expect(result.fields).toEqual(expect.arrayContaining(['status', 'id', 'tokenVersion']));
  });

  it('rejects weak passwords and non-Bangladeshi phone numbers', async () => {
    expect((await check(RegisterDto, { ...goodRegister, password: 'password' })).fields).toContain('password');
    expect((await check(RegisterDto, { ...goodRegister, phone: '12345' })).fields).toContain('phone');
  });
});

describe('Product and stock rules', () => {
  const good = { name: 'Potato', categoryId: UUID, unit: 'KG', pricePerUnit: 40, availableQuantity: 100 };

  it('accepts a valid product', async () => {
    expect((await check(CreateProductDto, good)).ok).toBe(true);
  });

  it('rejects zero/negative prices, negative stock and too many decimals', async () => {
    expect((await check(CreateProductDto, { ...good, pricePerUnit: 0 })).fields).toContain('pricePerUnit');
    expect((await check(CreateProductDto, { ...good, pricePerUnit: 10.555 })).fields).toContain('pricePerUnit');
    expect((await check(CreateProductDto, { ...good, availableQuantity: -1 })).fields).toContain('availableQuantity');
    expect((await check(UpdateStockDto, { availableQuantity: -5 })).fields).toContain('availableQuantity');
  });

  it('never lets a farmer set farmerId, status or moderation on create', async () => {
    const result = await check(CreateProductDto, { ...good, farmerId: UUID, status: 'ACTIVE', moderationStatus: 'VISIBLE' });
    expect(result.fields).toEqual(expect.arrayContaining(['farmerId', 'status', 'moderationStatus']));
  });
});

describe('Cart and checkout rules (prices are never accepted from the client)', () => {
  it('cart items take only productId and quantity', async () => {
    expect((await check(AddCartItemDto, { productId: UUID, quantity: 2 })).ok).toBe(true);
    expect((await check(AddCartItemDto, { productId: UUID, quantity: 0 })).fields).toContain('quantity');
    expect((await check(AddCartItemDto, { productId: UUID, quantity: 2, price: 1 })).fields).toContain('price');
  });

  it('checkout rejects client-supplied totals, fees and payment status', async () => {
    const result = await check(CheckoutDto, { addressId: UUID, paymentMethod: 'SSLCOMMERZ', total: 1, deliveryFee: 0, paymentStatus: 'PAID' });
    expect(result.fields).toEqual(expect.arrayContaining(['total', 'deliveryFee', 'paymentStatus']));
  });

  it('only COD and SSLCOMMERZ are payment methods', async () => {
    expect((await check(CheckoutDto, { addressId: UUID, paymentMethod: 'BKASH' })).fields).toContain('paymentMethod');
    expect((await check(BuyNowDto, { addressId: UUID, productId: UUID, quantity: 1 })).ok).toBe(true);
  });
});

describe('Delivery status rules', () => {
  it('a FAILED delivery needs a reason', async () => {
    expect((await check(UpdateDeliveryStatusDto, { status: 'FAILED' })).fields).toContain('reason');
    expect((await check(UpdateDeliveryStatusDto, { status: 'FAILED', reason: 'Buyer not reachable' })).ok).toBe(true);
  });

  it('a transporter cannot set ASSIGNED or CANCELLED directly', async () => {
    for (const status of ['ASSIGNED', 'CANCELLED', 'DECLINED']) {
      expect((await check(UpdateDeliveryStatusDto, { status })).fields).toContain('status');
    }
  });
});
