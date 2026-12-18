import type { MulterOptions } from '@nestjs/platform-express/multer/interfaces/multer-options.interface.js';
import { MAX_IMAGE_BYTES } from './image-validation.js';

/** Memory storage (Render's disk is wiped on deploy), 2 MB, one file. */
export const IMAGE_UPLOAD_OPTIONS: MulterOptions = {
  limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
};
