import { Global, Module } from '@nestjs/common';
import { CloudinaryStorageProvider } from './cloudinary-storage.provider.js';
import { STORAGE_PROVIDER } from './storage-provider.interface.js';

@Global()
@Module({
  providers: [{ provide: STORAGE_PROVIDER, useClass: CloudinaryStorageProvider }],
  exports: [STORAGE_PROVIDER],
})
export class MediaModule {}
