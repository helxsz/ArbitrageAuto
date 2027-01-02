# OMS (Shadow-only skeleton)

## Components

| Module | Role |
|--------|------|
| `GroupExecutor` | Per-group state machine (`PENDING` → `HEDGED` in shadow) |
| `OmsOrchestrator` | Intent → executor map, recover from DB |
| `workers/oms` | Consumes verdicts, persists `position_groups` + `exec.group.state` outbox |

## Shadow path

```text
risk.intent.verdict (APPROVE)
        │
        ▼
OmsOrchestrator.onApprovedIntent (mode must be shadow)
        │
        ▼
GroupExecutor START → status=HEDGED (simulated equal qty, no gateway)
        │
        ▼
TX: position_groups upsert + outbox exec.group.state
```

Live `place` / Signer is explicitly rejected (`OMS_LIVE_NOT_ENABLED` / `LIVE_EXECUTION_NOT_IMPLEMENTED`).

## Run

```bash
# after shadow-pipeline is producing APPROVE verdicts
pnpm --filter @arb/worker-oms dev
```

## API

`GET /api/positions` will show groups written by this worker.
