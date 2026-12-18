import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { Matches } from 'class-validator';
import { BD_PHONE_PATTERN, normalizeBdPhone } from '../utils/phone.js';

export const PHONE_RULE_MESSAGE =
  'phone must be a Bangladesh mobile number such as 01712345678 or +8801712345678';

/** Normalizes +8801XXXXXXXXX / 01XXXXXXXXX to 01XXXXXXXXX, then validates it. */
export function BdPhone() {
  return applyDecorators(
    Transform(({ value }: { value: unknown }) => normalizeBdPhone(value)),
    Matches(BD_PHONE_PATTERN, { message: PHONE_RULE_MESSAGE }),
  );
}
