import type { VenueId, OrderSide, OrderType, RiskVerdict, RunMode } from '@arb/domain';

export interface GatewayPlaceRequest {
  mode: RunMode;
  venue: VenueId;
  clientOrderId: string;
  symbol: string;
  side: OrderSide;
  orderType: OrderType;
  qty: string;
  price?: string;
  reduceOnly: boolean;
  intentId: string;
  verdict?: RiskVerdict;
}

export type GatewayPlaceOutcome =
  | { ok: true; status: 'submitted'; rawExchangeId?: string }
  | { ok: false; status: 'rejected' | 'unknown' | 'shadow_skipped'; reason: string };

export interface GatewayCancelRequest {
  mode: RunMode;
  venue: VenueId;
  clientOrderId: string;
  reduceOnly?: boolean;
}

export type GatewayCancelOutcome =
  | { ok: true; status: 'cancelled' | 'unknown' }
  | { ok: false; status: 'rejected' | 'shadow_skipped' | 'unknown'; reason: string };
