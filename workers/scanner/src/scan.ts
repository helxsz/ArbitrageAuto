import {
  entrySpreadPct,
  exitSpreadPct,
  roundtripCostNow,
  netHourlyRate,
  aprFromHourly,
  breakevenEntry,
  paybackHours,
  type SpreadInput,
} from '@arb/domain';
import type { Opportunity } from '@arb/strategy';
import type { MarketState } from './market-state';

export interface ScanConfig {
  /** Total round-trip fee as percent (4 legs). Default ~0.08% rough. */
  feePct: number;
  /** Assumed total slippage percent. */
  slippagePct: number;
  /** Max age of tick/funding data. */
  maxAgeMs: number;
  /** Min net hourly rate to emit (e.g. 0.00001 = 0.001%/h). */
  minNetHourlyRate: number;
  /** Max payback hours to consider. */
  maxPaybackHours: number;
  /** Min top-of-book size (base units) on both sides for depthOk. */
  minTopSize: number;
  /** Venues to compare (exactly two for v1). */
  venues: [string, string];
}

const DEFAULT_SCAN: ScanConfig = {
  feePct: 0.08,
  slippagePct: 0.04,
  maxAgeMs: 15_000,
  minNetHourlyRate: 0,
  maxPaybackHours: 72,
  minTopSize: 0.001,
  venues: ['hyperliquid', 'binance'],
};

/**
 * For one symbol, evaluate both direction orientations:
 * A) long HL / short BN
 * B) long BN / short HL
 * Pick the one with higher net hourly rate if positive.
 */
export function scanSymbol(
  state: MarketState,
  symbol: string,
  cfg: Partial<ScanConfig> = {},
): Opportunity | null {
  const c = { ...DEFAULT_SCAN, ...cfg };
  const [vA, vB] = c.venues;

  if (!state.isFresh(vA, symbol, c.maxAgeMs) || !state.isFresh(vB, symbol, c.maxAgeMs)) {
    return null;
  }

  const tickA = state.getTick(vA, symbol)!;
  const tickB = state.getTick(vB, symbol)!;
  const fundA = state.getFunding(vA, symbol)!;
  const fundB = state.getFunding(vB, symbol)!;

  const depthOk =
    tickA.bidSz >= c.minTopSize &&
    tickA.askSz >= c.minTopSize &&
    tickB.bidSz >= c.minTopSize &&
    tickB.askSz >= c.minTopSize;

  // Direction 1: long A, short B  (collect funding if rateB > rateA)
  const oppAB = buildOpp({
    symbol,
    longVenue: vA as Opportunity['longVenue'],
    shortVenue: vB as Opportunity['shortVenue'],
    longTick: tickA,
    shortTick: tickB,
    longRate: fundA.rateHourly,
    shortRate: fundB.rateHourly,
    depthOk,
    c,
  });

  // Direction 2: long B, short A
  const oppBA = buildOpp({
    symbol,
    longVenue: vB as Opportunity['longVenue'],
    shortVenue: vA as Opportunity['shortVenue'],
    longTick: tickB,
    shortTick: tickA,
    longRate: fundB.rateHourly,
    shortRate: fundA.rateHourly,
    depthOk,
    c,
  });

  const candidates = [oppAB, oppBA].filter((o): o is Opportunity => o !== null);
  if (candidates.length === 0) return null;

  // Prefer higher net hourly rate
  candidates.sort(
    (a, b) => Number(b.netHourlyRate) - Number(a.netHourlyRate),
  );
  return candidates[0];
}

function buildOpp(args: {
  symbol: string;
  longVenue: Opportunity['longVenue'];
  shortVenue: Opportunity['shortVenue'];
  longTick: { bid: number; ask: number };
  shortTick: { bid: number; ask: number };
  longRate: number;
  shortRate: number;
  depthOk: boolean;
  c: ScanConfig;
}): Opportunity | null {
  const {
    symbol,
    longVenue,
    shortVenue,
    longTick,
    shortTick,
    longRate,
    shortRate,
    depthOk,
    c,
  } = args;

  const spread: SpreadInput = {
    longAsk: longTick.ask,
    shortBid: shortTick.bid,
    longBid: longTick.bid,
    shortAsk: shortTick.ask,
  };

  if (
    !(spread.longAsk > 0) ||
    !(spread.shortBid > 0) ||
    !(spread.longBid > 0) ||
    !(spread.shortAsk > 0)
  ) {
    return null;
  }

  const net = netHourlyRate({
    shortHourlyRate: shortRate,
    longHourlyRate: longRate,
  });

  if (net <= c.minNetHourlyRate) return null;

  const inPct = entrySpreadPct(spread);
  const outPct = exitSpreadPct(spread);
  // For scanner: use current Out as naive E[Out] (can be replaced by model later)
  const expectedExitSpread = outPct;

  const be = breakevenEntry({
    feePct: c.feePct,
    slippagePct: c.slippagePct,
    expectedExitSpread,
    entrySpread: inPct,
    netHourlyRate: net,
  });

  const pb = paybackHours({
    feePct: c.feePct,
    slippagePct: c.slippagePct,
    expectedExitSpread,
    entrySpread: inPct,
    netHourlyRate: net,
  });

  if (!Number.isFinite(pb) || pb > c.maxPaybackHours) return null;

  const rt = roundtripCostNow(spread);

  return {
    symbol,
    longVenue,
    shortVenue,
    netHourlyRate: String(net),
    expectedExitSpread,
    breakevenEntry: be,
    paybackHours: pb,
    cause: `funding net=${(net * 100).toFixed(4)}%/h APR~${aprFromHourly(net).toFixed(1)}% In=${inPct.toFixed(4)}% Out=${outPct.toFixed(4)}% RT=${rt.toFixed(4)}%`,
    depthOk,
    raw: {
      entrySpreadPct: inPct,
      exitSpreadPct: outPct,
      roundtripCostNow: rt,
      longRate,
      shortRate,
      longAsk: spread.longAsk,
      shortBid: spread.shortBid,
    },
  };
}
