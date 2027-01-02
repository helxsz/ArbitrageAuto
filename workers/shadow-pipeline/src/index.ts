/**
 * Shadow pipeline (outbox + live risk snapshot)
 *
 * opportunity → Intent → Risk(snapshot from risk.* streams)
 *   → TX: intents / verdicts / shadow_records / exposure + outbox rows
 * OutboxPublisher → Redis Streams
 */
import { loadConfig } from '@arb/config';
import { createDb } from '@arb/db';
import type { ArbitrageIntent, RiskVerdict } from '@arb/domain';
import { insertOutbox, OutboxPublisher } from '@arb/messaging';
import { createRedis } from '@arb/redis';
import { RiskEngine, KillSwitchRule, VenueStatusRule } from '@arb/risk';
import { TOPICS, type BusMessage } from '@arb/shared';
import { FundingRateStrategy, type Opportunity } from '@arb/strategy';
import { riskControlState } from '@arb/db';
import { RiskSnapshotStore } from './risk-snapshot';
import { persistIntentAndVerdict } from './persist';

const config = loadConfig();
const GROUP = process.env.SHADOW_GROUP ?? 'shadow-pipeline-group';
const CONSUMER = process.env.SHADOW_CONSUMER ?? `shadow-${process.pid}`;
const RISK_GROUP = process.env.SHADOW_RISK_GROUP ?? 'shadow-risk-state-group';
const BLOCK_MS = 2_000;
const SIZE_HINT = Number(process.env.SHADOW_SIZE_HINT ?? 0.01);

const redis = createRedis(config.redisUrl);
const db = createDb(config.databaseUrl);
const snapshotStore = new RiskSnapshotStore();

const strategy = new FundingRateStrategy();
const risk = new RiskEngine({
  rules: [new KillSwitchRule(), new VenueStatusRule()],
});

const outboxPublisher = new OutboxPublisher(db as any, redis, {
  pollIntervalMs: 200,
  batchSize: 50,
});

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

async function ensureGroup(topic: string, group: string) {
  try {
    await redis.xgroup('CREATE', topic, group, '0', 'MKSTREAM');
  } catch (e: any) {
    if (!String(e.message).includes('BUSYGROUP')) throw e;
  }
}

/** Load last known control plane from DB; missing → keep ONLY_CLOSE defaults */
async function hydrateRiskStateFromDb() {
  try {
    const rows = await db.select().from(riskControlState);
    for (const row of rows) {
      if (row.kind === 'killswitch') {
        snapshotStore.setKillSwitch(
          row.value as any,
          row.reason ?? undefined,
        );
      } else if (row.kind === 'venue') {
        snapshotStore.setVenueStatus(row.id, row.value);
      }
    }
    console.log('[shadow] hydrated risk state', snapshotStore.getMeta());
  } catch (err: any) {
    console.warn(
      '[shadow] risk_control_state hydrate failed (table may not exist yet)',
      err?.message ?? err,
    );
  }
}

/**
 * Dev bootstrap: publish NORMAL + ACTIVE so shadow path can approve.
 * Production should come from dedicated risk service only.
 */
async function maybeBootstrapRiskState() {
  if (process.env.SHADOW_BOOTSTRAP_RISK !== '1') return;

  await db.transaction(async (tx) => {
    await tx
      .insert(riskControlState)
      .values([
        {
          id: 'killswitch',
          kind: 'killswitch',
          value: 'NORMAL',
          reason: 'bootstrap',
        },
        {
          id: 'hyperliquid',
          kind: 'venue',
          value: 'ACTIVE',
          reason: 'bootstrap',
        },
        {
          id: 'binance',
          kind: 'venue',
          value: 'ACTIVE',
          reason: 'bootstrap',
        },
      ])
      .onConflictDoNothing();

    await insertOutbox(tx as any, {
      topic: TOPICS.RISK_KILLSWITCH_STATE,
      key: 'global',
      payload: { state: 'NORMAL', reason: 'bootstrap' },
      producer: 'shadow-pipeline-bootstrap',
    });
    await insertOutbox(tx as any, {
      topic: TOPICS.RISK_VENUE_STATE,
      key: 'hyperliquid',
      payload: { venue: 'hyperliquid', state: 'ACTIVE', reason: 'bootstrap' },
      producer: 'shadow-pipeline-bootstrap',
    });
    await insertOutbox(tx as any, {
      topic: TOPICS.RISK_VENUE_STATE,
      key: 'binance',
      payload: { venue: 'binance', state: 'ACTIVE', reason: 'bootstrap' },
      producer: 'shadow-pipeline-bootstrap',
    });
  });

  snapshotStore.setKillSwitch('NORMAL', 'bootstrap');
  snapshotStore.setVenueStatus('hyperliquid', 'ACTIVE');
  snapshotStore.setVenueStatus('binance', 'ACTIVE');
  console.log('[shadow] bootstrapped risk state to NORMAL/ACTIVE');
}

