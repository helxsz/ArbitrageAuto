# ArbitrageAuto

永续 DEX 套利自动化系统 (Perpetual DEX Arbitrage Automation System)

- **Tech Stack**: TypeScript + Hono + PostgreSQL (Drizzle) + Redis Streams + Next.js
- **First Phase**: Funding Rate Arbitrage (Hyperliquid + Binance), BTC / ETH, **Shadow mode by default**
- **Architecture**: Aligned with design document v3.4

## Key Principles

1. Strategy layer only produces `ArbitrageIntent`
2. Signer is an independent process and never blind-signs
3. State machines for Order / PositionGroup / Venue
4. Risk gate + exposure reservation between Intent → Order
5. Holdings truth source = exchange; internal history = Postgres append-only events
6. Any UNKNOWN state only allows query + reduce

## Monorepo Structure

```
apps/
  api/          # Hono core
  web/          # Next.js dashboard
packages/
  domain/       # entities + state machines + formulas
  db/           # Drizzle schema
  redis/
  adapters/     # Hyperliquid + Binance (official SDK based)
  strategy/
  risk/
  signer/       # isolated
  shared/
workers/
  collector/
  scanner/
  reconciler/
  notifier/
  watchdog/
docs/
```

## Quick Start (WIP)

```bash
pnpm install
pnpm dev
```
