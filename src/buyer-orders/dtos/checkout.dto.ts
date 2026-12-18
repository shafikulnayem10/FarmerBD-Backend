import { Transform } from 'class-transformer';
import { IsEnum, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { PaymentMethod } from '../../common/enums/payment.enums.js';
import { trim } from '../../common/transformers/trim.transformer.js';

export class CheckoutDto {
  @IsUUID()
  addressId!: string;

  /** Defaults to CASH_ON_DELIVERY so older clients keep working. */
  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMethod?: PaymentMethod;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class BuyNowDto extends CheckoutDto {
  @IsUUID()
  productId!: string;

  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.001)
  @Max(1000000)
  quantity!: number;
}
