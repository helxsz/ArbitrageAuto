# @arb/db

Drizzle schema + migrations for ArbitrageAuto.

## Apply initial migration

```bash
# Option A: raw SQL (no drizzle-kit needed at runtime)
export DATABASE_URL=postgres://user:pass@localhost:5432/arb
psql "$DATABASE_URL" -f packages/db/drizzle/0000_initial.sql

# Option B: from package
pnpm --filter @arb/db apply:sql

# Option C: drizzle-kit push (dev, syncs schema without journal)
pnpm --filter @arb/db push

# Option D: drizzle-kit migrate (uses journal)
pnpm --filter @arb/db migrate
```

Requires PostgreSQL with `gen_random_uuid()` (pgcrypto / PG 13+).

## Tables

| Table | Purpose |
|-------|--------|
| `venues` | Venue registry + status |
| `arbitrage_intents` | Strategy intents |
| `risk_verdicts` | Risk decisions |
| `shadow_records` | Shadow-mode approved records |
| `orders` / `fills` | Execution |
| `position_groups` | Combo state |
| `events` | Append-only domain events |
| `outbox` | Transactional outbox |
| `processed_messages` | Consumer idempotency |
| `exposure_reservations` | Pre-trade exposure holds |
| `risk_control_state` | Kill switch + venue state persistence |

## Generate new migration after schema change

```bash
pnpm --filter @arb/db generate
```
