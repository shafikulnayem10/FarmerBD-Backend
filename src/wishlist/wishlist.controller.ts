import { Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { JwtGuard } from '../auth/jwtGuard.guard.js';
import { Roles } from '../auth/roles/roles/roles.decorator.js';
import { RolesGuard } from '../auth/roles/roles/roles.guard.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { PaginationQueryDto } from '../common/dtos/pagination-query.dto.js';
import { Role } from '../common/enums/role.enum.js';
import { WishlistService } from './wishlist.service.js';

@Controller('wishlist')
@UseGuards(JwtGuard, RolesGuard)
@Roles(Role.BUYER)
export class WishlistController {
  constructor(private readonly wishlist: WishlistService) {}

  @Get()
  list(@CurrentUser('id') userId: string, @Query() query: PaginationQueryDto) {
    return this.wishlist.list(userId, query.page, query.limit);
  }

  @Get(':productId/status')
  status(@CurrentUser('id') userId: string, @Param('productId', ParseUUIDPipe) productId: string) {
    return this.wishlist.status(userId, productId);
  }

  /** 201 when newly saved, 200 when it was already there. */
  @Post(':productId')
  async add(
    @CurrentUser('id') userId: string,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.wishlist.add(userId, productId);
    res.status(result.created ? 201 : 200);
    return { productId: result.productId, savedAt: result.savedAt };
  }

  @Delete(':productId')
  @HttpCode(204)
  async remove(@CurrentUser('id') userId: string, @Param('productId', ParseUUIDPipe) productId: string) {
    await this.wishlist.remove(userId, productId);
  }
}
