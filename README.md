# ArbitrageAuto

Perpetual funding-rate arbitrage system (Hyperliquid + Binance), **shadow-first**.

## Stack

- TypeScript monorepo (pnpm workspaces)
- Hono API, Postgres + Drizzle, Redis Streams
- Default mode: **shadow** (no real orders)

## Packages

| Package | Role |
|---------|------|
| `domain` | Entities, state machines, §13.2 formulas |
| `db` | Drizzle schema + migration SQL |
| `messaging` | Outbox + PartitionedConsumer |
| `adapters` | HL/BN read APIs |
| `strategy` / `risk` / `oms` / `order-tracker` | Core trading path |
| `execution-gateway` | Sign → place (blocked in shadow) |
| `account` / `signer` / `notifier` | Account, keys, alerts |
| `config` / `redis` / `shared` | Infra |

## Workers

```bash
pnpm --filter @arb/worker-collector dev
pnpm --filter @arb/worker-scanner dev
pnpm --filter @arb/worker-shadow-pipeline dev   # SHADOW_BOOTSTRAP_RISK=1 for APPROVE
pnpm --filter @arb/worker-oms dev
pnpm --filter @arb/worker-reconcile dev
pnpm --filter @arb/api dev
```

Requires Redis + Postgres. Apply schema:

```bash
psql "$DATABASE_URL" -f packages/db/drizzle/0000_initial.sql
```

## Docs

See `docs/` for architecture, topics, modules, OMS, outbox flows, etc.

## Safety

- Shadow by default; live switch not enabled in API
- UNKNOWN orders never auto re-place
- Signer + Watchdog must be isolated in production
