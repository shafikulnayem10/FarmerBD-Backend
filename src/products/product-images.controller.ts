import {
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtGuard } from '../auth/jwtGuard.guard.js';
import { Roles } from '../auth/roles/roles/roles.decorator.js';
import { RolesGuard } from '../auth/roles/roles/roles.guard.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Role } from '../common/enums/role.enum.js';
import type { UploadedImageFile } from '../common/types/uploaded-file.js';
import { IMAGE_UPLOAD_OPTIONS } from '../media/upload-options.js';
import { ProductImagesService } from './product-images.service.js';

@Controller('products/:productId/images')
@UseGuards(JwtGuard, RolesGuard)
@Roles(Role.FARMER)
export class ProductImagesController {
  constructor(private readonly images: ProductImagesService) {}

  @Get()
  list(@CurrentUser('id') userId: string, @Param('productId', ParseUUIDPipe) productId: string) {
    return this.images.list(userId, productId);
  }

  @Post()
  @UseInterceptors(FileInterceptor('image', IMAGE_UPLOAD_OPTIONS))
  upload(
    @CurrentUser('id') userId: string,
    @Param('productId', ParseUUIDPipe) productId: string,
    @UploadedFile() file: UploadedImageFile | undefined,
  ) {
    return this.images.upload(userId, productId, file);
  }

  @Patch(':imageId/primary')
  setPrimary(
    @CurrentUser('id') userId: string,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
  ) {
    return this.images.setPrimary(userId, productId, imageId);
  }

  @Delete(':imageId')
  remove(
    @CurrentUser('id') userId: string,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
  ) {
    return this.images.remove(userId, productId, imageId);
  }
}
