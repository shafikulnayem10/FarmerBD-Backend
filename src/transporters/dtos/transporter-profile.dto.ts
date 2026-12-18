import { Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayUnique, IsArray, IsEnum, IsIn, IsNumber, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import { BD_DISTRICTS } from '../../common/constants/bd-locations.js';
import { Availability } from '../../common/enums/availability.enum.js';
import { VehicleType } from '../../common/enums/vehicle-type.enum.js';

const upper = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value);

/** PATCH /transporters/me creates the profile on first call (all fields then required). */
export class UpsertTransporterProfileDto {
  @IsOptional()
  @IsEnum(VehicleType)
  vehicleType?: VehicleType;

  @IsOptional()
  @Transform(upper)
  @IsString()
  @MinLength(3)
  @MaxLength(30)
  vehicleNumber?: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(100000)
  capacityKg?: number;

  @IsOptional()
  @Transform(upper)
  @IsString()
  @MinLength(3)
  @MaxLength(30)
  licenseNumber?: string;

  @IsOptional()
  @IsIn(BD_DISTRICTS, { message: 'baseDistrict must be a valid Bangladesh district' })
  baseDistrict?: string;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(64)
  @IsIn(BD_DISTRICTS, { each: true, message: 'each serviceDistrict must be a valid Bangladesh district' })
  serviceDistricts?: string[];
}

export class UpdateAvailabilityDto {
  @IsEnum(Availability)
  availability!: Availability;
}