async function handleOpportunity(opp: Opportunity) {
  const intent = await strategy.propose(opp, SIZE_HINT);
  if (!intent) return;

  const shadowIntent: ArbitrageIntent = { ...intent, mode: 'shadow' };
  const snapshot = snapshotStore.getSnapshot();
  const verdict = risk.evaluate(shadowIntent, snapshot);
  const decision = isApproved(verdict) ? 'APPROVE' : 'REJECT';

  await persistIntentAndVerdict({
    db,
    intent: shadowIntent,
    verdict,
    decision,
    opportunity: opp,
  });

  if (decision === 'REJECT') {
    console.log(
      '[shadow] REJECT',
      shadowIntent.intentId.slice(0, 8),
      'kill=' + snapshot.killSwitch,
      verdict.rulesResult.filter((r) => r.result === 'REJECT'),
    );
    return;
  }

  console.log(
    '[shadow] RECORDED+OUTBOX',
    opp.symbol,
    `intent=${shadowIntent.intentId.slice(0, 8)}`,
    `long=${opp.longVenue} short=${opp.shortVenue}`,
    `net=${(Number(opp.netHourlyRate) * 100).toFixed(4)}%/h`,
  );
}

async function consumeOpportunities() {
  await ensureGroup(TOPICS.STRATEGY_OPPORTUNITY_EVENT, GROUP);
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
              console.error('[shadow] handle', err?.message ?? err);
            }
          }
          await redis.xack(TOPICS.STRATEGY_OPPORTUNITY_EVENT, GROUP, id);
        }
      }
    } catch (err: any) {
      console.error('[shadow] consume opp', err?.message ?? err);
      await sleep(500);
    }
  }
}

async function consumeRiskState() {
  const topics = [TOPICS.RISK_KILLSWITCH_STATE, TOPICS.RISK_VENUE_STATE];
  for (const t of topics) await ensureGroup(t, RISK_GROUP);

  while (true) {
    try {
      const result = await redis.xreadgroup(
        'GROUP',
        RISK_GROUP,
        CONSUMER,
        'COUNT',
        20,
        'BLOCK',
        BLOCK_MS,
        'STREAMS',
        ...topics,
        ...topics.map(() => '>'),
      );
      if (!result) continue;

      for (const [topic, messages] of result as [string, [string, string[]][]][]) {
        for (const [id, fields] of messages) {
          const env = parseEnvelope(fields);
          if (env?.payload) {
            await applyRiskState(topic, env.payload as Record<string, unknown>);
          }
          await redis.xack(topic, RISK_GROUP, id);
        }
      }
    } catch (err: any) {
      console.error('[shadow] consume risk state', err?.message ?? err);
      await sleep(500);
    }
  }
}

async function applyRiskState(topic: string, p: Record<string, unknown>) {
  if (topic === TOPICS.RISK_KILLSWITCH_STATE) {
    const state = String(p.state ?? p.killSwitch ?? 'ONLY_CLOSE') as any;
    const reason = p.reason ? String(p.reason) : undefined;
    snapshotStore.setKillSwitch(state, reason);
    try {
      await db
        .insert(riskControlState)
        .values({
          id: 'killswitch',
          kind: 'killswitch',
          value: state,
          reason: reason ?? null,
          payload: p as any,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: riskControlState.id,
          set: {
            value: state,
            reason: reason ?? null,
            payload: p as any,
            updatedAt: new Date(),
          },
        });
    } catch (e: any) {
      console.warn('[shadow] persist killswitch', e?.message ?? e);
    }
    console.log('[shadow] killswitch →', state, reason ?? '');
    return;
  }

  if (topic === TOPICS.RISK_VENUE_STATE) {
    const venue = String(p.venue ?? p.key ?? '');
    const state = String(p.state ?? p.status ?? 'SUSPENDED');
    if (!venue) return;
    snapshotStore.setVenueStatus(venue, state);
    try {
      await db
        .insert(riskControlState)
        .values({
          id: venue,
          kind: 'venue',
          value: state,
          reason: p.reason ? String(p.reason) : null,
          payload: p as any,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: riskControlState.id,
          set: {
            value: state,
            reason: p.reason ? String(p.reason) : null,
            payload: p as any,
            updatedAt: new Date(),
          },
        });
    } catch (e: any) {
      console.warn('[shadow] persist venue', e?.message ?? e);
    }
    console.log('[shadow] venue', venue, '→', state);
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  console.log('[shadow-pipeline] starting', {
    mode: 'shadow-only',
    redis: config.redisUrl,
    database: config.databaseUrl,
    sizeHint: SIZE_HINT,
    risk: snapshotStore.getMeta(),
  });

  await hydrateRiskStateFromDb();
  await maybeBootstrapRiskState();

  outboxPublisher.start();
  console.log('[shadow] OutboxPublisher started');

  await Promise.all([consumeOpportunities(), consumeRiskState()]);
}

process.on('SIGINT', () => {
  outboxPublisher.stop();
  redis.quit().catch(() => {});
  process.exit(0);
});

main().catch((e) => {
  console.error('[shadow-pipeline] fatal', e);
  process.exit(1);
});
