import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Inject, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Cache } from 'cache-manager';
import { Repository } from 'typeorm';
import { Category } from './entities/category.entity.js';

export const CATEGORY_CACHE_KEY = 'categories:active';
const CATEGORY_TTL_MS = 3_600_000;

/** Default categories are seeded by migration 0002 (no boot-time seeding). */
@Injectable()
export class CategoriesService {
  constructor(
    @InjectRepository(Category)
    private readonly categoryRepo: Repository<Category>,
    @Inject(CACHE_MANAGER) private readonly cache: Cache,
  ) {}

  async findAllActive() {
    const cached = await this.cache.get<Pick<Category, 'id' | 'name' | 'slug'>[]>(CATEGORY_CACHE_KEY);
    if (cached) {
      return cached;
    }
    const categories = await this.categoryRepo.find({
      where: { isActive: true },
      select: { id: true, name: true, slug: true },
      order: { name: 'ASC' },
    });
    await this.cache.set(CATEGORY_CACHE_KEY, categories, CATEGORY_TTL_MS);
    return categories;
  }

  async findActiveById(id: string) {
    return await this.categoryRepo.findOne({ where: { id, isActive: true } });
  }

  async invalidateCache() {
    await this.cache.del(CATEGORY_CACHE_KEY);
  }
}
