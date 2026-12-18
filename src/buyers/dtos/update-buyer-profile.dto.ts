import { Transform } from 'class-transformer';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { BuyerType } from '../../common/enums/buyer-type.enum.js';
import { trim } from '../../common/transformers/trim.transformer.js';
import { BdPhone } from '../../common/validators/phone.decorator.js';

export class UpdateBuyerProfileDto {
  @IsOptional()
  @IsEnum(BuyerType)
  buyerType?: BuyerType;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  businessName?: string;

  @IsOptional()
  @BdPhone()
  phone?: string;
}
