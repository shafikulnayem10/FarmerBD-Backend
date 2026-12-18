import { IsIn } from 'class-validator';
import { OrderStatus } from '../../common/enums/order-status.enum.js';

/** Farmers move ACCEPTED -> PREPARING -> READY_FOR_PICKUP. Delivery is the transporter's job. */
export class UpdateOrderStatusDto {
  @IsIn([OrderStatus.PREPARING, OrderStatus.READY_FOR_PICKUP], {
    message: 'status must be one of PREPARING, READY_FOR_PICKUP',
  })
  status!: OrderStatus.PREPARING | OrderStatus.READY_FOR_PICKUP;
}
