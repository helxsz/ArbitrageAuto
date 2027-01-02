# Shadow Pipeline Worker

```text
strategy.opportunity.event
        │
        ▼
FundingRateStrategy.propose() → ArbitrageIntent (mode=shadow)
        │
        ▼
RiskEngine.evaluate(snapshot)   snapshot from risk.killswitch.state + risk.venue.state
        │
        ▼
Postgres TX:
  arbitrage_intents + risk_verdicts
  + exposure_reservations (on APPROVE)
  + shadow_records (on APPROVE)
  + outbox rows
        │
        ▼
OutboxPublisher → Redis Streams
  strategy.intent.event
  risk.intent.verdict
  risk.reservation.state
  strategy.shadow.record
```

## Risk snapshot rules

| Source | Topic | Default if missing |
|--------|-------|--------------------|
| Kill switch | `risk.killswitch.state` | **ONLY_CLOSE** |
| Venue | `risk.venue.state` | **SUSPENDED** |

Hydrates from `risk_control_state` table on startup. Updates applied live from streams and persisted back.

### Dev bootstrap

```bash
SHADOW_BOOTSTRAP_RISK=1 pnpm --filter @arb/worker-shadow-pipeline dev
```

Writes NORMAL + ACTIVE for HL/BN and publishes via outbox.

## Env

| Variable | Default |
|----------|--------|
| `DATABASE_URL` | `postgres://localhost:5432/arb` |
| `REDIS_URL` | `redis://127.0.0.1:6379` |
| `SHADOW_SIZE_HINT` | `0.01` |
| `SHADOW_BOOTSTRAP_RISK` | unset |

## Schema additions

- `shadow_records`
- `risk_control_state`
- `risk_verdicts.decision`

Apply migrations / `drizzle-kit push` before running.

## Guarantees

- No `place` / Signer calls
- K-class facts go DB → outbox → stream
- Missing risk state ⇒ cannot open (ONLY_CLOSE / SUSPENDED)
