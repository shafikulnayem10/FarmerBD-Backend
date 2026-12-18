import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { Role } from '../../common/enums/role.enum.js';
import { trim } from '../../common/transformers/trim.transformer.js';
import { StrongPassword } from '../../common/validators/password.decorator.js';
import { BdPhone } from '../../common/validators/phone.decorator.js';

export class RegisterDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  fullName!: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @MaxLength(150)
  email!: string;

  @BdPhone()
  phone!: string;

  @StrongPassword()
  password!: string;

  /** ADMIN cannot self-register; exactly four roles exist in FarmerBD. */
  @IsIn([Role.FARMER, Role.BUYER, Role.TRANSPORTER], {
    message: 'role must be one of FARMER, BUYER, TRANSPORTER',
  })
  role!: Role;
}
