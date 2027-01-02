import type { VenueId } from '@arb/domain';
import type { QueryPort, VenueOrderSnapshot } from './types';

/** Test / shadow double for QueryPort */
export class InMemoryQueryPort implements QueryPort {
  private store = new Map<string, VenueOrderSnapshot | null>();

  private key(venue: VenueId, clientOrderId: string) {
    return `${venue}:${clientOrderId}`;
  }

  set(
    venue: VenueId,
    clientOrderId: string,
    snapshot: VenueOrderSnapshot | null,
  ) {
    this.store.set(this.key(venue, clientOrderId), snapshot);
  }

  clear() {
    this.store.clear();
  }

  async queryByClientId(
    venue: VenueId,
    clientOrderId: string,
  ): Promise<VenueOrderSnapshot | null> {
    const k = this.key(venue, clientOrderId);
    if (!this.store.has(k)) return null;
    return this.store.get(k) ?? null;
  }
}
