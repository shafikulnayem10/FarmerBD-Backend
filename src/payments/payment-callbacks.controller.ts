import { Body, Controller, HttpCode, Post, Res, ServiceUnavailableException } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { PaymentEventSource } from '../common/enums/payment.enums.js';
import { CALLBACK_LIMIT } from '../common/throttle/limits.js';
import { PaymentsService } from './payments.service.js';

/**
 * Public SSLCommerz endpoints. The browser ones end with a 303 redirect to the
 * frontend result page, which then reads the real status from the API; the
 * posted status itself is never trusted.
 */
@Controller('payments/sslcommerz')
@Throttle(CALLBACK_LIMIT)
export class PaymentCallbacksController {
  constructor(private readonly payments: PaymentsService) {}

  @Post('success')
  success(@Body() body: Record<string, unknown>, @Res() res: Response) {
    return this.browser(PaymentEventSource.SUCCESS, body, res);
  }

  @Post('fail')
  fail(@Body() body: Record<string, unknown>, @Res() res: Response) {
    return this.browser(PaymentEventSource.FAIL, body, res);
  }

  @Post('cancel')
  cancel(@Body() body: Record<string, unknown>, @Res() res: Response) {
    return this.browser(PaymentEventSource.CANCEL, body, res);
  }

  @Post('ipn')
  @HttpCode(200)
  async ipn(@Body() body: Record<string, unknown>) {
    const result = await this.payments.processNotification(PaymentEventSource.IPN, body);
    if (result.note === 'VALIDATION_UNAVAILABLE') {
      // A 200 would tell SSLCommerz the notice was handled, but nothing was verified or saved as paid.
      throw new ServiceUnavailableException({
        message: 'The payment could not be verified with SSLCommerz yet',
        code: 'PAYMENT_VERIFICATION_UNAVAILABLE',
      });
    }
    return { received: true };
  }

  private async browser(source: PaymentEventSource, body: Record<string, unknown>, res: Response) {
    let query = 'status=unknown';
    try {
      const result = await this.payments.processNotification(source, body);
      if (result.resultQuery) query = result.resultQuery;
    } catch {
      // The IPN or the expiry job will finish the work; the result page polls the API.
      query = 'status=processing';
    }
    res.redirect(303, `${this.payments.frontendUrl}/payment/result?${query}`);
  }
}