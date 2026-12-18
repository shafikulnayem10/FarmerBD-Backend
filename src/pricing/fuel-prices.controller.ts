import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtGuard } from '../auth/jwtGuard.guard.js';
import { FareEstimateQueryDto } from './dtos/fare-estimate-query.dto.js';
import { PricingService } from './pricing.service.js';

@Controller()
export class FuelPricesController {
  constructor(private readonly pricingService: PricingService) {}

  @Get('fuel-prices/current')
  async getCurrent() {
    return await this.pricingService.getCurrentFuelPrice();
  }

  /** Same PricingService.quoteDeliveryFee() that checkout uses. */
  @Get('deliveries/fare-estimate')
  @UseGuards(JwtGuard)
  async fareEstimate(@Query() query: FareEstimateQueryDto) {
    return await this.pricingService.estimate(query.from, query.to);
  }
}
