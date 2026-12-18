import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  StreamableFile,
} from '@nestjs/common';
import { map, type Observable } from 'rxjs';
import { isPaginated } from '../utils/pagination.js';

export interface SuccessEnvelope<T> {
  success: true;
  data: T;
  meta?: unknown;
}

export function wrapResult(result: unknown): unknown {
  if (result === undefined || result instanceof StreamableFile || Buffer.isBuffer(result)) {
    return result;
  }
  if (isPaginated(result)) {
    return { success: true, data: result.data, meta: result.meta };
  }
  return { success: true, data: result ?? null };
}

/** Every successful JSON response becomes { success: true, data, meta? } (decision D4). */
@Injectable()
export class ResponseEnvelopeInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }
    return next.handle().pipe(map((result) => wrapResult(result)));
  }
}
