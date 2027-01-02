import type { RiskSnapshot } from '@arb/risk';

/**
 * Live risk control plane snapshot.
 * Per architecture: if killswitch/venue state cannot be read → ONLY_CLOSE.
 */
export class RiskSnapshotStore {
  private killSwitch: RiskSnapshot['killSwitch'] = 'ONLY_CLOSE';
  private killReason = 'startup_default';
  private venueStatus: Record<string, string> = {
    hyperliquid: 'SUSPENDED',
    binance: 'SUSPENDED',
  };
  private openExposure = 0;
  private netDeltaPct = 0;
  private lastUpdateAt = 0;

  getSnapshot(): RiskSnapshot {
    return {
      killSwitch: this.killSwitch,
      venueStatus: { ...this.venueStatus },
      openExposure: this.openExposure,
      netDeltaPct: this.netDeltaPct,
    };
  }

  setKillSwitch(
    state: RiskSnapshot['killSwitch'],
    reason?: string,
  ) {
    this.killSwitch = state;
    this.killReason = reason ?? '';
    this.lastUpdateAt = Date.now();
  }

  setVenueStatus(venue: string, status: string) {
    this.venueStatus[venue] = status;
    this.lastUpdateAt = Date.now();
  }

  setExposure(openExposure: number, netDeltaPct: number) {
    this.openExposure = openExposure;
    this.netDeltaPct = netDeltaPct;
  }

  getMeta() {
    return {
      killSwitch: this.killSwitch,
      killReason: this.killReason,
      venueStatus: this.venueStatus,
      lastUpdateAt: this.lastUpdateAt,
    };
  }
}
