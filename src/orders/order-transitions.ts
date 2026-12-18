import { OrderStatus } from '../common/enums/order-status.enum.js';

/** Who caused a transition. TRANSPORTER means "through a delivery update". */
export type ActorKind = 'SYSTEM' | 'BUYER' | 'FARMER' | 'ADMIN' | 'TRANSPORTER';

const S = OrderStatus;

/**
 * Stage 2 section 6.1 transition table. Anything not listed is rejected with 409.
 * key: `${from}>${to}` -> actors allowed to make the move.
 */
export const ORDER_TRANSITIONS: Readonly<Record<string, readonly ActorKind[]>> = {
  [`${S.PAYMENT_PENDING}>${S.PENDING}`]: ['SYSTEM'],
  [`${S.PAYMENT_PENDING}>${S.CANCELLED}`]: ['SYSTEM'],
  [`${S.PENDING}>${S.ACCEPTED}`]: ['FARMER'],
  [`${S.PENDING}>${S.REJECTED}`]: ['FARMER'],
  [`${S.PENDING}>${S.CANCELLED}`]: ['BUYER', 'ADMIN'],
  [`${S.ACCEPTED}>${S.PREPARING}`]: ['FARMER'],
  [`${S.PREPARING}>${S.READY_FOR_PICKUP}`]: ['FARMER'],
  [`${S.ACCEPTED}>${S.CANCELLED}`]: ['ADMIN'],
  [`${S.PREPARING}>${S.CANCELLED}`]: ['ADMIN'],
  [`${S.READY_FOR_PICKUP}>${S.CANCELLED}`]: ['ADMIN'],
  [`${S.READY_FOR_PICKUP}>${S.IN_TRANSIT}`]: ['TRANSPORTER'],
  [`${S.IN_TRANSIT}>${S.DELIVERED}`]: ['TRANSPORTER'],
  [`${S.IN_TRANSIT}>${S.READY_FOR_PICKUP}`]: ['TRANSPORTER'],
  [`${S.DELIVERED}>${S.COMPLETED}`]: ['BUYER', 'SYSTEM'],
};

export function allowedActors(from: OrderStatus, to: OrderStatus): readonly ActorKind[] {
  return ORDER_TRANSITIONS[`${from}>${to}`] ?? [];
}

export function canTransition(from: OrderStatus, to: OrderStatus, actor: ActorKind): boolean {
  return allowedActors(from, to).includes(actor);
}

/** Statuses an actor may move an order to from `from` (used for UI hints). */
export function nextStatuses(from: OrderStatus, actor: ActorKind): OrderStatus[] {
  return Object.values(OrderStatus).filter((to) => canTransition(from, to, actor));
}

/** Orders in these states still hold reserved stock that a cancel must give back. */
export const STOCK_HOLDING_STATUSES: readonly OrderStatus[] = [
  S.PAYMENT_PENDING,
  S.PENDING,
  S.ACCEPTED,
  S.PREPARING,
  S.READY_FOR_PICKUP,
];

export const TERMINAL_STATUSES: readonly OrderStatus[] = [S.COMPLETED, S.CANCELLED, S.REJECTED];
