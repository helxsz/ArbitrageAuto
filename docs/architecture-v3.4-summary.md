# Architecture Summary (v3.4 aligned)

## Layers

- L0 Infra: Docker, Redis, Postgres, monitoring, watchdog
- L1 Data: collectors, quality filters, venue state machine
- L2 Services: MarketData, Account, OMS (Orchestrator + Executors), Risk, StrategyRuntime, Treasury, Reconciler
- L3 Strategy: FundingRateStrategy only (first phase)
- L4 Adapters: Hyperliquid + Binance (clean, official-SDK based)
- L5 Signer: isolated process, independent validation, no blind sign

## First Phase Scope

- Strategy: Funding rate arbitrage only
- Venues: Hyperliquid + Binance
- Symbols: BTC, ETH (configurable)
- Default mode: **shadow** (real data, no real orders)
- Frontend: Next.js opportunity list + positions + risk metrics + manual confirm

## Critical Rules

- Intent → Risk (with reservation) → OMS → Gateway → Adapter → Signer
- Orders must be persisted before submission
- UNKNOWN status: query first, never auto-retry or auto-hedge the other leg
- Outbox pattern for critical events
- Kill switch + venue status machine + single-leg protection
