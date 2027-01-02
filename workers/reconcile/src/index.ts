/**
 * Reconcile worker
 *
 * 1. Hydrate OrderTracker from orders in UNKNOWN / SUBMITTED / PARTIAL
 * 2. Periodically reconcile via venue queryByClientId
 * 3. Persist status + outbox exec.order.state
 * 4. NEVER auto re-place
 *
 * Shadow note: queryByClientId is still stub on adapters → will mark unknown/reject
 * path safely without placing orders.
 */
import { eq, inArray } from 'drizzle-orm';
import { HyperliquidAdapter, BinanceAdapter } from '@arb/adapters';
import { loadConfig } from '@arb/config';
import { createDb, orders } from '@arb/db';
import type { OrderStatus, VenueId } from '@arb/domain';
import { insertOutbox, OutboxPublisher } from '@arb/messaging';
import { OrderTracker, type TrackedOrder } from '@arb/order-tracker';
import { createRedis } from '@arb/redis';
import { TOPICS } from '@arb/shared';
import { createQueryPort } from './query-port';

const config = loadConfig();
const LOOP_MS = Number(process.env.RECONCILE_INTERVAL_MS ?? 5_000);
const MAX_QUERY = Number(process.env.RECONCILE_MAX_QUERY ?? 5);

const redis = createRedis(config.redisUrl);
const db = createDb(config.databaseUrl);

const adapters = {
  hyperliquid: new HyperliquidAdapter({
    infoUrl: process.env.HL_INFO_URL ?? 'https://api.hyperliquid.xyz/info',
  }),
  binance: new BinanceAdapter({
    baseUrl: process.env.BINANCE_BASE_URL ?? config.binance?.baseUrl,
  }),
};

const tracker = new OrderTracker(createQueryPort(adapters), {
  maxQueryAttempts: MAX_QUERY,
  unknownRequeryMs: LOOP_MS,
});

const outboxPublisher = new OutboxPublisher(db as any, redis, {
  pollIntervalMs: 200,
});

const OPEN_STATUSES = ['NEW', 'SUBMITTED', 'PARTIAL', 'UNKNOWN'] as const;

async function hydrateFromDb() {
  const rows = await db
    .select()
    .from(orders)
    .where(inArray(orders.status, [...OPEN_STATUSES]));

  const tracked: TrackedOrder[] = rows.map((r) => {
    const status = r.status as OrderStatus;
    const phase =
      status === 'UNKNOWN'
        ? 'unknown'
        : status === 'NEW'
          ? 'local'
          : ['FILLED', 'CANCELLED', 'REJECTED'].includes(status)
            ? 'terminal'
            : 'in_flight';

    return {
      clientOrderId: r.clientOrderId,
      intentId: r.intentId,
      groupId: r.groupId,
      venue: r.venue as VenueId,
      legIndex: 0,
      attempt: 0,
      status,
      phase: phase as TrackedOrder['phase'],
      queryAttempts: 0,
      rawExchangeId: r.rawExchangeId ?? undefined,
      submittedAt: r.createdAt?.getTime(),
    };
  });

  tracker.hydrate(tracked);
  console.log('[reconcile] hydrated', tracked.length, 'open orders');
}

async function persistTracked(o: TrackedOrder) {
  await db.transaction(async (tx) => {
    await tx
      .update(orders)
      .set({
        status: o.status,
        rawExchangeId: o.rawExchangeId,
        updatedAt: new Date(),
      })
      .where(eq(orders.clientOrderId, o.clientOrderId));

    await insertOutbox(tx as any, {
      topic: TOPICS.EXEC_ORDER_STATE,
      key: `${o.venue}:${o.clientOrderId}`,
      payload: {
        client_order_id: o.clientOrderId,
        intent_id: o.intentId,
        group_id: o.groupId,
        venue: o.venue,
        status: o.status,
        phase: o.phase,
        note: o.note,
        query_attempts: o.queryAttempts,
        updated_at: Date.now(),
      },
      producer: 'reconcile',
      correlationId: o.intentId,
    });
  });
}

async function reconcileOnce() {
  // Re-hydrate occasionally for orders inserted by other processes
  await hydrateFromDb();

  const due = [
    ...tracker.list({ phase: 'unknown' }),
    ...tracker.list({ phase: 'in_flight' }),
  ].filter((o) => {
    if (o.queryAttempts >= MAX_QUERY && o.phase === 'unknown') return false;
    return true;
  });

  // Prefer listUnknownDue for unknown spacing
  const unknownDueIds = new Set(
    tracker.listUnknownDue().map((o) => o.clientOrderId),
  );

  for (const o of due) {
    if (o.phase === 'unknown' && !unknownDueIds.has(o.clientOrderId)) {
      continue;
    }

    // Shadow / stub adapters: queryByClientId throws or not implemented
    // Tracker maps errors → UNKNOWN without re-place
    const before = o.status;
    let after: TrackedOrder;
    try {
      after = await tracker.reconcile(o.clientOrderId);
    } catch (err: any) {
      console.error(
        '[reconcile] error',
        o.clientOrderId,
        err?.message ?? err,
      );
      after = tracker.markUnknown(
        o.clientOrderId,
        err?.message ?? 'reconcile_error',
      );
    }

    if (after.status !== before || after.phase === 'unknown') {
      try {
        await persistTracked(after);
        console.log(
          '[reconcile]',
          after.clientOrderId,
          `${before} → ${after.status}`,
          after.phase,
          after.note ?? '',
        );
      } catch (err: any) {
        // Order may not exist in DB yet (shadow path) — log only
        console.warn(
          '[reconcile] persist skipped',
          after.clientOrderId,
          err?.message ?? err,
        );
      }
    }

    // Hard guarantee
    if (tracker.allowsAutoReplace(after.clientOrderId)) {
      console.error(
        '[reconcile] BUG: allowsAutoReplace true — policy violation',
        after.clientOrderId,
      );
    }
  }
}

async function main() {
  console.log('[reconcile] starting', {
    intervalMs: LOOP_MS,
    maxQuery: MAX_QUERY,
    redis: config.redisUrl,
    database: config.databaseUrl,
  });

  await hydrateFromDb();
  outboxPublisher.start();

  while (true) {
    try {
      await reconcileOnce();
    } catch (err: any) {
      console.error('[reconcile] loop', err?.message ?? err);
    }
    await sleep(LOOP_MS);
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

process.on('SIGINT', () => {
  outboxPublisher.stop();
  redis.quit().catch(() => {});
  process.exit(0);
});

main().catch((e) => {
  console.error('[reconcile] fatal', e);
  process.exit(1);
});
