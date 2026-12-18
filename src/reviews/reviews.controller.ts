import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { JwtGuard } from '../auth/jwtGuard.guard.js';
import { Roles } from '../auth/roles/roles/roles.decorator.js';
import { RolesGuard } from '../auth/roles/roles/roles.guard.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { PaginationQueryDto } from '../common/dtos/pagination-query.dto.js';
import { Role } from '../common/enums/role.enum.js';
import { AdminReviewsQueryDto, CreateReviewDto, ProductReviewsQueryDto, ReviewVisibilityDto, UpdateReviewDto } from './dtos/review.dtos.js';
import { ReviewsService } from './reviews.service.js';

@Controller()
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get('products/:id/reviews/summary')
  summary(@Param('id', ParseUUIDPipe) id: string) {
    return this.reviews.summary(id);
  }

  @Get('products/:id/reviews')
  productReviews(@Param('id', ParseUUIDPipe) id: string, @Query() query: ProductReviewsQueryDto) {
    return this.reviews.productReviews(id, query);
  }

  @Get('buyers/me/reviewable-items')
  @UseGuards(JwtGuard, RolesGuard)
  @Roles(Role.BUYER)
  reviewable(@CurrentUser('id') userId: string, @Query() query: PaginationQueryDto) {
    return this.reviews.reviewableItems(userId, query.page, query.limit);
  }

  @Get('buyers/me/reviews')
  @UseGuards(JwtGuard, RolesGuard)
  @Roles(Role.BUYER)
  myReviews(@CurrentUser('id') userId: string, @Query() query: PaginationQueryDto) {
    return this.reviews.myReviews(userId, query.page, query.limit);
  }

  @Post('reviews')
  @UseGuards(JwtGuard, RolesGuard)
  @Roles(Role.BUYER)
  create(@CurrentUser('id') userId: string, @Body() dto: CreateReviewDto) {
    return this.reviews.create(userId, dto);
  }

  @Patch('reviews/:id')
  @UseGuards(JwtGuard, RolesGuard)
  @Roles(Role.BUYER)
  update(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateReviewDto) {
    return this.reviews.update(userId, id, dto);
  }

  @Delete('reviews/:id')
  @HttpCode(204)
  @UseGuards(JwtGuard, RolesGuard)
  @Roles(Role.BUYER)
  async remove(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string) {
    await this.reviews.remove(userId, id);
  }

  @Get('admin/reviews')
  @UseGuards(JwtGuard, RolesGuard)
  @Roles(Role.ADMIN)
  adminList(@Query() query: AdminReviewsQueryDto) {
    return this.reviews.adminList(query);
  }

  @Patch('admin/reviews/:id/visibility')
  @UseGuards(JwtGuard, RolesGuard)
  @Roles(Role.ADMIN)
  setVisibility(@CurrentUser('id') adminId: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReviewVisibilityDto) {
    return this.reviews.setVisibility(adminId, id, dto.status, dto.reason);
  }
}
