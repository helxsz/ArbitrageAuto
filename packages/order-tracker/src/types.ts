import type { OrderStatus, VenueId } from '@arb/domain';

export type TrackedOrderPhase =
  | 'local'
  | 'in_flight'
  | 'terminal'
  | 'unknown';

export interface TrackedOrder {
  clientOrderId: string;
  intentId: string;
  groupId: string;
  venue: VenueId;
  legIndex: number;
  attempt: number;
  status: OrderStatus;
  phase: TrackedOrderPhase;
  /** Requested qty (string decimal) */
  qty?: string;
  filledQty: string;
  avgPx?: string;
  submittedAt?: number;
  lastQueryAt?: number;
  queryAttempts: number;
  rawExchangeId?: string;
  note?: string;
  updatedAt: number;
}

export interface VenueOrderSnapshot {
  status: string;
  filledQty: string;
  avgPx?: string;
  raw?: unknown;
}

export interface QueryPort {
  queryByClientId(
    venue: VenueId,
    clientOrderId: string,
  ): Promise<VenueOrderSnapshot | null>;
}

export type TrackerChangeReason =
  | 'register'
  | 'submit'
  | 'partial'
  | 'fill'
  | 'terminal'
  | 'unknown'
  | 'reconcile'
  | 'hydrate';

export type TrackerListener = (
  order: TrackedOrder,
  reason: TrackerChangeReason,
) => void;
