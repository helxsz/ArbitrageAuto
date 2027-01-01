import { randomUUID } from 'crypto';
import type { ArbitrageIntent } from '@arb/domain';
import type { Opportunity, Strategy } from './base';

/**
 * First-phase strategy: funding rate arbitrage (BTC/ETH).
 * Pure computation — no network, no keys.
 */
export class FundingRateStrategy implements Strategy {
  readonly name = 'funding_rate';
  readonly subscriptions = [
    'md.tick.update',
    'md.funding.update',
    'acct.balance.update',
  ];

  private paused = false;

  async onEvent(_event: unknown): Promise<void> {
    // optional: update internal cache from events
  }

  async propose(
    opportunity: Opportunity,
    sizeHint?: number,
  ): Promise<ArbitrageIntent | null> {
    if (this.paused) return null;
    if (!opportunity.depthOk) return null;
    if (Number(opportunity.netHourlyRate) <= 0) return null;
    if (opportunity.paybackHours <= 0) return null;

    const now = Date.now();
    const intentId = randomUUID();

    // Placeholder legs — real qty sizing comes from risk + depth later
    const qty = sizeHint ?? 0.01;

    const intent: ArbitrageIntent = {
      intentId,
      strategyType: 'funding_rate',
      sizingMode: 'EQUAL_QTY',
      legs: [
        {
          venue: opportunity.longVenue,
          instrument: opportunity.symbol,
          side: 'buy',
          qty,
          orderType: 'IOC',
          maxSlippageBps: 30,
          timeoutMs: 5000,
          reduceOnly: false,
        },
        {
          venue: opportunity.shortVenue,
          instrument: opportunity.symbol,
          side: 'sell',
          qty,
          orderType: 'IOC',
          maxSlippageBps: 30,
          timeoutMs: 5000,
          reduceOnly: false,
        },
      ],
      entryThreshold: opportunity.breakevenEntry,
      maxDivergenceStop: 1.0,
      executionPolicy: 'CONCURRENT_IOC',
      cause: opportunity.cause,
      expectedExitSpread: opportunity.expectedExitSpread,
      breakevenEntry: opportunity.breakevenEntry,
      paybackHours: opportunity.paybackHours,
      legTimeoutAction: 'unwind',
      mode: 'shadow',
      createdAt: now,
      validUntil: now + 60_000,
      sizeHint: qty,
    };

    return intent;
  }

  pause() {
    this.paused = true;
  }

  resume() {
    this.paused = false;
  }
}
