import type { ArbitrageIntent } from '@arb/domain';

export type RuleResult =
  | { result: 'PASS' }
  | { result: 'REJECT'; code: string; until?: number; detail?: string };

export interface RiskSnapshot {
  netDeltaPct: number;
  venueStatus: Record<string, string>;
  killSwitch: 'NORMAL' | 'ONLY_CLOSE' | 'HALTED';
  openExposure: number;
  // extend as needed
}

export interface RiskRule {
  readonly id: string;
  check(intent: ArbitrageIntent, snapshot: RiskSnapshot): RuleResult;
}

/** Example: reject if kill switch is not NORMAL for open orders */
export class KillSwitchRule implements RiskRule {
  readonly id = 'kill_switch';
  check(intent: ArbitrageIntent, snapshot: RiskSnapshot): RuleResult {
    if (snapshot.killSwitch === 'HALTED') {
      return { result: 'REJECT', code: 'KILL_HALTED', detail: 'global halt' };
    }
    if (snapshot.killSwitch === 'ONLY_CLOSE' && !intent.legs.every((l) => l.reduceOnly)) {
      return { result: 'REJECT', code: 'KILL_ONLY_CLOSE', detail: 'only reduce allowed' };
    }
    return { result: 'PASS' };
  }
}

/** Example: both venues must be ACTIVE */
export class VenueStatusRule implements RiskRule {
  readonly id = 'venue_status';
  check(intent: ArbitrageIntent, snapshot: RiskSnapshot): RuleResult {
    for (const leg of intent.legs) {
      const st = snapshot.venueStatus[leg.venue] ?? 'UNKNOWN';
      if (st !== 'ACTIVE' && !leg.reduceOnly) {
        return {
          result: 'REJECT',
          code: 'VENUE_NOT_ACTIVE',
          detail: `${leg.venue}=${st}`,
        };
      }
    }
    return { result: 'PASS' };
  }
}
