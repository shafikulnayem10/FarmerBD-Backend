import { IsIn } from 'class-validator';
import { BD_DISTRICTS } from '../../common/constants/bd-locations.js';

export class FareEstimateQueryDto {
  @IsIn(BD_DISTRICTS, { message: 'from must be a valid Bangladesh district' })
  from!: string;

  @IsIn(BD_DISTRICTS, { message: 'to must be a valid Bangladesh district' })
  to!: string;
}
