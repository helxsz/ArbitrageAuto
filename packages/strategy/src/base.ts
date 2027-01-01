import type { ArbitrageIntent } from '@arb/domain';

export interface Opportunity {
  symbol: string;
  longVenue: 'hyperliquid' | 'binance';
  shortVenue: 'hyperliquid' | 'binance';
  netHourlyRate: string;
  expectedExitSpread: number;
  breakevenEntry: number;
  paybackHours: number;
  cause: string;
  depthOk: boolean;
  raw?: unknown;
}

export interface Strategy {
  readonly name: string;
  readonly subscriptions: string[];

  onEvent(event: unknown): Promise<void>;
  propose(opportunity: Opportunity, sizeHint?: number): Promise<ArbitrageIntent | null>;
  onFill?(fill: unknown): Promise<void>;
  onRiskEvent?(evt: unknown): Promise<void>;
  pause(): void;
  resume(): void;
}
