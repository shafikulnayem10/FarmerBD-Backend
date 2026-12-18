import { OrderStatus as S } from '../common/enums/order-status.enum.js';
import { DeliveryStatus as D } from '../common/enums/delivery-status.enum.js';
import { canTransporterMove } from '../deliveries/deliveries.service.js';
import { canTransition, nextStatuses, STOCK_HOLDING_STATUSES, TERMINAL_STATUSES } from './order-transitions.js';

describe('order transitions (Stage 2 section 6.1)', () => {
  it('lets each actor make only its own moves', () => {
    expect(canTransition(S.PENDING, S.ACCEPTED, 'FARMER')).toBe(true);
    expect(canTransition(S.PENDING, S.ACCEPTED, 'BUYER')).toBe(false);
    expect(canTransition(S.PENDING, S.ACCEPTED, 'ADMIN')).toBe(false);
    expect(canTransition(S.PENDING, S.CANCELLED, 'BUYER')).toBe(true);
    expect(canTransition(S.ACCEPTED, S.CANCELLED, 'BUYER')).toBe(false);
    expect(canTransition(S.ACCEPTED, S.CANCELLED, 'ADMIN')).toBe(true);
    expect(canTransition(S.DELIVERED, S.COMPLETED, 'BUYER')).toBe(true);
    expect(canTransition(S.DELIVERED, S.COMPLETED, 'SYSTEM')).toBe(true);
  });

  it('only the system moves PAYMENT_PENDING orders', () => {
    expect(canTransition(S.PAYMENT_PENDING, S.PENDING, 'SYSTEM')).toBe(true);
    expect(canTransition(S.PAYMENT_PENDING, S.PENDING, 'ADMIN')).toBe(false);
    expect(canTransition(S.PAYMENT_PENDING, S.CANCELLED, 'BUYER')).toBe(false);
    expect(nextStatuses(S.PAYMENT_PENDING, 'FARMER')).toEqual([]);
  });

  it('delivery-driven moves belong to the transporter path', () => {
    expect(canTransition(S.READY_FOR_PICKUP, S.IN_TRANSIT, 'TRANSPORTER')).toBe(true);
    expect(canTransition(S.READY_FOR_PICKUP, S.IN_TRANSIT, 'FARMER')).toBe(false);
    expect(canTransition(S.IN_TRANSIT, S.READY_FOR_PICKUP, 'TRANSPORTER')).toBe(true);
    expect(canTransition(S.IN_TRANSIT, S.DELIVERED, 'TRANSPORTER')).toBe(true);
  });

  it('terminal states have no exits and do not hold stock', () => {
    for (const status of TERMINAL_STATUSES) {
      for (const actor of ['SYSTEM', 'BUYER', 'FARMER', 'ADMIN', 'TRANSPORTER'] as const) {
        expect(nextStatuses(status, actor)).toEqual([]);
      }
      expect(STOCK_HOLDING_STATUSES).not.toContain(status);
    }
    expect(STOCK_HOLDING_STATUSES).not.toContain(S.IN_TRANSIT);
  });
});

describe('delivery transitions (Stage 2 section 6.2)', () => {
  it('follows ASSIGNED -> PICKED_UP -> IN_TRANSIT -> DELIVERED', () => {
    expect(canTransporterMove(D.ASSIGNED, D.PICKED_UP)).toBe(true);
    expect(canTransporterMove(D.PICKED_UP, D.IN_TRANSIT)).toBe(true);
    expect(canTransporterMove(D.PICKED_UP, D.DELIVERED)).toBe(true);
    expect(canTransporterMove(D.IN_TRANSIT, D.DELIVERED)).toBe(true);
  });
  it('rejects skipping pickup and leaving terminal states', () => {
    expect(canTransporterMove(D.ASSIGNED, D.DELIVERED)).toBe(false);
    expect(canTransporterMove(D.ASSIGNED, D.IN_TRANSIT)).toBe(false);
    expect(canTransporterMove(D.DELIVERED, D.FAILED)).toBe(false);
    expect(canTransporterMove(D.FAILED, D.ASSIGNED)).toBe(false);
  });
});
