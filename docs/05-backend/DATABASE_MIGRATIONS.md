# Database migrations

Schema and table reference: [../02-technical/DATABASE_DESIGN.md](../02-technical/DATABASE_DESIGN.md).

## Migrations

| Order | Name | What it does |
|---|---|---|
| 1 | `InitialSchema1765900000001` | All 30 domain tables, enums, constraints, indexes, `uuid-ossp` |
| 2 | `SeedReferenceData1765900000002` | 9 categories, 64 district coordinates, 3 subscription plans, default delivery settings (idempotent; **no** fuel price) |
| 3 | `AddUserTokenVersion1765900000003` | `users.token_version` (+ check ≥ 0) for logout / password-change session ending |

All three have working `down` methods (tested: revert all → only the `migrations` table remains → re-apply).
`synchronize` is never enabled.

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

## Your local database right now

The local `FarmerBD_DB` was verified with migrations 1–2 and zero drift. Migration 3 was added in this stage, so run once:

```bash
npm run migration:run
npm run db:verify
```

Expected: `pending: none`, `drift: 0`. It only adds a column with default 0; no data is removed.

## Writing a new migration

1. Change the entity.
2. `npm run migration:generate -- src/database/migrations/<Timestamp>-<Name>` (review the SQL; rename constraints to the `CHK_`/`UQ_`/`FK_`/`IDX_` style).
3. Register it in `src/database/migrations/index.ts`.
4. `npm run migration:run`, `npm run db:verify`, `npm run test:int` (the integration test checks order, drift and revert).
