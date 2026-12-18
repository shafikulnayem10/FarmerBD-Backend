import { Transform } from 'class-transformer';
import { IsEnum, IsIn, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength, MinLength, ValidateIf } from 'class-validator';
import { PaginationQueryDto } from '../../common/dtos/pagination-query.dto.js';
import { ProductReportReason, ProductReportStatus } from '../../common/enums/moderation.enums.js';
import { trim } from '../../common/transformers/trim.transformer.js';

export class CreateProductReportDto {
  @IsEnum(ProductReportReason)
  reason!: ProductReportReason;

  /** Required (10–1000 chars) when reason is OTHER. */
  @ValidateIf((dto: CreateProductReportDto) => dto.reason === ProductReportReason.OTHER || dto.description !== undefined)
  @Transform(trim)
  @IsString()
  @MinLength(10)
  @MaxLength(1000)
  description?: string;
}

export class AdminProductReportsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(ProductReportStatus)
  status?: ProductReportStatus;

  @IsOptional()
  @IsEnum(ProductReportReason)
  reason?: ProductReportReason;

  @IsOptional()
  @IsUUID()
  productId?: string;
}

export class UpdateProductReportStatusDto {
  @IsIn([ProductReportStatus.UNDER_REVIEW, ProductReportStatus.RESOLVED, ProductReportStatus.REJECTED])
  status!: ProductReportStatus;

  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  adminNote!: string;

  @IsOptional()
  @IsIn(['NONE', 'BLOCK_PRODUCT'])
  action?: 'NONE' | 'BLOCK_PRODUCT';
}
