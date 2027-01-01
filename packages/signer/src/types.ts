import type { RiskVerdict, VenueId } from '@arb/domain';

export interface SignRequest {
  venue: VenueId;
  action: 'place' | 'cancel' | 'transfer';
  payload: unknown;
  intentId?: string;
  clientOrderId: string;
  verdict?: RiskVerdict;
  reduceOnly: boolean;
}

export interface SignResult {
  ok: boolean;
  signedPayload?: unknown;
  reason?: string;
}
