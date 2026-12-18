import type { ExecutionContext } from '@nestjs/common';

const MINUTE = 60_000;
const HOUR = 3_600_000;

/** Named limits from the Stage 2 security section, applied with @Throttle(). */
export const AUTH_LIMIT = { default: { limit: 5, ttl: MINUTE } };
export const REGISTER_LIMIT = { default: { limit: 10, ttl: MINUTE } };
export const PAYMENT_INIT_LIMIT = { default: { limit: 10, ttl: MINUTE } };
export const CHAT_LIMIT = { default: { limit: 10, ttl: MINUTE } };
export const CALLBACK_LIMIT = { default: { limit: 60, ttl: MINUTE } };
export const PRODUCT_REPORT_LIMIT = { default: { limit: 5, ttl: HOUR } };
/** Reports: 30 per hour, CSV exports 5 per hour. */
export const REPORT_LIMIT = {
  default: {
    ttl: HOUR,
    limit: (context: ExecutionContext) => {
      const request = context.switchToHttp().getRequest<{ query?: Record<string, unknown> }>();
      return request.query?.format === 'csv' ? 5 : 30;
    },
  },
};
