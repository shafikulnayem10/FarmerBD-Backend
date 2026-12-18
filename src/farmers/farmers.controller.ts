import { Body, Controller, Get, Patch, Post, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtGuard } from '../auth/jwtGuard.guard.js';
import { Roles } from '../auth/roles/roles/roles.decorator.js';
import { RolesGuard } from '../auth/roles/roles/roles.guard.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Role } from '../common/enums/role.enum.js';
import type { UploadedImageFile } from '../common/types/uploaded-file.js';
import { IMAGE_UPLOAD_OPTIONS } from '../media/upload-options.js';
import { UpdateFarmerProfileDto } from './dtos/update-farmer-profile.dto.js';
import { FarmersService } from './farmers.service.js';

@Controller('farmers/me')
@UseGuards(JwtGuard, RolesGuard)
@Roles(Role.FARMER)
export class FarmersController {
  constructor(private readonly farmersService: FarmersService) {}

  @Get()
  getMyProfile(@CurrentUser('id') userId: string) {
    return this.farmersService.getMyProfile(userId);
  }

  @Patch()
  updateMyProfile(@CurrentUser('id') userId: string, @Body() dto: UpdateFarmerProfileDto) {
    return this.farmersService.updateMyProfile(userId, dto);
  }

  @Post('profile-image')
  @UseInterceptors(FileInterceptor('image', IMAGE_UPLOAD_OPTIONS))
  uploadProfileImage(
    @CurrentUser('id') userId: string,
    @UploadedFile() file: UploadedImageFile | undefined,
  ) {
    return this.farmersService.uploadProfileImage(userId, file);
  }
}
