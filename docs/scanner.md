# Scanner Worker

Consumes market telemetry and emits funding-rate **opportunities** using §13.2 formulas.

## Input topics (consumer group `scanner-group`)

| Topic | Use |
|-------|-----|
| `md.funding.update` | hourly funding per venue:symbol |
| `md.tick.update` | best bid/ask + sizes |

## Output

| Topic | Key | When |
|-------|-----|------|
| `strategy.opportunity.event` | `symbol` | net hourly rate > 0, payback ≤ max, depthOk |

## Logic (per symbol)

1. Require fresh tick + funding on **both** `hyperliquid` and `binance` (< 15s).
2. Evaluate two orientations:
   - long HL / short BN
   - long BN / short HL
3. `netHourlyRate = shortRate - longRate`
4. Entry/exit spreads from top of book (§13.2).
5. `expectedExitSpread` ≈ current Out (naive; replaceable by model).
6. Filter: net > 0, finite payback ≤ `SCAN_MAX_PAYBACK_H`, `depthOk`.
7. Publish best orientation.

## Env

| Variable | Default |
|----------|--------|
| `REDIS_URL` | `redis://127.0.0.1:6379` |
| `ARB_SYMBOLS` | `BTC,ETH` |
| `SCANNER_INTERVAL_MS` | `2000` |
| `SCAN_FEE_PCT` | `0.08` |
| `SCAN_SLIP_PCT` | `0.04` |
| `SCAN_MAX_PAYBACK_H` | `72` |
| `SCAN_MIN_TOP_SIZE` | `0.001` |

## Run (with collector)

```bash
# terminal 1
pnpm --filter @arb/worker-collector dev

# terminal 2
pnpm --filter @arb/worker-scanner dev
```

## Notes

- Read-only; never places orders.
- Opportunity is **T-class** (can drop under backlog).
- Strategy runtime / risk gate comes next before any Intent in live path.
