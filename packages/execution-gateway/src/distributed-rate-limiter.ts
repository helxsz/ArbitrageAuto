import { readFileSync } from 'fs';
import { join } from 'path';
import type Redis from 'ioredis';
import type { VenueId } from '@arb/domain';
import {
  DEFAULT_BUCKETS,
  bucketKey,
  type BucketParams,
  type RateAction,
} from './rate-limit-config';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  reason?: 'OK' | 'RATE_LIMITED' | 'VENUE_BLOCKED' | 'REDIS_ERROR' | 'LOCAL_FALLBACK_DENIED';
}

export interface DistributedRateLimiterOptions {
  redis: Redis;
  /** Override default bucket params */
  buckets?: typeof DEFAULT_BUCKETS;
  /** Fail-closed on Redis errors for open (place); reduce may use local fallback */
  failClosedOnRedisError?: boolean;
  /** Optional local fallback limiter when Redis is down (reduce-only path) */
  localFallback?: LocalTokenBucket;
}

/** Process-local token bucket for emergency reduce when Redis is down */
export class LocalTokenBucket {
  private state = new Map<string, { tokens: number; ts: number }>();

  tryTake(key: string, params: BucketParams, cost = 1): boolean {
    const now = Date.now();
    let s = this.state.get(key);
    if (!s) {
      s = { tokens: params.capacity, ts: now };
      this.state.set(key, s);
    }
    const delta = (now - s.ts) / 1000;
    s.tokens = Math.min(params.capacity, s.tokens + delta * params.refillPerSec);
    s.ts = now;
    if (s.tokens < cost) return false;
    s.tokens -= cost;
    return true;
  }
}

const LUA = `
local key = KEYS[1]
local capacity = tonumber(ARGV[1])
local rate = tonumber(ARGV[2])
local cost = tonumber(ARGV[3])
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local data = redis.call('HMGET', key, 'tokens', 'ts')
local tokens = tonumber(data[1])
local ts = tonumber(data[2])
if tokens == nil then
  tokens = capacity
  ts = now
end
local delta = math.max(0, now - ts) / 1000.0
tokens = math.min(capacity, tokens + delta * rate)
ts = now
local allowed = 0
if tokens >= cost then
  tokens = tokens - cost
  allowed = 1
end
redis.call('HMSET', key, 'tokens', tostring(tokens), 'ts', tostring(ts))
redis.call('PEXPIRE', key, 120000)
return { allowed, tostring(tokens) }
`;

/**
 * Multi-instance token bucket via Redis Lua.
 * Separate buckets per venue + action; opens cannot starve cancels/reduces.
 */
export class DistributedRateLimiter {
  private readonly redis: Redis;
  private readonly buckets: typeof DEFAULT_BUCKETS;
  private readonly failClosed: boolean;
  private readonly localFallback: LocalTokenBucket;
  /** Dynamic multipliers after 429 (venue:action → factor 0..1) */
  private throttleFactor = new Map<string, number>();
  /** Hard block until ts (from venue DEGRADED / manual) */
  private venueBlockedUntil = new Map<string, number>();

  constructor(opts: DistributedRateLimiterOptions) {
    this.redis = opts.redis;
    this.buckets = opts.buckets ?? DEFAULT_BUCKETS;
    this.failClosed = opts.failClosedOnRedisError ?? true;
    this.localFallback = opts.localFallback ?? new LocalTokenBucket();
  }

  /** Map business intent to rate action */
  static actionFor(opts: {
    op: 'place' | 'cancel' | 'query';
    reduceOnly?: boolean;
  }): RateAction {
    if (opts.op === 'query') return 'query';
    if (opts.op === 'cancel') return 'cancel';
    if (opts.reduceOnly) return 'reduce';
    return 'place';
  }

  blockVenue(venue: string, untilMs: number) {
    this.venueBlockedUntil.set(venue, untilMs);
  }

  clearVenueBlock(venue: string) {
    this.venueBlockedUntil.delete(venue);
  }

  /** Call on HTTP 429 / 418 from exchange */
  onExchangeThrottle(venue: VenueId, action: RateAction, retryAfterMs?: number) {
    const k = `${venue}:${action}`;
    const prev = this.throttleFactor.get(k) ?? 1;
    this.throttleFactor.set(k, Math.max(0.1, prev * 0.5));
    if (retryAfterMs && retryAfterMs > 0) {
      this.blockVenue(venue, Date.now() + retryAfterMs);
    }
  }

  /** Gradually recover factor toward 1 */
  onExchangeOk(venue: VenueId, action: RateAction) {
    const k = `${venue}:${action}`;
    const prev = this.throttleFactor.get(k) ?? 1;
    this.throttleFactor.set(k, Math.min(1, prev + 0.1));
  }

  private params(venue: VenueId, action: RateAction): BucketParams {
    const base =
      this.buckets[venue]?.[action] ?? {
        capacity: 5,
        refillPerSec: 2,
        defaultCost: 1,
      };
    const factor = this.throttleFactor.get(`${venue}:${action}`) ?? 1;
    return {
      capacity: Math.max(1, base.capacity * factor),
      refillPerSec: Math.max(0.1, base.refillPerSec * factor),
      defaultCost: base.defaultCost,
    };
  }

  async tryTake(input: {
    venue: VenueId;
    action: RateAction;
    account?: string;
    cost?: number;
  }): Promise<RateLimitResult> {
    const { venue, action, account = 'default' } = input;
    const blockedUntil = this.venueBlockedUntil.get(venue) ?? 0;
    if (Date.now() < blockedUntil) {
      return { allowed: false, remaining: 0, reason: 'VENUE_BLOCKED' };
    }

    const params = this.params(venue, action);
    const cost = input.cost ?? params.defaultCost;
    const key = bucketKey(venue, action, account);

    try {
      const result = (await this.redis.eval(
        LUA,
        1,
        key,
        String(params.capacity),
        String(params.refillPerSec),
        String(cost),
      )) as [number | string, string];

      const allowed = Number(result[0]) === 1;
      const remaining = Number(result[1]);
      return {
        allowed,
        remaining,
        reason: allowed ? 'OK' : 'RATE_LIMITED',
      };
    } catch {
      // Redis down
      if (action === 'reduce' || action === 'cancel') {
        const ok = this.localFallback.tryTake(key, params, cost);
        return {
          allowed: ok,
          remaining: ok ? 1 : 0,
          reason: ok ? 'OK' : 'LOCAL_FALLBACK_DENIED',
        };
      }
      if (this.failClosed) {
        return { allowed: false, remaining: 0, reason: 'REDIS_ERROR' };
      }
      const ok = this.localFallback.tryTake(key, params, cost);
      return {
        allowed: ok,
        remaining: 0,
        reason: ok ? 'OK' : 'LOCAL_FALLBACK_DENIED',
      };
    }
  }
}
