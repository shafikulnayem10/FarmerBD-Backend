import type { OrderItem } from './entities/order-item.entity.js';
import type { Order } from './entities/order.entity.js';

export interface DeliverySummary {
  id: string;
  status: string;
  transporterName: string | null;
  vehicleType: string | null;
  assignedAt: Date;
  pickedUpAt: Date | null;
  deliveredAt: Date | null;
  failureReason: string | null;
}

/**
 * redactContact: farmers do not deliver, so they get the recipient's name and
 * area but not the phone number or street address.
 */
export function toOrderResponse(
  order: Order,
  items: OrderItem[],
  delivery?: DeliverySummary | null,
  options: { redactContact?: boolean } = {},
) {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    checkoutGroupId: order.checkoutGroupId,
    status: order.status,
    farmerId: order.farmerId,
    farmName: order.farmer ? order.farmer.farmName : null,
    subtotal: order.subtotal,
    deliveryFee: order.deliveryFee,
    deliveryDistanceKm: order.deliveryDistanceKm,
    totalAmount: order.totalAmount,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    paidAt: order.paidAt,
    refundedAt: order.refundedAt,
    pickupDistrict: order.pickupDistrict,
    shipping: {
      recipientName: order.shipRecipientName,
      phone: options.redactContact ? null : order.shipPhone,
      division: order.shipDivision,
      district: order.shipDistrict,
      upazila: order.shipUpazila,
      addressLine: options.redactContact ? null : order.shipAddressLine,
    },
    note: order.note,
    rejectionReason: order.rejectionReason,
    cancellationReason: order.cancellationReason,
    deliveredAt: order.deliveredAt,
    completedAt: order.completedAt,
    items: items.map((item) => ({
      id: item.id,
      productId: item.productId,
      productName: item.productName,
      unit: item.unit,
      unitPrice: item.unitPrice,
      quantity: item.quantity,
      lineTotal: item.lineTotal,
    })),
    delivery: delivery ?? null,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}
