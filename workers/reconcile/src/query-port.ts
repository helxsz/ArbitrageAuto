import type { VenueAdapter } from '@arb/adapters';
import type { VenueId } from '@arb/domain';
import type { QueryPort } from '@arb/order-tracker';

/** Adapter-backed QueryPort for OrderTracker.reconcile */
export function createQueryPort(
  adapters: Record<string, VenueAdapter>,
): QueryPort {
  return {
    async queryByClientId(venue: VenueId, clientOrderId: string) {
      const adapter = adapters[venue];
      if (!adapter) {
        throw new Error(`no adapter for venue ${venue}`);
      }
      const result = await adapter.queryByClientId(clientOrderId);
      if (!result) return null;
      return {
        status: result.status,
        filledQty: result.filledQty,
        avgPx: result.avgPx,
        raw: result.raw,
      };
    },
  };
}
