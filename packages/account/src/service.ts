import type { VenueAdapter } from '@arb/adapters';
import type { VenueId } from '@arb/domain';
import { Inventory } from './inventory';

export type AccountEventHandler = (event: {
  type: 'balance' | 'position' | 'liquidation';
  payload: unknown;
}) => void | Promise<void>;

/**
 * Account service skeleton
 * - Pulls positions from adapters when authenticated APIs exist
 * - Emits logical events for bus publisher (caller wires TOPICS)
 */
export class AccountService {
  readonly inventory = new Inventory();
  private handlers: AccountEventHandler[] = [];

  constructor(
    private readonly adapters: Partial<Record<VenueId, VenueAdapter>> = {},
  ) {}

  onEvent(handler: AccountEventHandler) {
    this.handlers.push(handler);
  }

  private async emit(
    type: 'balance' | 'position' | 'liquidation',
    payload: unknown,
  ) {
    for (const h of this.handlers) {
      await h({ type, payload });
    }
  }

  async refreshPositions(venue: VenueId): Promise<void> {
    const adapter = this.adapters[venue];
    if (!adapter) return;
    try {
      const positions = await adapter.getPositions();
      for (const p of positions) {
        this.inventory.setPosition({
          venue,
          symbol: p.symbol,
          size: p.size,
          entryPx: p.entryPx,
          unrealizedPnl: p.unrealizedPnl,
          updatedAt: Date.now(),
        });
        await this.emit('position', {
          venue,
          symbol: p.symbol,
          size: p.size,
        });
      }
    } catch {
      // read-only phase: getPositions may throw — ignore
    }
  }

  /** Hook for liquidation / ADL feeds */
  notifyLiquidation(payload: {
    venue: VenueId;
    symbol: string;
    sizeAfter: string;
  }) {
    this.inventory.applyExternalSize(
      payload.venue,
      payload.symbol,
      payload.sizeAfter,
    );
    return this.emit('liquidation', payload);
  }
}
