import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { QueryFailedError } from 'typeorm';
import { pgErrorCode } from '../database/pg-errors.js';

export interface ErrorBody {
  success: false;
  statusCode: number;
  error: string;
  message: string;
  code?: string;
  upgradeUrl?: string;
  details: unknown;
  path: string;
  requestId: string | null;
  timestamp: string;
}

const STATUS_NAMES: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  409: 'Conflict',
  413: 'Payload Too Large',
  415: 'Unsupported Media Type',
  422: 'Unprocessable Entity',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
};

interface MappedError {
  status: number;
  message: string;
  code?: string;
  details: unknown;
  /** Top-level link for PREMIUM_REQUIRED (Stage 2 section 8.3). */
  upgradeUrl?: string;
}

/** Maps PostgreSQL constraint errors to client errors without leaking SQL. */
export function mapDatabaseError(error: unknown): MappedError | null {
  const code = pgErrorCode(error);
  switch (code) {
    case '23505':
      return { status: 409, message: 'This record already exists', code: 'DUPLICATE', details: null };
    case '23503':
      return {
        status: 409,
        message: 'This record is linked to other data and cannot be changed this way',
        code: 'REFERENCE_CONFLICT',
        details: null,
      };
    case '23514':
      return { status: 400, message: 'A value breaks a data rule', code: 'CHECK_VIOLATION', details: null };
    case '22P02':
      return { status: 400, message: 'A value has an invalid format', code: 'INVALID_INPUT', details: null };
    case '57014':
      return {
        status: 503,
        message: 'The request took too long. Try a smaller date range.',
        code: 'QUERY_TIMEOUT',
        details: null,
      };
    default:
      return null;
  }
}

export function mapHttpException(exception: HttpException): MappedError {
  const status = exception.getStatus();
  const response = exception.getResponse();
  if (typeof response === 'string') {
    return { status, message: response, details: null };
  }
  const body = response as Record<string, unknown>;
  let message = body.message;
  let details: unknown = body.details ?? null;
  if (Array.isArray(message)) {
    details = details ?? message;
    message = 'Validation failed';
  }
  const extra: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body)) {
    if (!['message', 'details', 'error', 'statusCode', 'code'].includes(key)) {
      extra[key] = value;
    }
  }
  if (details === null && Object.keys(extra).length > 0) {
    details = extra;
  }
  return {
    status,
    message: typeof message === 'string' ? message : exception.message,
    code: typeof body.code === 'string' ? body.code : undefined,
    details,
    upgradeUrl: typeof body.upgradeUrl === 'string' ? body.upgradeUrl : undefined,
  };
}

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exception');

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const request = context.getRequest<Request>();
    const response = context.getResponse<Response>();
    if (response.headersSent) {
      return;
    }

    const requestIdHeader = request.headers['x-request-id'];
    const requestId = typeof requestIdHeader === 'string' ? requestIdHeader : null;

    let mapped: MappedError;
    if (exception instanceof HttpException) {
      mapped = mapHttpException(exception);
    } else if (exception instanceof QueryFailedError || pgErrorCode(exception)) {
      mapped = mapDatabaseError(exception) ?? {
        status: HttpStatus.INTERNAL_SERVER_ERROR,
        message: 'Something went wrong',
        details: null,
      };
    } else {
      mapped = { status: HttpStatus.INTERNAL_SERVER_ERROR, message: 'Something went wrong', details: null };
    }

    if (mapped.status >= 500) {
      // Stack traces stay in the log; the client only gets the request id.
      this.logger.error(
        `${request.method} ${request.originalUrl} [${requestId}] ${
          exception instanceof Error ? exception.message : String(exception)
        }`,
        exception instanceof Error ? exception.stack : undefined,
      );
      if (mapped.status === 500) {
        mapped.message = `Something went wrong. Quote request id ${requestId ?? 'unknown'} when reporting it.`;
        mapped.details = null;
      }
    }

    const body: ErrorBody = {
      success: false,
      statusCode: mapped.status,
      error: STATUS_NAMES[mapped.status] ?? 'Error',
      message: mapped.message,
      ...(mapped.code ? { code: mapped.code } : {}),
      ...(mapped.upgradeUrl ? { upgradeUrl: mapped.upgradeUrl } : {}),
      details: mapped.details,
      path: request.originalUrl ?? request.url,
      requestId,
      timestamp: new Date().toISOString(),
    };
    response.status(mapped.status).json(body);
  }
}
