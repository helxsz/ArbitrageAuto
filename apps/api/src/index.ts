import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { serve } from '@hono/node-server';
import { desc, eq, sql } from 'drizzle-orm';
import { loadConfig } from '@arb/config';
import {
  createDb,
  arbitrageIntents,
  riskVerdicts,
  shadowRecords,
  riskControlState,
  exposureReservations,
  positionGroups,
} from '@arb/db';
import { createRedis } from '@arb/redis';
import { TOPICS } from '@arb/shared';
import { applyManualConfirm } from './confirm';

const config = loadConfig();
const db = createDb(config.databaseUrl);
const redis = createRedis(config.redisUrl);

const app = new Hono();

app.use(
  '*',
  cors({
    origin: process.env.CORS_ORIGIN ?? '*',
  }),
);

app.get('/health', async (c) => {
  let redisOk = false;
  try {
    redisOk = (await redis.ping()) === 'PONG';
  } catch {
    redisOk = false;
  }
  return c.json({
    ok: true,
    mode: config.mode,
    redis: redisOk,
    ts: new Date().toISOString(),
  });
});

app.get('/api/mode', (c) => c.json({ mode: config.mode }));

app.post('/api/mode', async (c) => {
  return c.json(
    { error: 'LIVE_SWITCH_NOT_IMPLEMENTED', current: config.mode },
    501,
  );
});

app.get('/api/opportunities', async (c) => {
  const limit = Math.min(Number(c.req.query('limit') ?? 50), 200);
  try {
    const entries = await redis.xrevrange(
      TOPICS.STRATEGY_OPPORTUNITY_EVENT,
      '+',
      '-',
      'COUNT',
      limit,
    );
    const items = entries.map(([id, fields]) => {
      const dataIdx = fields.indexOf('data');
      let payload: unknown = null;
      if (dataIdx >= 0 && fields[dataIdx + 1]) {
        try {
          const env = JSON.parse(fields[dataIdx + 1]);
          payload = env.payload ?? env;
        } catch {
          payload = null;
        }
      }
      return { stream_id: id, ...(payload as object) };
    });
    return c.json({ items, mode: config.mode });
  } catch (err: any) {
    return c.json({
      items: [],
      error: err?.message ?? String(err),
      mode: config.mode,
    });
  }
});

app.get('/api/shadow-records', async (c) => {
  const limit = Math.min(Number(c.req.query('limit') ?? 50), 200);
  const symbol = c.req.query('symbol');
  try {
    const rows = symbol
      ? await db
          .select()
          .from(shadowRecords)
          .where(eq(shadowRecords.symbol, symbol.toUpperCase()))
          .orderBy(desc(shadowRecords.createdAt))
          .limit(limit)
      : await db
          .select()
          .from(shadowRecords)
          .orderBy(desc(shadowRecords.createdAt))
          .limit(limit);

    return c.json({
      items: rows.map((r) => ({
        id: r.id,
        intent_id: r.intentId,
        symbol: r.symbol,
        created_at: r.createdAt,
        payload: r.payload,
      })),
      mode: config.mode,
    });
  } catch (err: any) {
    return c.json({ items: [], error: err?.message ?? String(err) }, 500);
  }
});

app.get('/api/intents', async (c) => {
  const limit = Math.min(Number(c.req.query('limit') ?? 50), 200);
  try {
    const rows = await db
      .select()
      .from(arbitrageIntents)
      .orderBy(desc(arbitrageIntents.createdAt))
      .limit(limit);
    return c.json({ items: rows, mode: config.mode });
  } catch (err: any) {
    return c.json({ items: [], error: err?.message ?? String(err) }, 500);
  }
});

app.get('/api/intents/:intentId', async (c) => {
  const intentId = c.req.param('intentId');
  try {
    const [intent] = await db
      .select()
      .from(arbitrageIntents)
      .where(eq(arbitrageIntents.intentId, intentId))
      .limit(1);
    if (!intent) return c.json({ error: 'NOT_FOUND' }, 404);

    const verdicts = await db
      .select()
      .from(riskVerdicts)
      .where(eq(riskVerdicts.intentId, intentId))
      .orderBy(desc(riskVerdicts.createdAt));

    const [shadow] = await db
      .select()
      .from(shadowRecords)
      .where(eq(shadowRecords.intentId, intentId))
      .limit(1);

    return c.json({ intent, verdicts, shadow: shadow ?? null });
  } catch (err: any) {
    return c.json({ error: err?.message ?? String(err) }, 500);
  }
});

/**
 * Manual confirm / reject (phase-1: audit only in shadow)
 * POST /api/intents/:intentId/confirm
 * body: { decision: 'CONFIRM' | 'REJECT', operator: string, note?: string }
 */
