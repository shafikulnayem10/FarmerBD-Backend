import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { isUniqueViolation } from '../common/database/pg-errors.js';
import { Availability } from '../common/enums/availability.enum.js';
import { VerificationStatus } from '../common/enums/verification-status.enum.js';
import { TransporterProfile } from './entities/transporter-profile.entity.js';
import { UpsertTransporterProfileDto } from './dtos/transporter-profile.dto.js';

const REQUIRED = ['vehicleType', 'vehicleNumber', 'capacityKg', 'licenseNumber', 'baseDistrict'] as const;
/** Changing these after verification sends the profile back to review. */
const IDENTITY_FIELDS = ['vehicleNumber', 'licenseNumber', 'vehicleType'] as const;

@Injectable()
export class TransportersService {
  constructor(
    @InjectRepository(TransporterProfile)
    private readonly repo: Repository<TransporterProfile>,
  ) {}

  async getMe(userId: string) {
    const profile = await this.repo.findOne({ where: { userId } });
    return profile ? this.toResponse(profile) : { profileComplete: false, verificationStatus: null };
  }

  async upsertMe(userId: string, dto: UpsertTransporterProfileDto) {
    let profile = await this.repo.findOne({ where: { userId } });
    if (!profile) {
      const missing = REQUIRED.filter((field) => dto[field] === undefined);
      if (missing.length) {
        throw new BadRequestException(`To create your profile also send: ${missing.join(', ')}`);
      }
      profile = this.repo.create({
        userId,
        ...dto,
        serviceDistricts: dto.serviceDistricts ?? [dto.baseDistrict!],
        availability: Availability.UNAVAILABLE,
        verificationStatus: VerificationStatus.PENDING,
      });
    } else {
      const identityChanged = IDENTITY_FIELDS.some((field) => dto[field] !== undefined && dto[field] !== profile![field]);
      Object.assign(profile, Object.fromEntries(Object.entries(dto).filter(([, value]) => value !== undefined)));
      if (identityChanged && profile.verificationStatus === VerificationStatus.VERIFIED) {
        profile.verificationStatus = VerificationStatus.PENDING;
        profile.availability = Availability.UNAVAILABLE;
      }
    }
    try {
      return this.toResponse(await this.repo.save(profile));
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('This vehicle number or license number is already registered');
      }
      throw error;
    }
  }

  async setAvailability(userId: string, availability: Availability) {
    const profile = await this.repo.findOne({ where: { userId } });
    if (!profile) {
      throw new BadRequestException('Create your transporter profile first');
    }
    if (availability === Availability.AVAILABLE && profile.verificationStatus !== VerificationStatus.VERIFIED) {
      throw new ConflictException('You can go available after an admin verifies your profile');
    }
    profile.availability = availability;
    return this.toResponse(await this.repo.save(profile));
  }

  private toResponse(profile: TransporterProfile) {
    return {
      id: profile.id,
      vehicleType: profile.vehicleType,
      vehicleNumber: profile.vehicleNumber,
      capacityKg: profile.capacityKg,
      licenseNumber: profile.licenseNumber,
      baseDistrict: profile.baseDistrict,
      serviceDistricts: profile.serviceDistricts,
      availability: profile.availability,
      verificationStatus: profile.verificationStatus,
      rejectionReason: profile.rejectionReason,
      profileComplete: true,
      createdAt: profile.createdAt,
      updatedAt: profile.updatedAt,
    };
  }
}
