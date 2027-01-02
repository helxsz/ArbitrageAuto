/**
 * OMS worker (shadow-only)
 *
 * Consumes risk.intent.verdict (APPROVE) + strategy.intent.event cache
 * Creates PositionGroup via OmsOrchestrator, persists + outbox exec.group.state
 */
import { eq, inArray } from 'drizzle-orm';
import { loadConfig } from '@arb/config';
import {
  createDb,
  positionGroups,
  arbitrageIntents,
  riskVerdicts,
} from '@arb/db';
import type { ArbitrageIntent, PositionGroup, RiskVerdict } from '@arb/domain';
import { insertOutbox, OutboxPublisher } from '@arb/messaging';
import { OmsOrchestrator } from '@arb/oms';
import { createRedis } from '@arb/redis';
import { TOPICS, type BusMessage } from '@arb/shared';

const config = loadConfig();
const GROUP = process.env.OMS_GROUP ?? 'oms-group';
const CONSUMER = process.env.OMS_CONSUMER ?? `oms-${process.pid}`;
const BLOCK_MS = 2_000;

const redis = createRedis(config.redisUrl);
const db = createDb(config.databaseUrl);

const intentCache = new Map<string, ArbitrageIntent>();

const orchestrator = new OmsOrchestrator({
  saveGroup: async (group: PositionGroup) => {
    await db.transaction(async (tx) => {
      await tx
        .insert(positionGroups)
        .values({
          groupId: group.groupId,
          intentId: group.intentId,
          status: group.status,
          mode: group.mode,
          legs: group.legs as any,
          netDelta: String(group.netDelta),
          cumulativeFunding: String(group.cumulativeFunding),
          createdAt: new Date(group.createdAt),
          updatedAt: new Date(group.updatedAt),
        })
        .onConflictDoUpdate({
          target: positionGroups.groupId,
          set: {
            status: group.status,
            legs: group.legs as any,
            netDelta: String(group.netDelta),
            cumulativeFunding: String(group.cumulativeFunding),
            updatedAt: new Date(group.updatedAt),
          },
        });

      await insertOutbox(tx as any, {
        topic: TOPICS.EXEC_GROUP_STATE,
        key: group.intentId,
        payload: {
          group_id: group.groupId,
          intent_id: group.intentId,
          status: group.status,
          mode: group.mode,
          legs: group.legs,
          net_delta: group.netDelta,
          updated_at: group.updatedAt,
        },
        producer: 'oms',
        correlationId: group.intentId,
      });
    });
  },
  loadOpenGroups: async () => {
    const open = await db
      .select()
      .from(positionGroups)
      .where(
        inArray(positionGroups.status, [
          'PENDING',
          'PARTIAL_FILLED',
          'HEDGED',
          'UNWINDING',
          'FAULTED',
        ]),
      );

    const result: Array<{
      group: PositionGroup;
      intent: ArbitrageIntent;
      verdict: RiskVerdict;
    }> = [];

    for (const row of open) {
      const [intentRow] = await db
        .select()
        .from(arbitrageIntents)
        .where(eq(arbitrageIntents.intentId, row.intentId))
        .limit(1);
      const [verdictRow] = await db
        .select()
        .from(riskVerdicts)
        .where(eq(riskVerdicts.intentId, row.intentId))
        .limit(1);
      if (!intentRow || !verdictRow) continue;

      const intent = intentRow.payload as ArbitrageIntent;
      const verdict: RiskVerdict = {
        intentId: verdictRow.intentId,
        orderParamsHash: verdictRow.orderParamsHash,
        validUntil: verdictRow.validUntil.getTime(),
        riskSignature: verdictRow.riskSignature,
        rulesResult: verdictRow.rulesResult as RiskVerdict['rulesResult'],
        exposureReservationId: verdictRow.exposureReservationId ?? undefined,
      };
      const group: PositionGroup = {
        groupId: row.groupId,
        intentId: row.intentId,
        status: row.status as PositionGroup['status'],
        mode: row.mode as PositionGroup['mode'],
        legs: row.legs as PositionGroup['legs'],
        netDelta: Number(row.netDelta ?? 0),
        cumulativeFunding: Number(row.cumulativeFunding ?? 0),
        createdAt: row.createdAt?.getTime() ?? Date.now(),
        updatedAt: row.updatedAt?.getTime() ?? Date.now(),
      };
      result.push({ group, intent, verdict });
    }
    return result;
  },
});

