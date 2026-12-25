# Database migrations

Schema and table reference: [../02-technical/DATABASE_DESIGN.md](../02-technical/DATABASE_DESIGN.md).

## Migrations

| Order | Name | What it does |
|---|---|---|
| 1 | `InitialSchema1765900000001` | All 30 domain tables, enums, constraints, indexes, `uuid-ossp` |
| 2 | `SeedReferenceData1765900000002` | 9 categories, 64 district coordinates, 3 subscription plans, default delivery settings (idempotent; **no** fuel price) |
| 3 | `AddUserTokenVersion1765900000003` | `users.token_version` (+ check ≥ 0) for logout / password-change session ending |
| 4 | `AddStripePaymentMethod1765900000004` | Adds `STRIPE` to both payment-method enums |
| 5 | `AddIntegrityConstraints1765900000005` | Checks on cart quantity, order line total and delivery fare; one default address per buyer; one delivery settings row |

Reverting every migration and applying them again is covered by the integration test. The `down` of migration 4 does
nothing, because PostgreSQL cannot drop a single enum value. `synchronize` is never enabled.

### About migration 5

- It runs in one transaction: if any existing row breaks a new rule, the migration fails and nothing changes.
- It edits data in one case only: a buyer with several default addresses keeps the most recently updated one as default.
  Reverting the migration removes the rules but does not restore the other default flags.

## Commands

| Command | Effect | Destructive? |
|---|---|---|
| `npm run migration:show` | List applied / pending | no |
| `npm run migration:run` | Apply pending migrations | no (additive) |
| `npm run migration:run:prod` | Same, without rebuilding (Render) | no |
| `npm run migration:revert` | Undo the **last** migration | yes — can drop columns/tables |
| `npm run db:whoami` | Show which database `.env` points to (password masked), tables, counts | no |
| `npm run db:verify` | Pending migrations + entity/schema drift check; exit 1 on drift | no (read-only) |
| `npm run db:reset` | Drop and recreate the `public` schema | **yes — deletes all data**; refuses unless `CONFIRM_RESET_DATABASE=<db name>` and `CONFIRM_RESET_HOST_LABEL=<host label>` match |

Migrations use `DATABASE_MIGRATION_URL` when set (Neon direct connection), otherwise the normal connection.

## Bringing a database up to date

```bash
npm run migration:run
npm run db:verify
```

Expected: `pending: none` and `entity drift: 0`. A deployed service applies pending migrations at start
(`npm run migration:run:prod`), so no separate step is needed on Render.

## Writing a new migration

1. Change the entity.
2. `npm run migration:generate -- src/database/migrations/<Timestamp>-<Name>` (review the SQL; rename constraints to the `CHK_`/`UQ_`/`FK_`/`IDX_` style).
3. Register it in `src/database/migrations/index.ts`.
4. `npm run migration:run`, `npm run db:verify`, `npm run test:int` (the integration test checks order, drift and revert).
