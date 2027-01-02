import type { VenueId } from '@arb/domain';

export interface BalanceSnapshot {
  venue: VenueId;
  account: string;
  free: string;
  locked: string;
  updatedAt: number;
}

export interface PositionRow {
  venue: VenueId;
  symbol: string;
  size: string; // signed
  entryPx?: string;
  unrealizedPnl?: string;
  updatedAt: number;
}

/** In-memory inventory; production backs with acct.* events + REST */
export class Inventory {
  private balances = new Map<string, BalanceSnapshot>();
  private positions = new Map<string, PositionRow>();

  private bkey(venue: string, account: string) {
    return `${venue}:${account}`;
  }
  private pkey(venue: string, symbol: string) {
    return `${venue}:${symbol}`;
  }

  setBalance(b: BalanceSnapshot) {
    this.balances.set(this.bkey(b.venue, b.account), b);
  }

  setPosition(p: PositionRow) {
    this.positions.set(this.pkey(p.venue, p.symbol), p);
  }

  getBalance(venue: VenueId, account = 'default'): BalanceSnapshot | undefined {
    return this.balances.get(this.bkey(venue, account));
  }

  getPosition(venue: VenueId, symbol: string): PositionRow | undefined {
    return this.positions.get(this.pkey(venue, symbol));
  }

  listPositions(venue?: VenueId): PositionRow[] {
    const all = [...this.positions.values()];
    return venue ? all.filter((p) => p.venue === venue) : all;
  }

  /** External reduce (liq/ADL) should mark size change for OMS UNWINDING */
  applyExternalSize(
    venue: VenueId,
    symbol: string,
    newSize: string,
  ): { previous?: string; changed: boolean } {
    const cur = this.getPosition(venue, symbol);
    const previous = cur?.size;
    this.setPosition({
      venue,
      symbol,
      size: newSize,
      entryPx: cur?.entryPx,
      unrealizedPnl: cur?.unrealizedPnl,
      updatedAt: Date.now(),
    });
    return {
      previous,
      changed: previous !== undefined && previous !== newSize,
    };
  }
}
