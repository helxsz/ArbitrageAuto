import type { VenueId } from '@arb/domain';

export type RateAction = 'place' | 'cancel' | 'query' | 'reduce';

export interface BucketParams {
  /** Max tokens (burst) */
  capacity: number;
  /** Sustainable tokens / second */
  refillPerSec: number;
  /** Default cost per request */
  defaultCost: number;
}

/**
 * Per-venue, per-action buckets.
 * reduce/cancel are separate and sized so opens cannot starve exits.
 */
export const DEFAULT_BUCKETS: Record<
  VenueId,
  Record<RateAction, BucketParams>
> = {
  binance: {
    place: { capacity: 8, refillPerSec: 4, defaultCost: 1 },
    cancel: { capacity: 12, refillPerSec: 6, defaultCost: 1 },
    reduce: { capacity: 12, refillPerSec: 6, defaultCost: 1 },
    query: { capacity: 20, refillPerSec: 10, defaultCost: 1 },
  },
  hyperliquid: {
    place: { capacity: 6, refillPerSec: 3, defaultCost: 1 },
    cancel: { capacity: 10, refillPerSec: 5, defaultCost: 1 },
    reduce: { capacity: 10, refillPerSec: 5, defaultCost: 1 },
    query: { capacity: 15, refillPerSec: 8, defaultCost: 1 },
  },
};

export function bucketKey(
  venue: VenueId | string,
  action: RateAction,
  account = 'default',
): string {
  return `ratelimit:${venue}:${action}:${account}`;
}