const outboxPublisher = new OutboxPublisher(db as any, redis, {
  pollIntervalMs: 200,
});

function parseEnvelope(fields: string[]): BusMessage | null {
  const idx = fields.indexOf('data');
  if (idx < 0 || idx + 1 >= fields.length) return null;
  try {
    return JSON.parse(fields[idx + 1]) as BusMessage;
  } catch {
    return null;
  }
}

async function ensureGroup(topic: string) {
  try {
    await redis.xgroup('CREATE', topic, GROUP, '0', 'MKSTREAM');
  } catch (e: any) {
    if (!String(e.message).includes('BUSYGROUP')) throw e;
  }
}

async function handleVerdict(payload: Record<string, unknown>) {
  const decision = String(payload.decision ?? '');
  if (decision !== 'APPROVE') return;

  const intentId = String(payload.intentId ?? payload.intent_id ?? '');
  if (!intentId) return;

  let intent = intentCache.get(intentId);
  if (!intent) {
    const [row] = await db
      .select()
      .from(arbitrageIntents)
      .where(eq(arbitrageIntents.intentId, intentId))
      .limit(1);
    if (!row) {
      console.warn('[oms] intent not found', intentId);
      return;
    }
    intent = row.payload as ArbitrageIntent;
  }

  if (intent.mode !== 'shadow') {
    console.warn('[oms] skip non-shadow intent', intentId);
    return;
  }

  const verdict: RiskVerdict = {
    intentId,
    orderParamsHash: String(payload.orderParamsHash ?? ''),
    validUntil: Number(payload.validUntil ?? Date.now() + 30_000),
    riskSignature: String(payload.riskSignature ?? ''),
    rulesResult: (payload.rulesResult as RiskVerdict['rulesResult']) ?? [],
    exposureReservationId: payload.exposureReservationId
      ? String(payload.exposureReservationId)
      : undefined,
  };

  const group = await orchestrator.onApprovedIntent(intent, verdict);
  console.log(
    '[oms] shadow group',
    group.groupId.slice(0, 8),
    group.status,
    intent.legs.map((l) => `${l.side}@${l.venue}`).join(' + '),
  );
}

async function consumeLoop() {
  const topics = [TOPICS.RISK_INTENT_VERDICT, TOPICS.STRATEGY_INTENT_EVENT];
  for (const t of topics) await ensureGroup(t);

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
        ...topics,
        ...topics.map(() => '>'),
      );
      if (!result) continue;

      for (const [topic, messages] of result as [string, [string, string[]][]][]) {
        for (const [id, fields] of messages) {
          const env = parseEnvelope(fields);
          if (env?.payload) {
            try {
              if (topic === TOPICS.STRATEGY_INTENT_EVENT) {
                const intent = env.payload as ArbitrageIntent;
                if (intent?.intentId) intentCache.set(intent.intentId, intent);
              } else if (topic === TOPICS.RISK_INTENT_VERDICT) {
                await handleVerdict(env.payload as Record<string, unknown>);
              }
            } catch (err: any) {
              console.error('[oms] handle', err?.message ?? err);
            }
          }
          await redis.xack(topic, GROUP, id);
        }
      }
    } catch (err: any) {
      console.error('[oms] consume', err?.message ?? err);
      await sleep(500);
    }
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  console.log('[oms] starting shadow-only', {
    redis: config.redisUrl,
    database: config.databaseUrl,
  });

  const n = await orchestrator.recover();
  console.log('[oms] recovered open groups', n);

  outboxPublisher.start();
  await consumeLoop();
}

process.on('SIGINT', () => {
  outboxPublisher.stop();
  redis.quit().catch(() => {});
  process.exit(0);
});

main().catch((e) => {
  console.error('[oms] fatal', e);
  process.exit(1);
});
