# Distributed Rate Limit (Token Bucket)

## Design

- **Average rate + burst**: Redis Lua token bucket (`capacity`, `refillPerSec`)
- **Split by action**: `place` | `reduce` | `cancel` | `query` (separate keys)
- **Reduce reserve**: opens use `place` bucket; reduce-only uses `reduce` bucket so exits are not starved
- **Multi-instance**: one Redis key per `ratelimit:{venue}:{action}:{account}`
- **429 coupling**: halve throttle factor; optional venue `DEGRADED` + temporary block
- **Venue gate**: only `ACTIVE` allows opens; `REDUCE_ONLY`/`DEGRADED` allow reduce/cancel

## Redis key

```text
ratelimit:binance:place:default
ratelimit:binance:reduce:default
ratelimit:binance:cancel:default
```

## Lua

Atomic: TIME → refill → try deduct → HMSET + PEXPIRE.

## Fail behavior

| Path | Redis error |
|------|-------------|
| place (open) | **fail-closed** (reject) |
| reduce/cancel | local emergency bucket fallback |

## Usage

```ts
const limiter = new DistributedRateLimiter({ redis });
const gate = new VenueGate(limiter);
const gw = new ExecutionGateway({
  adapters, signer, tracker, rateLimiter: limiter, venueGate: gate,
});

// on risk.venue.state
gate.setStatus('binance', 'DEGRADED');

// on HTTP 429
gate.on429('binance', 'place', { degradeVenue: true, retryAfterMs: 60_000 });
```
