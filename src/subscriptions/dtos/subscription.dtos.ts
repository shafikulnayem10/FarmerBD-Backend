import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dtos/pagination-query.dto.js';
import { SubscriptionStatus, SubscriptionTier } from '../../common/enums/subscription.enums.js';
import { trim } from '../../common/transformers/trim.transformer.js';

export class SubscribeDto {
  @IsUUID()
  planId!: string;
}

export class CreatePlanDto {
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  @Matches(/^[A-Z0-9_]{3,40}$/, { message: 'code must be 3-40 characters A-Z, 0-9 or _' })
  code!: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name!: string;

  @IsEnum(SubscriptionTier)
  tier!: SubscriptionTier;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(500000)
  priceBdt!: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  durationDays?: number | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  features?: string[];
}

export class UpdatePlanDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name?: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(500000)
  priceBdt?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  durationDays?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  features?: string[];

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class AdminSubscriptionsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(SubscriptionStatus)
  status?: SubscriptionStatus;

  @IsOptional()
  @IsUUID()
  farmerId?: string;
}

export class GrantSubscriptionDto {
  @IsUUID()
  farmerId!: string;

  @IsInt()
  @Min(1)
  @Max(365)
  days!: number;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;
}
