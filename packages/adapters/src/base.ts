import type { VenueId } from '@arb/domain';

export type AdapterErrorKind = 'retryable' | 'fatal' | 'unknown' | 'manual';

export class AdapterError extends Error {
  constructor(
    message: string,
    public readonly kind: AdapterErrorKind,
    public readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'AdapterError';
  }
}

export interface ContractSpec {
  symbol: string;
  minQty: string;
  stepSize: string;
  multiplier: string;
  fundingIntervalHours: number;
  openInterestCap?: string;
}

export interface BookLevel {
  price: string;
  size: string;
}

export interface BookSnapshot {
  venue: VenueId;
  symbol: string;
  bids: BookLevel[];
  asks: BookLevel[];
  venueTs: number;
  localTs: number;
}

export interface FundingSnapshot {
  venue: VenueId;
  symbol: string;
  rateHourly: string;
  predicted?: string;
  nextFundingTime?: number;
  venueTs: number;
  localTs: number;
}

export interface PositionSnapshot {
  symbol: string;
  size: string;       // signed
  entryPx?: string;
  unrealizedPnl?: string;
  marginRatio?: string;
  liquidationPx?: string;
}

export interface PlaceOrderRequest {
  clientOrderId: string;
  symbol: string;
  side: 'buy' | 'sell';
  orderType: 'IOC' | 'PostOnly' | 'Market' | 'Limit';
  qty: string;
  price?: string;
  reduceOnly: boolean;
  /** Signed payload from Signer — adapter must not sign itself */
  signedPayload: unknown;
}

export interface PlaceOrderResult {
  rawExchangeId?: string;
  status: 'submitted' | 'unknown' | 'rejected';
  message?: string;
}

export interface CancelResult {
  success: boolean;
  status: 'cancelled' | 'unknown' | 'not_found';
}

export interface QueryOrderResult {
  clientOrderId: string;
  status: string;
  filledQty: string;
  avgPx?: string;
  raw?: unknown;
}

/**
 * Unified venue adapter interface.
 * Implementations must NOT hold private keys; signing goes through Signer.
 */
export interface VenueAdapter {
  readonly venueId: VenueId;

  getSpecs(symbols?: string[]): Promise<ContractSpec[]>;
  getBook(symbol: string, depth?: number): Promise<BookSnapshot>;
  getFunding(symbol: string): Promise<FundingSnapshot>;
  getPositions(): Promise<PositionSnapshot[]>;

  place(req: PlaceOrderRequest): Promise<PlaceOrderResult>;
  cancel(clientOrderId: string): Promise<CancelResult>;
  queryByClientId(clientOrderId: string): Promise<QueryOrderResult | null>;
}
