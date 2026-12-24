import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { isUniqueViolation } from '../common/database/pg-errors.js';
import { Availability } from '../common/enums/availability.enum.js';
import { VerificationStatus } from '../common/enums/verification-status.enum.js';
import { TransporterProfile } from './entities/transporter-profile.entity.js';
import { UpsertTransporterProfileDto } from './dtos/transporter-profile.dto.js';

const REQUIRED = ['vehicleType', 'vehicleNumber', 'capacityKg', 'licenseNumber', 'baseDistrict'] as const;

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
    try {
      const saved = await this.repo.manager.transaction(async (manager) => {
        // Lock the row so that an admin verification cannot happen between
        // reading and writing.
        const profile = await this.lockProfile(manager, userId);

        if (!profile) {
          const missing = REQUIRED.filter((field) => dto[field] === undefined);
          if (missing.length) {
            throw new BadRequestException(`To create your profile also send: ${missing.join(', ')}`);
          }
          return manager.save(
            manager.create(TransporterProfile, {
              userId,
              ...dto,
              serviceDistricts: dto.serviceDistricts ?? [dto.baseDistrict!],
              availability: Availability.UNAVAILABLE,
              verificationStatus: VerificationStatus.PENDING,
            }),
          );
        }

        const changes: Partial<TransporterProfile> = Object.fromEntries(
          Object.entries(dto).filter(
            ([key, value]) =>
              value !== undefined &&
              JSON.stringify(value) !== JSON.stringify(profile[key as keyof UpsertTransporterProfileDto]),
          ),
        );
        if (Object.keys(changes).length === 0) {
          return profile;
        }

        const identityChanged = IDENTITY_FIELDS.some((field) => changes[field] !== undefined);
        if (identityChanged && profile.verificationStatus === VerificationStatus.VERIFIED) {
          changes.verificationStatus = VerificationStatus.PENDING;
          changes.availability = Availability.UNAVAILABLE;
        }

        // Write only the changed columns, never the whole row.
        await manager.update(TransporterProfile, profile.id, changes);
        return manager.findOneByOrFail(TransporterProfile, { id: profile.id });
      });
      return this.toResponse(saved);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('This vehicle number or license number is already registered');
      }
      throw error;
    }
  }

  async setAvailability(userId: string, availability: Availability) {
    const saved = await this.repo.manager.transaction(async (manager) => {
      const profile = await this.lockProfile(manager, userId);
      if (!profile) {
        throw new BadRequestException('Create your transporter profile first');
      }
      if (availability === Availability.AVAILABLE && profile.verificationStatus !== VerificationStatus.VERIFIED) {
        throw new ConflictException('You can go available after an admin verifies your profile');
      }
      if (profile.availability === availability) {
        return profile;
      }
      await manager.update(TransporterProfile, profile.id, { availability });
      return manager.findOneByOrFail(TransporterProfile, { id: profile.id });
    });
    return this.toResponse(saved);
  }

  private lockProfile(manager: EntityManager, userId: string) {
    return manager.findOne(TransporterProfile, {
      where: { userId },
      lock: { mode: 'pessimistic_write' },
    });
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