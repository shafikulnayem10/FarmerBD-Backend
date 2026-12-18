import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class AnalyticsRangeDto {
  @IsOptional()
  @Matches(DATE, { message: 'from must be YYYY-MM-DD' })
  from?: string;

  @IsOptional()
  @Matches(DATE, { message: 'to must be YYYY-MM-DD' })
  to?: string;
}

export class SalesAnalyticsQueryDto extends AnalyticsRangeDto {
  @IsOptional()
  @IsIn(['day', 'week', 'month'])
  groupBy?: 'day' | 'week' | 'month';
}

export class ProductAnalyticsQueryDto {
  @IsOptional()
  @IsIn(['revenue', 'quantity', 'sellThrough', 'rating', 'demand', 'name'])
  sort?: string;
}

export class DemandQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(7)
  @Max(180)
  window?: number;
}

export class PriceTrendQueryDto {
  @IsUUID()
  categoryId!: string;

  @IsString()
  @MaxLength(20)
  unit!: string;
}

export class SeasonalityQueryDto {
  @IsOptional()
  @IsUUID()
  categoryId?: string;
}
