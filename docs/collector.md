# Collector Worker

Polls Hyperliquid + Binance public endpoints and publishes **T-class** market data.

## Topics published

| Topic | Key | Payload highlights |
|-------|-----|--------------------|
| `md.funding.update` | `venue:symbol` | rate_hourly, next_funding_time, venue_ts, local_ts |
| `md.book.update` | `venue:symbol` | bids/asks (top N), venue_ts, local_ts |
| `md.tick.update` | `venue:symbol` | bid/ask/sizes, lag_ms |
| `ops.health.update` | `collector` | ok, stale list |

## Env

| Variable | Default | Meaning |
|----------|---------|--------|
| `REDIS_URL` | `redis://127.0.0.1:6379` | Redis |
| `ARB_SYMBOLS` | `BTC,ETH` | Comma-separated |
| `COLLECTOR_FUNDING_MS` | `5000` | Funding poll interval |
| `COLLECTOR_BOOK_MS` | `1000` | Book poll interval |
| `HL_INFO_URL` | `https://api.hyperliquid.xyz/info` | Hyperliquid info endpoint |
| `BINANCE_BASE_URL` | `https://fapi.binance.com` | Binance futures base |

## Run

```bash
# requires Redis
pnpm --filter @arb/worker-collector dev
```

## Notes

- No API keys required.
- Direct `XADD` (no outbox) — telemetry is allowed to drop under backlog.
- Stale > 15s is reported on health.
- Restart-safe; no local state beyond in-memory seq counters.
