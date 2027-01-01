export type VenueId = 'hyperliquid' | 'binance';
export type StrategyType = 'funding_rate';
export type SizingMode = 'EQUAL_QTY';
export type ExecutionPolicy = 'CONCURRENT_IOC' | 'SEQUENTIAL_HEDGE' | 'BUNDLE_TX';
export type LegTimeoutAction = 'hedge' | 'unwind' | 'alert';
export type OrderSide = 'buy' | 'sell';
export type OrderType = 'IOC' | 'PostOnly' | 'Market' | 'Limit';

export type OrderStatus =
  | 'NEW'
  | 'SUBMITTED'
  | 'PARTIAL'
  | 'FILLED'
  | 'CANCELLED'
  | 'REJECTED'
  | 'UNKNOWN';

export type GroupStatus =
  | 'PENDING'
  | 'PARTIAL_FILLED'
  | 'HEDGED'
  | 'UNWINDING'
  | 'FAULTED'
  | 'CLOSED'
  | 'ABORTED';

export type VenueStatus =
  | 'ACTIVE'
  | 'DEGRADED'
  | 'MAINTENANCE'
  | 'REDUCE_ONLY'
  | 'SUSPENDED'
  | 'RETIRED';

export type RunMode = 'shadow' | 'live';

export interface Leg {
  venue: VenueId;
  instrument: string;
  side: OrderSide;
  qty: number;
  orderType: OrderType;
  maxSlippageBps: number;
  timeoutMs: number;
  reduceOnly: boolean;
  clientOrderId?: string;
}

export interface ArbitrageIntent {
  intentId: string;
  strategyType: StrategyType;
  sizingMode: SizingMode;
  legs: [Leg, Leg];
  entryThreshold: number;
  exitThreshold?: number;
  maxDivergenceStop: number;
  executionPolicy: ExecutionPolicy;
  cause: string;
  expectedExitSpread: number;
  breakevenEntry: number;
  paybackHours: number;
  legTimeoutAction: LegTimeoutAction;
  mode: RunMode;
  createdAt: number;
  validUntil: number;
  sizeHint?: number;
}

export interface RiskVerdict {
  intentId: string;
  orderParamsHash: string;
  validUntil: number;
  riskSignature: string;
  rulesResult: Array<{
    ruleId: string;
    result: 'PASS' | 'REJECT';
    code?: string;
    detail?: string;
  }>;
  exposureReservationId?: string;
}

export interface Order {
  id: string;
  clientOrderId: string;
  intentId: string;
  groupId: string;
  venue: VenueId;
  instrument: string;
  side: OrderSide;
  orderType: OrderType;
  qty: number;
  filledQty: number;
  avgFillPx?: number;
  status: OrderStatus;
  reduceOnly: boolean;
  fee?: number;
  createdAt: number;
  updatedAt: number;
  rawExchangeId?: string;
}

export interface Fill {
  id: string;
  orderId: string;
  clientOrderId: string;
  venue: VenueId;
  qty: number;
  px: number;
  fee: number;
  ts: number;
  tradeId: string;
}

export interface PositionGroup {
  groupId: string;
  intentId: string;
  status: GroupStatus;
  legs: Array<{
    venue: VenueId;
    instrument: string;
    side: OrderSide;
    qty: number;
    avgPx: number;
    realizedPnl: number;
  }>;
  netDelta: number;
  marginRatio?: number;
  liquidationDistancePct?: number;
  cumulativeFunding: number;
  createdAt: number;
  updatedAt: number;
  mode: RunMode;
}

export interface NetExposure {
  totalNotional: number;
  netDelta: number;
  byVenue: Record<VenueId, number>;
  byInstrument: Record<string, number>;
}

export interface Venue {
  venueId: VenueId;
  type: 'dex' | 'cex';
  status: VenueStatus;
  capitalLimit: number;
  lastHeartbeatAt: number;
}
