/**
 * §13.2 cost & funding formulas (pure functions).
 * Prices/rates as numbers for calculation; production should use decimal lib.
 */

export interface SpreadInput {
  longAsk: number;   // L_ask
  shortBid: number;  // S_bid
  longBid: number;   // L_bid (for exit)
  shortAsk: number;  // S_ask (for exit)
}

/** Entry spread In = (S_bid / L_ask - 1) * 100 */
export function entrySpreadPct(s: SpreadInput): number {
  return (s.shortBid / s.longAsk - 1) * 100;
}

/** Exit spread Out = -(S_ask / L_bid - 1) * 100 */
export function exitSpreadPct(s: SpreadInput): number {
  return -(s.shortAsk / s.longBid - 1) * 100;
}

/** Current round-trip cost (always <= 0). Liquidity filter only. */
export function roundtripCostNow(s: SpreadInput): number {
  return entrySpreadPct(s) + exitSpreadPct(s);
}

export interface FundingInput {
  shortHourlyRate: number;
  longHourlyRate: number;
}

export function netHourlyRate(f: FundingInput): number {
  return f.shortHourlyRate - f.longHourlyRate;
}

export function aprFromHourly(hourly: number): number {
  return hourly * 24 * 365 * 100; // percent
}

export interface BreakevenInput {
  feePct: number;       // total 4-leg fees as %
  slippagePct: number;  // total slippage as %
  expectedExitSpread: number; // E[Out]
  entrySpread: number;  // In
  netHourlyRate: number;
}

/** Breakeven entry (excluding funding) = fee% + slip% - E[Out] */
export function breakevenEntry(i: BreakevenInput): number {
  return i.feePct + i.slippagePct - i.expectedExitSpread;
}

/** Payback hours. Returns Infinity if netHourlyRate <= 0. */
export function paybackHours(i: BreakevenInput): number {
  if (i.netHourlyRate <= 0) return Number.POSITIVE_INFINITY;
  const residual = Math.max(0, i.feePct + i.slippagePct - i.entrySpread - i.expectedExitSpread);
  return residual / i.netHourlyRate;
}

/** Property: at the same moment Out <= -In */
export function assertOutLeNegIn(s: SpreadInput): boolean {
  return exitSpreadPct(s) <= -entrySpreadPct(s) + 1e-12;
}
