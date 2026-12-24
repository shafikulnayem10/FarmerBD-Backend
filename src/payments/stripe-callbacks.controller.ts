import { BadRequestException, Controller, Get, Headers, HttpCode, Post, Query, Req, Res, ServiceUnavailableException } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { PaymentEventSource } from '../common/enums/payment.enums.js';
import { CALLBACK_LIMIT } from '../common/throttle/limits.js';
import { scalarText } from '../common/utils/scalar.js';
import { PaymentsService } from './payments.service.js';
import { StripeSignatureError, stripeEventToPayload, verifyStripeWebhook } from './stripe-webhook.js';

/**
 * Public Stripe endpoints. The browser ones end with a 303 redirect to the
 * frontend result page; nothing is marked paid from the browser's word, only
 * after the Checkout Session is retrieved from Stripe server-side.
 */
@Controller('payments/stripe')
@Throttle(CALLBACK_LIMIT)
export class StripeCallbacksController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly config: ConfigService,
  ) {}

  /** success_url: Stripe sends the buyer here after paying. */
  @Get('return')
  async success(@Query('tran_id') tranId: unknown, @Query('session_id') sessionId: unknown, @Res() res: Response) {
    let query = 'status=unknown';
    const tran = scalarText(tranId);
    const session = scalarText(sessionId);
    if (tran && session) {
      try {
        const result = await this.payments.processNotification(PaymentEventSource.SUCCESS, {
          tran_id: tran,
          val_id: session,
          status: 'VALID',
        });
        if (result.resultQuery) query = result.resultQuery;
      } catch {
        // The webhook or the expiry job will finish the work; the result page polls the API.
        query = 'status=processing';
      }
    }
    res.redirect(303, `${this.payments.frontendUrl}/payment/result?${query}`);
  }

  /**
   * cancel_url: the buyer left the Stripe page. The session stays payable until
   * it expires, so nothing is cancelled; "Pay" reuses the same session.
   */
  @Get('cancel')
  async cancel(@Query('tran_id') tranId: unknown, @Res() res: Response) {
    let query = 'status=unknown';
    const tran = scalarText(tranId);
    if (tran) {
      query = (await this.payments.recordBrowserReturn(tran)) ?? query;
    }
    res.redirect(303, `${this.payments.frontendUrl}/payment/result?${query}`);
  }

  /** Stripe webhook (checkout.session.* events), signed with STRIPE_WEBHOOK_SECRET. */
  @Post('webhook')
  @HttpCode(200)
  async webhook(@Req() req: RawBodyRequest<Request>, @Headers('stripe-signature') signature: string | undefined) {
    const secret = this.config.get<string>('STRIPE_WEBHOOK_SECRET');
    if (!secret) {
      throw new ServiceUnavailableException({ message: 'Stripe webhook is not configured', code: 'PAYMENT_GATEWAY_NOT_CONFIGURED' });
    }
    let event: Record<string, unknown>;
    try {
      event = verifyStripeWebhook(req.rawBody, signature, secret);
    } catch (error) {
      if (error instanceof StripeSignatureError) {
        throw new BadRequestException({ message: 'Invalid Stripe signature', code: 'INVALID_SIGNATURE' });
      }
      throw error;
    }
    const payload = stripeEventToPayload(event);
    if (!payload) {
      return { received: true, handled: false };
    }
    const result = await this.payments.processNotification(PaymentEventSource.IPN, payload);
    if (result.note === 'VALIDATION_UNAVAILABLE') {
      // Stripe treats 2xx as delivered. An error makes it send the event again later.
      throw new ServiceUnavailableException({
        message: 'The payment could not be verified with Stripe yet',
        code: 'PAYMENT_VERIFICATION_UNAVAILABLE',
      });
    }
    return { received: true, handled: true, note: result.note };
  }
}