app.post('/api/intents/:intentId/confirm', async (c) => {
  const intentId = c.req.param('intentId');
  let body: {
    decision?: string;
    operator?: string;
    note?: string;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'INVALID_JSON' }, 400);
  }

  const decision = body.decision?.toUpperCase();
  if (decision !== 'CONFIRM' && decision !== 'REJECT') {
    return c.json({ error: 'decision must be CONFIRM or REJECT' }, 400);
  }
  if (!body.operator || body.operator.trim().length < 1) {
    return c.json({ error: 'operator required' }, 400);
  }

  try {
    const result = await applyManualConfirm(db as any, {
      intentId,
      decision: decision as 'CONFIRM' | 'REJECT',
      operator: body.operator.trim(),
      note: body.note,
    });
    if (!result.ok) {
      return c.json(result, 400);
    }
    return c.json(result);
  } catch (err: any) {
    return c.json({ error: err?.message ?? String(err) }, 500);
  }
});

/** Pending APPROVE intents without manual_confirm yet */
app.get('/api/confirm-queue', async (c) => {
  try {
    const approved = await db
      .select()
      .from(riskVerdicts)
      .where(eq(riskVerdicts.decision, 'APPROVE'))
      .orderBy(desc(riskVerdicts.createdAt))
      .limit(100);

    const items = [];
    for (const v of approved) {
      if (v.validUntil && v.validUntil.getTime() < Date.now()) continue;
      const [shadow] = await db
        .select()
        .from(shadowRecords)
        .where(eq(shadowRecords.intentId, v.intentId))
        .limit(1);
      const payload = (shadow?.payload as Record<string, unknown>) ?? {};
      if (payload.manual_confirm) continue;

      const [intent] = await db
        .select()
        .from(arbitrageIntents)
        .where(eq(arbitrageIntents.intentId, v.intentId))
        .limit(1);

      items.push({
        intent_id: v.intentId,
        verdict_id: v.verdictId,
        symbol: intent?.symbol,
        valid_until: v.validUntil,
        intent,
        verdict: v,
      });
    }
    return c.json({ items, mode: config.mode });
  } catch (err: any) {
    return c.json({ items: [], error: err?.message ?? String(err) }, 500);
  }
});

app.get('/api/risk/state', async (c) => {
  try {
    const rows = await db.select().from(riskControlState);
    const kill = rows.find((r) => r.kind === 'killswitch');
    const venues = rows.filter((r) => r.kind === 'venue');
    return c.json({
      killswitch: kill
        ? { state: kill.value, reason: kill.reason, updated_at: kill.updatedAt }
        : { state: 'ONLY_CLOSE', reason: 'missing', updated_at: null },
      venues: Object.fromEntries(
        venues.map((v) => [
          v.id,
          { status: v.value, reason: v.reason, updated_at: v.updatedAt },
        ]),
      ),
      mode: config.mode,
    });
  } catch (err: any) {
    return c.json({
      killswitch: { state: 'ONLY_CLOSE', reason: 'db_error' },
      venues: {},
      error: err?.message ?? String(err),
    });
  }
});

app.get('/api/risk/verdicts', async (c) => {
  const limit = Math.min(Number(c.req.query('limit') ?? 50), 200);
  try {
    const rows = await db
      .select()
      .from(riskVerdicts)
      .orderBy(desc(riskVerdicts.createdAt))
      .limit(limit);
    return c.json({ items: rows });
  } catch (err: any) {
    return c.json({ items: [], error: err?.message ?? String(err) }, 500);
  }
});

app.get('/api/risk/reservations', async (c) => {
  try {
    const rows = await db
      .select()
      .from(exposureReservations)
      .where(eq(exposureReservations.status, 'active'));
    return c.json({ items: rows });
  } catch (err: any) {
    return c.json({ items: [], error: err?.message ?? String(err) }, 500);
  }
});

app.get('/api/positions', async (c) => {
  try {
    const rows = await db
      .select()
      .from(positionGroups)
      .orderBy(desc(positionGroups.updatedAt))
      .limit(100);
    const netDelta = rows.reduce(
      (acc, r) => acc + Number(r.netDelta ?? 0),
      0,
    );
    return c.json({
      items: rows,
      net_delta: netDelta,
      mode: config.mode,
    });
  } catch (err: any) {
    return c.json({
      items: [],
      net_delta: 0,
      error: err?.message ?? String(err),
    });
  }
});

app.get('/api/dashboard', async (c) => {
  try {
    const [shadowCount] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(shadowRecords);
    const [intentCount] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(arbitrageIntents);
    const [approveCount] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(riskVerdicts)
      .where(eq(riskVerdicts.decision, 'APPROVE'));
    const [rejectCount] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(riskVerdicts)
      .where(eq(riskVerdicts.decision, 'REJECT'));

    const riskRows = await db.select().from(riskControlState);
    const recentShadow = await db
      .select()
      .from(shadowRecords)
      .orderBy(desc(shadowRecords.createdAt))
      .limit(10);

    return c.json({
      mode: config.mode,
      counts: {
        shadow_records: shadowCount?.count ?? 0,
        intents: intentCount?.count ?? 0,
        verdicts_approve: approveCount?.count ?? 0,
        verdicts_reject: rejectCount?.count ?? 0,
      },
      risk: riskRows,
      recent_shadow: recentShadow,
    });
  } catch (err: any) {
    return c.json({ error: err?.message ?? String(err), mode: config.mode }, 500);
  }
});

const port = Number(process.env.PORT ?? 3001);
console.log(`[api] starting on :${port} mode=${config.mode}`);
serve({ fetch: app.fetch, port });
