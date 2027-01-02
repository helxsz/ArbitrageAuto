# Order Tracker

Tracks local / in-flight / terminal / **UNKNOWN** orders.

## Hard rules

1. **Not found on venue after submit → `UNKNOWN`**
2. **Never auto re-place** the same `client_order_id`
3. New attempt → new id via `deriveClientOrderId(intent, leg, attempt+1)`
4. `UNKNOWN` only allows query (and upstream reduce-only), not opens

## client_order_id

```text
{intentId_hex16}-L{legIndex}-A{attempt}
```

## API (package)

```ts
const tracker = new OrderTracker(queryPort);

const local = tracker.registerLocal({ intentId, groupId, venue, legIndex: 0, attempt: 0 });
tracker.markSubmitted(local.clientOrderId);
// on timeout:
tracker.markUnknown(local.clientOrderId, 'submit_timeout');
await tracker.reconcile(local.clientOrderId);
// allowsAutoReplace → always false for policy safety
```

## Phases

| Phase | Meaning |
|-------|--------|
| `local` | DB only, not submitted |
| `in_flight` | Submitted, waiting |
| `terminal` | FILLED / CANCELLED / REJECTED |
| `unknown` | Needs inquiry; no auto replace |

## Integration

- Live OMS executor will call `registerLocal` → gateway → `markSubmitted` / `markUnknown`
- Shadow OMS does not create real tracked opens (simulated group only)
- Worker loop (future): `listUnknownDue()` → `reconcile()` on interval
