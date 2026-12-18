import { AdminActionLog } from '../admin/entities/admin-action-log.entity.js';
import { BuyerProfile } from '../buyers/entities/buyer-profile.entity.js';
import { DeliveryAddress } from '../buyers/entities/delivery-address.entity.js';
import { CartItem } from '../cart/entities/cart-item.entity.js';
import { Cart } from '../cart/entities/cart.entity.js';
import { Category } from '../categories/entities/category.entity.js';
import { ChatConversation } from '../chatbot/entities/chat-conversation.entity.js';
import { ChatMessage } from '../chatbot/entities/chat-message.entity.js';
import { Delivery } from '../deliveries/entities/delivery.entity.js';
import { FarmerProfile } from '../farmers/entities/farmer-profile.entity.js';
import { Notification } from '../notifications/entities/notification.entity.js';
import { CheckoutGroup } from '../orders/entities/checkout-group.entity.js';
import { OrderItem } from '../orders/entities/order-item.entity.js';
import { OrderStatusHistory } from '../orders/entities/order-status-history.entity.js';
import { Order } from '../orders/entities/order.entity.js';
import { PaymentEvent } from '../payments/entities/payment-event.entity.js';
import { PaymentTransaction } from '../payments/entities/payment-transaction.entity.js';
import { DeliverySettings } from '../pricing/entities/delivery-settings.entity.js';
import { DistrictLocation } from '../pricing/entities/district-location.entity.js';
import { FuelPrice } from '../pricing/entities/fuel-price.entity.js';
import { ProductReport } from '../product-reports/entities/product-report.entity.js';
import { ProductImage } from '../products/entities/product-image.entity.js';
import { Product } from '../products/entities/product.entity.js';
import { StockAdjustment } from '../products/entities/stock-adjustment.entity.js';
import { Review } from '../reviews/entities/review.entity.js';
import { FarmerSubscription } from '../subscriptions/entities/farmer-subscription.entity.js';
import { SubscriptionPlan } from '../subscriptions/entities/subscription-plan.entity.js';
import { TransporterProfile } from '../transporters/entities/transporter-profile.entity.js';
import { Users } from '../users/entities/users.entity.js';
import { WishlistItem } from '../wishlist/entities/wishlist-item.entity.js';

/** Every entity, listed explicitly so the CLI and tests need no glob loading in ESM. */
export const ALL_ENTITIES = [
  Users,
  FarmerProfile,
  BuyerProfile,
  TransporterProfile,
  DeliveryAddress,
  Category,
  Product,
  ProductImage,
  StockAdjustment,
  Cart,
  CartItem,
  CheckoutGroup,
  Order,
  OrderItem,
  OrderStatusHistory,
  Delivery,
  Notification,
  FuelPrice,
  DeliverySettings,
  DistrictLocation,
  AdminActionLog,
  PaymentTransaction,
  PaymentEvent,
  Review,
  WishlistItem,
  ProductReport,
  SubscriptionPlan,
  FarmerSubscription,
  ChatConversation,
  ChatMessage,
];
