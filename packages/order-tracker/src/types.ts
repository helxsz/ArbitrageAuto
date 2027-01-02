import type { OrderStatus, VenueId } from '@arb/domain';

export type TrackedOrderPhase =
  | 'local' // written to DB, not yet submitted
  | 'in_flight' // submitted, awaiting ack/fill
  | 'terminal' // FILLED / CANCELLED / REJECTED
  | 'unknown'; // query inconclusive — NO auto re-place

export interface TrackedOrder {
  clientOrderId: string;
  intentId: string;
  groupId: string;
  venue: VenueId;
  legIndex: number;
  attempt: number;
  status: OrderStatus;
  phase: TrackedOrderPhase;
  submittedAt?: number;
  lastQueryAt?: number;
  queryAttempts: number;
  rawExchangeId?: string;
  note?: string;
}

export interface QueryPort {
  /** Adapter queryByClientId — null means not found on venue */
  queryByClientId(
    venue: VenueId,
    clientOrderId: string,
  ): Promise<{ status: string; filledQty: string; avgPx?: string; raw?: unknown } | null>;
}
