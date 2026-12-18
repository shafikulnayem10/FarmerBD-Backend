import { applyDecorators } from '@nestjs/common';
import {
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateBy,
  type ValidationOptions,
} from 'class-validator';

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 72;
export const PASSWORD_RULE_MESSAGE =
  'password must be 8-72 characters and contain at least one letter and one number';

/** bcrypt ignores everything after 72 bytes, so multi-byte text is checked by bytes too. */
export function isWithinBcryptLimit(value: unknown): boolean {
  return typeof value === 'string' && Buffer.byteLength(value, 'utf8') <= PASSWORD_MAX;
}

export function isStrongPassword(value: unknown): boolean {
  return (
    typeof value === 'string' &&
    value.length >= PASSWORD_MIN &&
    isWithinBcryptLimit(value) &&
    /[A-Za-z]/.test(value) &&
    /\d/.test(value)
  );
}

/** One password rule for register, change password and admin-created transporters. */
export function StrongPassword(options?: ValidationOptions) {
  return applyDecorators(
    IsString(options),
    MinLength(PASSWORD_MIN, { message: PASSWORD_RULE_MESSAGE }),
    MaxLength(PASSWORD_MAX, { message: PASSWORD_RULE_MESSAGE }),
    Matches(/[A-Za-z]/, { message: PASSWORD_RULE_MESSAGE }),
    Matches(/\d/, { message: PASSWORD_RULE_MESSAGE }),
    ValidateBy({
      name: 'bcryptByteLimit',
      validator: {
        validate: (value: unknown) => isWithinBcryptLimit(value),
        defaultMessage: () => 'password must be at most 72 bytes',
      },
    }),
  );
}
