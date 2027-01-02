/** Simple per-venue token bucket (in-process). */
export class VenueRateLimiter {
  private tokens = new Map<string, { tokens: number; last: number }>();

  constructor(
    private readonly capacity: number = 10,
    private readonly refillPerSec: number = 5,
  ) {}

  tryTake(venue: string): boolean {
    const now = Date.now();
    let s = this.tokens.get(venue);
    if (!s) {
      s = { tokens: this.capacity, last: now };
      this.tokens.set(venue, s);
    }
    const elapsed = (now - s.last) / 1000;
    s.tokens = Math.min(this.capacity, s.tokens + elapsed * this.refillPerSec);
    s.last = now;
    if (s.tokens < 1) return false;
    s.tokens -= 1;
    return true;
  }
}
