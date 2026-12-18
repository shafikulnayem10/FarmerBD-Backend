import { Transform } from 'class-transformer';
import { IsBoolean, IsEnum, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../common/dtos/pagination-query.dto.js';
import { PaymentPurpose, PaymentTransactionStatus } from '../../common/enums/payment.enums.js';
import { trim } from '../../common/transformers/trim.transformer.js';

export class AdminPaymentsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(PaymentTransactionStatus)
  status?: PaymentTransactionStatus;

  @IsOptional()
  @IsEnum(PaymentPurpose)
  purpose?: PaymentPurpose;

  /** Only payments that need an admin (on hold or refund pending). */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean()
  attention?: boolean;
}

export class ReleasePaymentDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class MarkRefundedDto {
  /** Refund reference from the payment gateway dashboard (e.g. a Stripe re_... id). */
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  refundRef!: string;
}
