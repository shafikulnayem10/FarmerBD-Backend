import { Controller, Get, NotFoundException, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { UserStatus } from '../common/enums/user-status.enum.js';
import { VerificationStatus } from '../common/enums/verification-status.enum.js';
import { FarmerProfile } from '../farmers/entities/farmer-profile.entity.js';
import { CatalogService } from './catalog.service.js';
import { FarmerProductsQueryDto } from './dtos/public-products-query.dto.js';
import { publicProductSql } from './public-product-scope.js';

/**
 * Public farmer storefront. Registered after FarmerProductsController so that
 * `farmers/me/...` is never captured by `:farmerId`. Only VERIFIED farmers with
 * ACTIVE accounts are shown; phone, exact address and user id are never exposed.
 */
@Controller('farmers/:farmerId')
export class PublicFarmersController {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly catalog: CatalogService,
  ) {}

  @Get('public-profile')
  async profile(@Param('farmerId', ParseUUIDPipe) farmerId: string) {
    const farmer = await this.findPublicFarmer(farmerId);
    const [stats] = await this.dataSource.query(
      `SELECT COUNT(*)::int AS "productCount",
              COALESCE(SUM(p.rating_count), 0)::int AS "reviewCount",
              CASE WHEN SUM(p.rating_count) > 0
                   THEN ROUND(SUM(p.rating_avg * p.rating_count) / SUM(p.rating_count), 2)
              END AS "ratingAvg"
         FROM products p
         JOIN farmer_profiles f ON f.id = p.farmer_id
         JOIN users fu ON fu.id = f.user_id
        WHERE p.farmer_id = $1 AND ${publicProductSql('p', 'f', 'fu')}`,
      [farmer.id],
    );
    return {
      id: farmer.id,
      farmName: farmer.farmName,
      division: farmer.division,
      district: farmer.district,
      upazila: farmer.upazila,
      farmSizeAcres: farmer.farmSizeAcres,
      primaryCrops: farmer.primaryCrops,
      bio: farmer.bio,
      profileImageUrl: farmer.profileImageUrl,
      verified: true,
      memberSince: farmer.createdAt,
      productCount: Number(stats?.productCount ?? 0),
      reviewCount: Number(stats?.reviewCount ?? 0),
      ratingAvg: stats?.ratingAvg === null || stats?.ratingAvg === undefined ? null : Number(stats.ratingAvg),
    };
  }

  @Get('products')
  async products(
    @Param('farmerId', ParseUUIDPipe) farmerId: string,
    @Query() query: FarmerProductsQueryDto,
  ) {
    await this.findPublicFarmer(farmerId);
    return this.catalog.findAll({ ...query, farmerId });
  }

  private async findPublicFarmer(farmerId: string) {
    const farmer = await this.dataSource
      .getRepository(FarmerProfile)
      .createQueryBuilder('farmer')
      .innerJoin('farmer.user', 'user')
      .where('farmer.id = :farmerId', { farmerId })
      .andWhere('farmer.verificationStatus = :verified', { verified: VerificationStatus.VERIFIED })
      .andWhere('user.status = :active', { active: UserStatus.ACTIVE })
      .getOne();
    if (!farmer) {
      throw new NotFoundException('Farmer not found');
    }
    return farmer;
  }
}
