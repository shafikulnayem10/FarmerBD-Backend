import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import cloudinaryPackage from 'cloudinary';
import type { StorageProvider, StoredFile } from './storage-provider.interface.js';

const cloudinary = cloudinaryPackage.v2;

/** Cloudinary Free plan behind StorageProvider, so the provider can be swapped (e.g. R2). */
@Injectable()
export class CloudinaryStorageProvider implements StorageProvider {
  readonly name = 'cloudinary';
  private readonly logger = new Logger('CloudinaryStorage');

  constructor(private readonly configService: ConfigService) {}

  private credentials() {
    const cloudName = this.configService.get<string>('CLOUDINARY_CLOUD_NAME');
    const apiKey = this.configService.get<string>('CLOUDINARY_API_KEY');
    const apiSecret = this.configService.get<string>('CLOUDINARY_API_SECRET');
    if (!cloudName || !apiKey || !apiSecret) {
      throw new ServiceUnavailableException({
        message: 'Image storage is not configured on this server',
        code: 'STORAGE_NOT_CONFIGURED',
      });
    }
    return { cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret };
  }

  async upload(buffer: Buffer, options: { folder: string }): Promise<StoredFile> {
    const credentials = this.credentials();
    return await new Promise<StoredFile>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { ...credentials, folder: options.folder, resource_type: 'image', overwrite: false },
        (error, result) => {
          if (error || !result) {
            this.logger.error(`Upload failed: ${error?.message ?? 'no result'}`);
            reject(new ServiceUnavailableException('Image upload failed. Please try again.'));
            return;
          }
          resolve({
            url: result.secure_url,
            key: result.public_id,
            width: result.width ?? null,
            height: result.height ?? null,
            bytes: result.bytes ?? null,
          });
        },
      );
      stream.end(buffer);
    });
  }

  async delete(key: string): Promise<void> {
    await cloudinary.uploader.destroy(key, { ...this.credentials(), resource_type: 'image' });
  }

  thumbnailUrl(url: string): string {
    return url.includes('/upload/') ? url.replace('/upload/', '/upload/w_400,f_auto,q_auto/') : url;
  }
}
