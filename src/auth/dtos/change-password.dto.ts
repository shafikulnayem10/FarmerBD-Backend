import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { StrongPassword } from '../../common/validators/password.decorator.js';

export class ChangePasswordDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  currentPassword!: string;

  @StrongPassword()
  newPassword!: string;
}
