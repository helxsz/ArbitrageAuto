/**
 * Shadow pipeline worker
 *
 * strategy.opportunity.event
 *   → FundingRateStrategy.propose() → ArbitrageIntent (mode=shadow)
 *   → RiskEngine.evaluate()
 *   → publish risk.intent.verdict
 *   → if all PASS → publish strategy.shadow.record
 *   → NEVER creates real orders / never calls Signer
 */
import { loadConfig } from '@arb/config';
import type { ArbitrageIntent, RiskVerdict } from '@arb/domain';
import { createRedis } from '@arb/redis';
import { RiskEngine, KillSwitchRule, VenueStatusRule } from '@arb/risk';
import type { RiskSnapshot } from '@arb/risk';
import { TOPICS, type BusMessage } from '@arb/shared';
import { FundingRateStrategy, type Opportunity } from '@arb/strategy';
import { StreamPublisher } from './publisher';

const config = loadConfig();
const GROUP = process.env.SHADOW_GROUP ?? 'shadow-pipeline-group';
const CONSUMER = process.env.SHADOW_CONSUMER ?? `shadow-${process.pid}`;
const BLOCK_MS = 2_000;
const SIZE_HINT = Number(process.env.SHADOW_SIZE_HINT ?? 0.01);

const redis = createRedis(config.redisUrl);
const pub = new StreamPublisher(redis, 'shadow-pipeline');

const strategy = new FundingRateStrategy();
const risk = new RiskEngine({
  rules: [new KillSwitchRule(), new VenueStatusRule()],
});

/** Default optimistic snapshot for shadow phase (venues ACTIVE, kill NORMAL) */
function defaultSnapshot(): RiskSnapshot {
  return {
    netDeltaPct: 0,
    venueStatus: {
      hyperliquid: 'ACTIVE',
      binance: 'ACTIVE',
    },
    killSwitch: 'NORMAL',
    openExposure: 0,
  };
}

function isApproved(verdict: RiskVerdict): boolean {
  return verdict.rulesResult.every((r) => r.result === 'PASS');
}

function parseEnvelope(fields: string[]): BusMessage | null {
  const idx = fields.indexOf('data');
  if (idx < 0 || idx + 1 >= fields.length) return null;
  try {
    return JSON.parse(fields[idx + 1]) as BusMessage;
  } catch {
    return null;
  }
}

async function ensureGroup() {
  try {
    await redis.xgroup(
      'CREATE',
      TOPICS.STRATEGY_OPPORTUNITY_EVENT,
      GROUP,
      '0',
      'MKSTREAM',
    );
    console.log('[shadow] created group', GROUP);
  } catch (e: any) {
    if (!String(e.message).includes('BUSYGROUP')) throw e;
  }
}

async function handleOpportunity(opp: Opportunity) {
  // 1) Strategy proposes Intent (forced shadow mode)
  const intent = await strategy.propose(opp, SIZE_HINT);
  if (!intent) {
    console.log('[shadow] strategy skipped', opp.symbol, opp.cause?.slice(0, 80));
    return;
  }

  // Force shadow regardless of strategy default
  const shadowIntent: ArbitrageIntent = {
    ...intent,
    mode: 'shadow',
  };

  // Publish intent event (K-class ideally via outbox; stream for now)
  await pub.publish(TOPICS.STRATEGY_INTENT_EVENT, shadowIntent.intentId, shadowIntent);

  // 2) Risk evaluate
  const snapshot = defaultSnapshot();
  const verdict = risk.evaluate(shadowIntent, snapshot);
  const approved = isApproved(verdict);

  await pub.publish(TOPICS.RISK_INTENT_VERDICT, shadowIntent.intentId, {
    ...verdict,
    decision: approved ? 'APPROVE' : 'REJECT',
  });

  if (!approved) {
    console.log(
      '[shadow] REJECT',
      shadowIntent.intentId,
      verdict.rulesResult.filter((r) => r.result === 'REJECT'),
    );
    return;
  }

  // 3) Shadow record only — no OMS live orders
  const shadowRecord = {
    intent_id: shadowIntent.intentId,
    decision: 'APPROVE',
    mode: 'shadow',
    symbol: opp.symbol,
    long_venue: opp.longVenue,
    short_venue: opp.shortVenue,
    net_hourly_rate: opp.netHourlyRate,
    expected_exit_spread: opp.expectedExitSpread,
    breakeven_entry: opp.breakevenEntry,
    payback_hours: opp.paybackHours,
    cause: opp.cause,
    intent: shadowIntent,
    verdict,
    book_snapshot: opp.raw ?? null,
    estimated_fee_pct: Number(process.env.SCAN_FEE_PCT ?? 0.08),
    estimated_slip_pct: Number(process.env.SCAN_SLIP_PCT ?? 0.04),
    recorded_at: new Date().toISOString(),
  };

  await pub.publish(
    TOPICS.STRATEGY_SHADOW_RECORD,
    shadowIntent.intentId,
    shadowRecord,
  );

  console.log(
    '[shadow] RECORDED',
    opp.symbol,
    `intent=${shadowIntent.intentId.slice(0, 8)}`,
    `long=${opp.longVenue} short=${opp.shortVenue}`,
    `net=${(Number(opp.netHourlyRate) * 100).toFixed(4)}%/h`,
    `payback=${opp.paybackHours.toFixed(2)}h`,
  );
}

async function consumeLoop() {
  while (true) {
    try {
      const result = await redis.xreadgroup(
        'GROUP',
        GROUP,
        CONSUMER,
        'COUNT',
        20,
        'BLOCK',
        BLOCK_MS,
        'STREAMS',
        TOPICS.STRATEGY_OPPORTUNITY_EVENT,
        '>',
      );

      if (!result) continue;

      for (const [, messages] of result as [string, [string, string[]][]][]) {
        for (const [id, fields] of messages) {
          const env = parseEnvelope(fields);
          if (env?.payload) {
            try {
              await handleOpportunity(env.payload as Opportunity);
            } catch (err: any) {
              console.error('[shadow] handle error', err?.message ?? err);
            }
          }
          await redis.xack(TOPICS.STRATEGY_OPPORTUNITY_EVENT, GROUP, id);
        }
      }
    } catch (err: any) {
      console.error('[shadow] consume', err?.message ?? err);
      await sleep(500);
    }
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  console.log('[shadow-pipeline] starting', {
    mode: config.mode,
    group: GROUP,
    consumer: CONSUMER,
    sizeHint: SIZE_HINT,
    redis: config.redisUrl,
  });

  // Safety: this worker never goes live
  if (config.mode === 'live') {
    console.warn(
      '[shadow-pipeline] ARB_MODE=live ignored — this worker is shadow-only',
    );
  }

  await ensureGroup();
  await consumeLoop();
}

process.on('SIGINT', () => {
  redis.quit().catch(() => {});
  process.exit(0);
});

main().catch((e) => {
  console.error('[shadow-pipeline] fatal', e);
  process.exit(1);
});
