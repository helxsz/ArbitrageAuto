# Reconcile Worker

Periodically reconciles non-terminal orders via venue `queryByClientId`.

## Behavior

1. Load `orders` with status in `NEW | SUBMITTED | PARTIAL | UNKNOWN`
2. Hydrate `OrderTracker`
3. For each due order call `tracker.reconcile(clientOrderId)`
4. Persist status change + `exec.order.state` via outbox
5. **Never** auto re-place (`allowsAutoReplace` must stay false)

## Adapter note

`queryByClientId` is still a stub on HL/BN adapters. Until implemented:

- reconcile errors → stay / mark `UNKNOWN`
- no orders are submitted by this worker

## Env

| Variable | Default |
|----------|--------|
| `RECONCILE_INTERVAL_MS` | `5000` |
| `RECONCILE_MAX_QUERY` | `5` |
| `DATABASE_URL` | required for persist |
| `REDIS_URL` | outbox publish |

## Run

```bash
pnpm --filter @arb/worker-reconcile dev
```

## Safety

- No `place` / `cancel` calls
- Max query attempts then stop hammering UNKNOWN
- Illegal if `allowsAutoReplace` ever returns true (logged as BUG)
