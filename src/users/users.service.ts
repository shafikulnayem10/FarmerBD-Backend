import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { CreateUserDto } from './dtos/create-user.dto.js';
import { Users } from './entities/users.entity.js';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(Users) private readonly userRepo: Repository<Users>,
  ) {}

  /** Pass the manager of a running transaction to make a write part of it. */
  private repo(manager?: EntityManager): Repository<Users> {
    return manager ? manager.getRepository(Users) : this.userRepo;
  }

  async createUser(user: CreateUserDto): Promise<Users> {
    const existing = await this.userRepo.findOne({
      where: [{ email: user.email }, { phone: user.phone }],
    });
    if (existing) {
      throw new ConflictException(
        existing.email === user.email
          ? 'Email is already registered'
          : 'Phone number is already registered',
      );
    }

    const newUser = this.userRepo.create(user);
    return await this.userRepo.save(newUser);
  }

  async getUserById(id: string): Promise<Users | null> {
    return await this.userRepo.findOne({ where: { id } });
  }

  async getUserByEmailWithPassword(email: string): Promise<Users | null> {
    return await this.userRepo.findOne({
      where: { email },
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        role: true,
        status: true,
        tokenVersion: true,
        password: true,
      },
    });
  }

  async getUserByIdWithPassword(id: string): Promise<Users | null> {
    return await this.userRepo.findOne({
      where: { id },
      select: { id: true, password: true },
    });
  }

  async updatePassword(id: string, hashedPassword: string, manager?: EntityManager): Promise<void> {
    await this.repo(manager).update(id, { password: hashedPassword });
  }

  /** Invalidates every token issued so far; returns the new version. */
  async bumpTokenVersion(id: string, manager?: EntityManager): Promise<number> {
    const users = this.repo(manager);
    await users.increment({ id }, 'tokenVersion', 1);
    const user = await users.findOne({ where: { id }, select: { id: true, tokenVersion: true } });
    return user?.tokenVersion ?? 0;
  }

  async updatePhone(id: string, phone: string, manager?: EntityManager): Promise<void> {
    const users = this.repo(manager);
    const existing = await users.findOne({ where: { phone } });
    if (existing && existing.id !== id) {
      throw new ConflictException('Phone number is already registered');
    }
    await users.update(id, { phone });
  }
}