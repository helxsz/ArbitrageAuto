# Manual Confirm (Phase-1)

## Endpoints

| Method | Path | Purpose |
|--------|------|--------|
| GET | `/api/confirm-queue` | APPROVE intents without `manual_confirm` yet |
| POST | `/api/intents/:id/confirm` | `{ decision, operator, note? }` |

## Rules

1. Only latest verdict `APPROVE` and not expired
2. Shadow mode: CONFIRM writes audit into `shadow_records.payload.manual_confirm` + outbox `ops.manual_confirm.event`
3. **Does not place live orders**
4. Live switch remains 501

## Web

```bash
pnpm --filter @arb/api dev          # :3001
pnpm --filter @arb/web dev          # :3000, NEXT_PUBLIC_API_BASE=http://localhost:3001
```
