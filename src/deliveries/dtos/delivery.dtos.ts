import { Transform } from 'class-transformer';
import { IsDateString, IsEnum, IsIn, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength, ValidateIf } from 'class-validator';
import { PaginationQueryDto } from '../../common/dtos/pagination-query.dto.js';
import { DeliveryStatus } from '../../common/enums/delivery-status.enum.js';
import { trim } from '../../common/transformers/trim.transformer.js';

export class UpdateDeliveryStatusDto {
  @IsIn([DeliveryStatus.PICKED_UP, DeliveryStatus.IN_TRANSIT, DeliveryStatus.DELIVERED, DeliveryStatus.FAILED], {
    message: 'status must be one of PICKED_UP, IN_TRANSIT, DELIVERED, FAILED',
  })
  status!: DeliveryStatus;

  /** Required when status is FAILED. */
  @ValidateIf((dto: UpdateDeliveryStatusDto) => dto.status === DeliveryStatus.FAILED || dto.reason !== undefined)
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'reason is required when a delivery fails' })
  @MaxLength(500)
  reason?: string;
}

export class DeclineDeliveryDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class DeliveriesQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(DeliveryStatus)
  status?: DeliveryStatus;
}

export class AdminDeliveriesQueryDto extends DeliveriesQueryDto {
  @IsOptional()
  @IsUUID()
  transporterId?: string;

  @IsOptional()
  @IsUUID()
  orderId?: string;
}

export class EarningsQueryDto {
  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;
}

export class AdminAssignDto {
  @IsUUID()
  transporterId!: string;
}
