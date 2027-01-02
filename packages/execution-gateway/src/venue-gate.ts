import type { VenueId, VenueStatus } from '@arb/domain';
import type { DistributedRateLimiter } from './distributed-rate-limiter';

/**
 * Couples venue state machine + rate limiter.
 * DEGRADED / REDUCE_ONLY / SUSPENDED block opens; cancels may still pass limiter.
 */
export class VenueGate {
  private status = new Map<string, VenueStatus>();

  constructor(private readonly limiter: DistributedRateLimiter) {
    this.status.set('hyperliquid', 'ACTIVE');
    this.status.set('binance', 'ACTIVE');
  }

  setStatus(venue: VenueId | string, status: VenueStatus, retryAfterMs?: number) {
    this.status.set(venue, status);
    if (
      status === 'DEGRADED' ||
      status === 'MAINTENANCE' ||
      status === 'SUSPENDED'
    ) {
      this.limiter.blockVenue(venue, Date.now() + (retryAfterMs ?? 30_000));
    }
    if (status === 'ACTIVE') {
      this.limiter.clearVenueBlock(venue);
    }
  }

  getStatus(venue: VenueId | string): VenueStatus {
    return this.status.get(venue) ?? 'SUSPENDED';
  }

  /** Whether a new open (non reduce-only) is allowed */
  allowsOpen(venue: VenueId | string): boolean {
    const s = this.getStatus(venue);
    return s === 'ACTIVE';
  }

  /** Reduce-only / cancel */
  allowsReduce(venue: VenueId | string): boolean {
    const s = this.getStatus(venue);
    return (
      s === 'ACTIVE' ||
      s === 'DEGRADED' ||
      s === 'REDUCE_ONLY'
    );
  }

  /** On exchange 429: throttle bucket + optional venue DEGRADED */
  on429(
    venue: VenueId,
    action: 'place' | 'cancel' | 'query' | 'reduce',
    opts?: { degradeVenue?: boolean; retryAfterMs?: number },
  ) {
    this.limiter.onExchangeThrottle(venue, action, opts?.retryAfterMs);
    if (opts?.degradeVenue) {
      this.setStatus(venue, 'DEGRADED', opts.retryAfterMs ?? 60_000);
    }
  }
}
