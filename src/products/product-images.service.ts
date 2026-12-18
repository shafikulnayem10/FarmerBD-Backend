import { BadRequestException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { UploadedImageFile } from '../common/types/uploaded-file.js';
import { FarmersService } from '../farmers/farmers.service.js';
import { detectImageKind, MAX_IMAGE_BYTES } from '../media/image-validation.js';
import { STORAGE_PROVIDER, type StorageProvider } from '../media/storage-provider.interface.js';
import { ProductImage } from './entities/product-image.entity.js';
import { Product } from './entities/product.entity.js';
import { toImageResponse } from './product-mappers.js';

export const MAX_IMAGES_PER_PRODUCT = 5;

export function assertValidImage(file: UploadedImageFile | undefined): asserts file is UploadedImageFile {
  if (!file?.buffer?.length) {
    throw new BadRequestException('An image file is required (field name "image")');
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new BadRequestException('Image must be 2 MB or smaller');
  }
  if (!detectImageKind(file.buffer)) {
    throw new BadRequestException({
      message: 'Only JPEG, PNG or WebP images are allowed',
      code: 'UNSUPPORTED_IMAGE_TYPE',
    });
  }
}

@Injectable()
export class ProductImagesService {
  private readonly logger = new Logger(ProductImagesService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
    private readonly farmersService: FarmersService,
  ) {}

  async list(userId: string, productId: string) {
    await this.ownProduct(userId, productId);
    const images = await this.dataSource.getRepository(ProductImage).find({
      where: { productId },
      order: { isPrimary: 'DESC', sortOrder: 'ASC', createdAt: 'ASC' },
    });
    return images.map((image) => toImageResponse(image, this.storage));
  }

  async upload(userId: string, productId: string, file: UploadedImageFile | undefined) {
    assertValidImage(file);
    await this.ownProduct(userId, productId);
    const count = await this.dataSource.getRepository(ProductImage).count({ where: { productId } });
    if (count >= MAX_IMAGES_PER_PRODUCT) {
      throw new BadRequestException(`A product can have at most ${MAX_IMAGES_PER_PRODUCT} images`);
    }

    const stored = await this.storage.upload(file.buffer, { folder: `farmerbd/products/${productId}` });
    try {
      const saved = await this.dataSource.transaction(async (manager) => {
        // Lock the product row so two uploads cannot both become the 6th image.
        await manager.findOne(Product, { where: { id: productId }, lock: { mode: 'pessimistic_write' } });
        const images = await manager.find(ProductImage, { where: { productId } });
        if (images.length >= MAX_IMAGES_PER_PRODUCT) {
          throw new BadRequestException(`A product can have at most ${MAX_IMAGES_PER_PRODUCT} images`);
        }
        const nextOrder = images.reduce((max, image) => Math.max(max, image.sortOrder + 1), 0);
        return manager.save(
          manager.create(ProductImage, {
            productId,
            url: stored.url,
            storageKey: stored.key,
            width: stored.width,
            height: stored.height,
            bytes: stored.bytes,
            sortOrder: nextOrder,
            isPrimary: images.length === 0,
          }),
        );
      });
      return toImageResponse(saved, this.storage);
    } catch (error) {
      await this.safeDelete(stored.key);
      throw error;
    }
  }

  async remove(userId: string, productId: string, imageId: string) {
    await this.ownProduct(userId, productId);
    const removed = await this.dataSource.transaction(async (manager) => {
      const image = await manager.findOne(ProductImage, {
        where: { id: imageId, productId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!image) {
        throw new NotFoundException('Image not found');
      }
      await manager.delete(ProductImage, image.id);
      if (image.isPrimary) {
        const next = await manager.findOne(ProductImage, {
          where: { productId },
          order: { sortOrder: 'ASC', createdAt: 'ASC' },
        });
        if (next) {
          await manager.update(ProductImage, next.id, { isPrimary: true });
        }
      }
      return image;
    });
    await this.safeDelete(removed.storageKey);
    return { message: 'Image deleted' };
  }

  async setPrimary(userId: string, productId: string, imageId: string) {
    await this.ownProduct(userId, productId);
    await this.dataSource.transaction(async (manager) => {
      const image = await manager.findOne(ProductImage, { where: { id: imageId, productId } });
      if (!image) {
        throw new NotFoundException('Image not found');
      }
      // Clear first: the partial unique index allows one primary per product.
      await manager.update(ProductImage, { productId, isPrimary: true }, { isPrimary: false });
      await manager.update(ProductImage, image.id, { isPrimary: true });
    });
    return this.list(userId, productId);
  }

  private async ownProduct(userId: string, productId: string) {
    const profile = await this.farmersService.getOrCreateProfile(userId);
    const product = await this.dataSource
      .getRepository(Product)
      .findOne({ where: { id: productId, farmerId: profile.id }, select: { id: true } });
    if (!product) {
      throw new NotFoundException('Product not found');
    }
  }

  private async safeDelete(key: string) {
    try {
      await this.storage.delete(key);
    } catch (error) {
      this.logger.warn(`Could not delete stored file ${key}: ${(error as Error).message}`);
    }
  }
}
