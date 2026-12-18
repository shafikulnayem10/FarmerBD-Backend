import { Transform } from 'class-transformer';
import { IsEnum, IsIn, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../common/dtos/pagination-query.dto.js';
import { ModerationStatus } from '../../common/enums/moderation.enums.js';
import { ProductStatus } from '../../common/enums/product-status.enum.js';
import { trim } from '../../common/transformers/trim.transformer.js';

/** PATCH /admin/products/:id/moderation — replaces the old PATCH /admin/products/:id/status. */
export class ModerateProductDto {
  @IsIn([ModerationStatus.VISIBLE, ModerationStatus.BLOCKED])
  moderationStatus!: ModerationStatus;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;
}

export class AdminProductsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(ModerationStatus)
  moderationStatus?: ModerationStatus;

  @IsOptional()
  @IsEnum(ProductStatus)
  status?: ProductStatus;

  @IsOptional()
  @IsUUID()
  farmerId?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  search?: string;
}
