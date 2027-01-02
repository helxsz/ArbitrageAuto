export interface TickState {
  bid: number;
  ask: number;
  bidSz: number;
  askSz: number;
  venueTs: number;
  localTs: number;
}

export interface FundingState {
  rateHourly: number;
  nextFundingTime?: number;
  venueTs: number;
  localTs: number;
}

/** In-memory latest market snapshot keyed by venue:symbol */
export class MarketState {
  private ticks = new Map<string, TickState>();
  private fundings = new Map<string, FundingState>();

  private key(venue: string, symbol: string) {
    return `${venue}:${symbol.toUpperCase()}`;
  }

  setTick(
    venue: string,
    symbol: string,
    tick: TickState,
  ) {
    this.ticks.set(this.key(venue, symbol), tick);
  }

  setFunding(
    venue: string,
    symbol: string,
    funding: FundingState,
  ) {
    this.fundings.set(this.key(venue, symbol), funding);
  }

  getTick(venue: string, symbol: string): TickState | undefined {
    return this.ticks.get(this.key(venue, symbol));
  }

  getFunding(venue: string, symbol: string): FundingState | undefined {
    return this.fundings.get(this.key(venue, symbol));
  }

  /** Data is stale if older than maxAgeMs */
  isFresh(venue: string, symbol: string, maxAgeMs: number): boolean {
    const now = Date.now();
    const t = this.getTick(venue, symbol);
    const f = this.getFunding(venue, symbol);
    if (!t || !f) return false;
    return now - t.localTs < maxAgeMs && now - f.localTs < maxAgeMs;
  }
}
