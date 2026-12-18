import type { StorageProvider } from '../media/storage-provider.interface.js';
import type { ProductImage } from './entities/product-image.entity.js';
import type { Product } from './entities/product.entity.js';

export type ProductWithExtras = Product & {
  primaryImage?: ProductImage | null;
  images?: ProductImage[];
};

export function toImageResponse(image: ProductImage, storage: StorageProvider) {
  return {
    id: image.id,
    url: image.url,
    thumbnailUrl: storage.thumbnailUrl(image.url),
    width: image.width,
    height: image.height,
    isPrimary: image.isPrimary,
    sortOrder: image.sortOrder,
  };
}

/** Public card/detail fields. Never includes farmer phone, address line or user id. */
export function toPublicProduct(product: ProductWithExtras, storage: StorageProvider) {
  return {
    id: product.id,
    name: product.name,
    description: product.description,
    unit: product.unit,
    pricePerUnit: product.pricePerUnit,
    availableQuantity: product.availableQuantity,
    minOrderQuantity: product.minOrderQuantity,
    harvestDate: product.harvestDate,
    availableFrom: product.availableFrom,
    status: product.status,
    ratingAvg: product.ratingAvg,
    ratingCount: product.ratingCount,
    primaryImageUrl: product.primaryImage ? storage.thumbnailUrl(product.primaryImage.url) : null,
    category: product.category
      ? { id: product.category.id, name: product.category.name, slug: product.category.slug }
      : null,
    farmer: product.farmer
      ? {
          id: product.farmer.id,
          farmName: product.farmer.farmName,
          district: product.farmer.district,
          upazila: product.farmer.upazila,
          verified: product.farmer.verificationStatus === 'VERIFIED',
        }
      : null,
    createdAt: product.createdAt,
  };
}
