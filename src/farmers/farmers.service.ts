import { BadRequestException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { isDistrictInDivision } from '../common/constants/bd-locations.js';
import { isUniqueViolation } from '../common/database/pg-errors.js';
import { VerificationStatus } from '../common/enums/verification-status.enum.js';
import type { UploadedImageFile } from '../common/types/uploaded-file.js';
import { detectImageKind, MAX_IMAGE_BYTES } from '../media/image-validation.js';
import { STORAGE_PROVIDER, type StorageProvider } from '../media/storage-provider.interface.js';
import { UpdateFarmerProfileDto } from './dtos/update-farmer-profile.dto.js';
import { FarmerProfile } from './entities/farmer-profile.entity.js';

const EDITABLE_FIELDS = [
  'farmName',
  'division',
  'district',
  'upazila',
  'addressLine',
  'farmSizeAcres',
  'primaryCrops',
  'bio',
] as const;

@Injectable()
export class FarmersService {
  constructor(
    @InjectRepository(FarmerProfile)
    private readonly profileRepo: Repository<FarmerProfile>,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
  ) {}

  private readonly logger = new Logger(FarmersService.name);

  async getOrCreateProfile(userId: string): Promise<FarmerProfile> {
    const existing = await this.profileRepo.findOne({ where: { userId } });
    if (existing) {
      return existing;
    }

    try {
      const profile = this.profileRepo.create({ userId, primaryCrops: [] });
      return await this.profileRepo.save(profile);
    } catch (error) {
      if (isUniqueViolation(error)) {
        const created = await this.profileRepo.findOne({ where: { userId } });
        if (created) {
          return created;
        }
      }
      throw error;
    }
  }

  isProfileComplete(profile: FarmerProfile): boolean {
    return Boolean(profile.farmName && profile.district);
  }

  async getMyProfile(userId: string) {
    const profile = await this.getOrCreateProfile(userId);
    return this.toProfileResponse(profile);
  }

  async updateMyProfile(userId: string, dto: UpdateFarmerProfileDto) {
    const { id } = await this.getOrCreateProfile(userId);

   
    const saved = await this.profileRepo.manager.transaction(async (manager) => {
      const profile = await this.lockProfile(manager, id);

      const changes: Partial<FarmerProfile> = {};
      for (const field of EDITABLE_FIELDS) {
        const incoming = dto[field];
        if (incoming === undefined) {
          continue;
        }
        if (JSON.stringify(incoming) === JSON.stringify(profile[field])) {
          continue;
        }
        Object.assign(changes, { [field]: incoming });
      }

      if (Object.keys(changes).length === 0) {
        return profile;
      }

      const division = changes.division ?? profile.division;
      const district = changes.district ?? profile.district;
      this.assertLocation(division, district);

      
      await manager.update(FarmerProfile, id, changes);
      return manager.findOneByOrFail(FarmerProfile, { id });
    });

    return this.toProfileResponse(saved);
  }

  async uploadProfileImage(userId: string, file: UploadedImageFile | undefined) {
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
    const { id } = await this.getOrCreateProfile(userId);
   
    const stored = await this.storage.upload(file.buffer, { folder: 'farmerbd/farmers' });
    const { saved, oldKey } = await this.profileRepo.manager.transaction(async (manager) => {
      const profile = await this.lockProfile(manager, id);
      await manager.update(FarmerProfile, id, {
        profileImageUrl: stored.url,
        profileImageKey: stored.key,
      });
      return {
        saved: await manager.findOneByOrFail(FarmerProfile, { id }),
        oldKey: profile.profileImageKey,
      };
    });
    if (oldKey) {
      await this.storage.delete(oldKey).catch((error: Error) =>
        this.logger.warn(`Could not delete old profile image ${oldKey}: ${error.message}`),
      );
    }
    return this.toProfileResponse(saved);
  }

  async setVerificationStatus(profileId: string, status: VerificationStatus) {
    const profile = await this.profileRepo.findOne({ where: { id: profileId } });
    if (!profile) {
      throw new NotFoundException('Farmer profile not found');
    }

    profile.verificationStatus = status;
    const saved = await this.profileRepo.save(profile);
    return this.toProfileResponse(saved);
  }

  private async lockProfile(manager: EntityManager, id: string): Promise<FarmerProfile> {
    const profile = await manager.findOne(FarmerProfile, {
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!profile) {
      throw new NotFoundException('Farmer profile not found');
    }
    return profile;
  }

  private assertLocation(division: string | null, district: string | null) {
    if (district && !division) {
      throw new BadRequestException('division is required when district is set');
    }
    if (division && district && !isDistrictInDivision(division, district)) {
      throw new BadRequestException(
        'district does not belong to the selected division',
      );
    }
  }

  private toProfileResponse(profile: FarmerProfile) {
    return {
      id: profile.id,
      userId: profile.userId,
      farmName: profile.farmName,
      division: profile.division,
      district: profile.district,
      upazila: profile.upazila,
      addressLine: profile.addressLine,
      farmSizeAcres: profile.farmSizeAcres,
      primaryCrops: profile.primaryCrops,
      bio: profile.bio,
      profileImageUrl: profile.profileImageUrl,
      verificationStatus: profile.verificationStatus,
      profileComplete: this.isProfileComplete(profile),
      createdAt: profile.createdAt,
      updatedAt: profile.updatedAt,
    };
  }
}