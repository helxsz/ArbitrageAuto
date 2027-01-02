# Shadow Pipeline Worker

End-to-end **paper** path (no orders, no Signer):

```text
strategy.opportunity.event
        │
        ▼
FundingRateStrategy.propose()  →  ArbitrageIntent (mode=shadow)
        │
        ▼
RiskEngine.evaluate()  →  risk.intent.verdict  (APPROVE | REJECT)
        │ APPROVE only
        ▼
strategy.shadow.record   (intent + verdict + book snapshot)
```

## Topics

| Direction | Topic | Key |
|-----------|-------|-----|
| in | `strategy.opportunity.event` | symbol |
| out | `strategy.intent.event` | intent_id |
| out | `risk.intent.verdict` | intent_id |
| out | `strategy.shadow.record` | intent_id |

## Risk rules (v1)

- `KillSwitchRule` — snapshot default `NORMAL`
- `VenueStatusRule` — both venues default `ACTIVE`

Snapshot is currently synthetic; wire to real `risk.killswitch.state` / `risk.venue.state` later.

## Run full shadow stack

```bash
# Redis required
pnpm --filter @arb/worker-collector dev
pnpm --filter @arb/worker-scanner dev
pnpm --filter @arb/worker-shadow-pipeline dev
```

## Env

| Variable | Default |
|----------|--------|
| `REDIS_URL` | `redis://127.0.0.1:6379` |
| `SHADOW_SIZE_HINT` | `0.01` |
| `SHADOW_GROUP` | `shadow-pipeline-group` |

## Guarantees

- Never calls adapters `place` / `cancel`
- Never calls Signer
- Intent always forced `mode: 'shadow'`
- Even if `ARB_MODE=live`, this worker stays shadow-only
