# Order Tracker (full)

## Lifecycle

```text
registerLocal (NEW/local)
    → markSubmitted (SUBMITTED/in_flight)
        → applyFill / markPartial (PARTIAL)
        → markTerminal FILLED|CANCELLED|REJECTED
        → markUnknown + reconcile (UNKNOWN ↔ inquiry)
```

## Hard policy

| Rule | Implementation |
|------|----------------|
| No auto re-place | `allowsAutoReplace()` always `false` |
| New attempt | `nextAttemptId` / new `deriveClientOrderId` |
| Lost submit | `markUnknown` → `reconcile` only |
| Open submit gate | `canSubmitOpen` only when `local`+`NEW` |
| Reduce-only | `canReduceOnly` true unless REJECTED/CANCELLED |

## API

```ts
const port = new InMemoryQueryPort(); // or adapter-backed QueryPort
const tracker = new OrderTracker(port, {
  onChange: (order, reason) => { /* persist / outbox */ },
});

const o = tracker.registerLocal({ intentId, groupId, venue, legIndex: 0, attempt: 0, qty: '1' });
tracker.markSubmitted(o.clientOrderId);
tracker.markUnknown(o.clientOrderId, 'timeout');
await tracker.reconcile(o.clientOrderId);
await tracker.reconcileDue();
```

## Files

- `tracker.ts` — core state machine
- `client-order-id.ts` — id derive/parse
- `map-status.ts` — venue status mapping
- `in-memory-query-port.ts` — test double
- `types.ts` — TrackedOrder, QueryPort, listeners

## Smoke

```bash
pnpm --filter @arb/order-tracker smoke
```
