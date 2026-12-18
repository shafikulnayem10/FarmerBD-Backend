# Technology stack

Versions are the ranges in `package.json`; exact installed versions are in `package-lock.json`.

## Runtime

| Package | Version | Use |
|---|---|---|
| NestJS (`@nestjs/common`, `core`, `platform-express`) | ^12.0.1 | Framework |
| `@nestjs/typeorm`, `typeorm`, `pg` | ^12.0.2, ^1.1.2, ^8.23.1 | ORM and PostgreSQL driver |
| `@nestjs/config`, `joi` | ^12.0.1, ^18.3.1 | Config loading and validation |
| `@nestjs/jwt`, `@nestjs/passport`, `passport-jwt` | ^12.0.3, ^12.0.0, ^4.0.1 | JWT auth |
| `bcrypt` | ^6.0.0 | Password hashing |
| `class-validator`, `class-transformer` | ^0.15.1, ^0.5.1 | DTO validation |
| `helmet` | ^8.3.0 | Security headers |
| `@nestjs/throttler` | ^6.7.1 | Rate limiting |
| `@nestjs/schedule` | ^12.0.4 | Scheduled jobs |
| `@nestjs/cache-manager`, `cache-manager`, `keyv` | ^12.0.5, ^7.2.9, ^5.6.0 | In-memory cache |
| `@nestjs/swagger` | ^12.1.3 | OpenAPI document and Swagger UI |
| `multer` | ^2.5.0 | Multipart upload |
| `cloudinary` | ^2.12.0 | Image storage SDK |
| Stripe, SSLCommerz, Groq, Gemini | — | Called with built-in `fetch` (no SDK); Stripe webhook signatures checked with `node:crypto` |

## Development and testing

| Package | Version | Use |
|---|---|---|
| `typescript` | ^6.0.2 | Compiler |
| `@nestjs/cli` | ^12.0.0 | Build (`nest build`, with the Swagger plugin) |
| `vitest`, `@vitest/coverage-v8` | ^4.1.2 | Test runner and coverage |
| `unplugin-swc`, `@swc/core` | ^2.0.0, ^1.16.31 | Decorator metadata for tests |
| `supertest` | ^7.0.0 | HTTP tests |
| `oxlint`, `oxlint-tsgolint` | ^1.58.0 | Linting (type-aware) |
| `prettier` | ^3.4.2 | Formatting |

## Why these choices

- **NestJS + TypeORM + PostgreSQL** were fixed by the course and the Stage 2 architecture.
- **PostgreSQL** gives row locks, advisory locks, partial unique indexes and CHECK constraints that the stock, payment and delivery rules rely on.
- **Vitest** instead of Jest: native ESM support (the project is ESM) and faster runs.
- **No payment/AI SDKs:** a small `fetch` client is easy to mock and has no extra dependencies.
