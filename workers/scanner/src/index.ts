/**
 * Scanner worker
 * - Consumes md.funding.update + md.tick.update (consumer group)
 * - Maintains latest cross-venue state
 * - Computes §13.2 opportunities for BTC/ETH
 * - Publishes strategy.opportunity.event (T-class)
 */
import { randomUUID } from 'crypto';
import { loadConfig } from '@arb/config';
import { createRedis } from '@arb/redis';
import { TOPICS, type BusMessage } from '@arb/shared';
import { MarketState } from './market-state';
import { scanSymbol } from './scan';

const config = loadConfig();
const symbols = config.symbols.length ? config.symbols : ['BTC', 'ETH'];

const GROUP = process.env.SCANNER_GROUP ?? 'scanner-group';
const CONSUMER = process.env.SCANNER_CONSUMER ?? `scanner-${process.pid}`;
const SCAN_INTERVAL_MS = Number(process.env.SCANNER_INTERVAL_MS ?? 2_000);
const BLOCK_MS = 2_000;

const redis = createRedis(config.redisUrl);
const state = new MarketState();

const TOPICS_IN = [TOPICS.MD_FUNDING_UPDATE, TOPICS.MD_TICK_UPDATE];

let running = true;
let epoch = Date.now();
const seqByKey = new Map<string, number>();

async function ensureGroups() {
  for (const topic of TOPICS_IN) {
    try {
      await redis.xgroup('CREATE', topic, GROUP, '0', 'MKSTREAM');
      console.log('[scanner] created group', topic, GROUP);
    } catch (e: any) {
      if (!String(e.message).includes('BUSYGROUP')) throw e;
    }
  }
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

function applyEnvelope(env: BusMessage) {
  const p = env.payload as Record<string, unknown>;
  const venue = String(p.venue ?? '');
  const symbol = String(p.symbol ?? '').toUpperCase();
  if (!venue || !symbol) return;

  if (env.topic === TOPICS.MD_FUNDING_UPDATE) {
    state.setFunding(venue, symbol, {
      rateHourly: Number(p.rate_hourly),
      nextFundingTime: p.next_funding_time
        ? Number(p.next_funding_time)
        : undefined,
      venueTs: Number(p.venue_ts ?? Date.now()),
      localTs: Number(p.local_ts ?? Date.now()),
    });
  } else if (env.topic === TOPICS.MD_TICK_UPDATE) {
    state.setTick(venue, symbol, {
      bid: Number(p.bid),
      ask: Number(p.ask),
      bidSz: Number(p.bid_sz ?? 0),
      askSz: Number(p.ask_sz ?? 0),
      venueTs: Number(p.venue_ts ?? Date.now()),
      localTs: Number(p.local_ts ?? Date.now()),
    });
  }
}

async function consumeOnce() {
  const result = await redis.xreadgroup(
    'GROUP',
    GROUP,
    CONSUMER,
    'COUNT',
    50,
    'BLOCK',
    BLOCK_MS,
    'STREAMS',
    ...TOPICS_IN,
    ...TOPICS_IN.map(() => '>'),
  );

  if (!result) return;

  for (const [topic, messages] of result as [string, [string, string[]][]][]) {
    for (const [id, fields] of messages) {
      const env = parseEnvelope(fields);
      if (env) applyEnvelope(env);
      await redis.xack(topic, GROUP, id);
    }
  }
}

async function publishOpportunity(symbol: string, payload: unknown) {
  const key = symbol;
  const seq = (seqByKey.get(key) ?? 0) + 1;
  seqByKey.set(key, seq);

  const envelope: BusMessage = {
    msg_id: randomUUID(),
    topic: TOPICS.STRATEGY_OPPORTUNITY_EVENT,
    key,
    seq,
    schema_ver: 1,
    producer: 'scanner',
    epoch,
    ts_local: new Date().toISOString(),
    payload,
  };

  await redis.xadd(
    TOPICS.STRATEGY_OPPORTUNITY_EVENT,
    '*',
    'data',
    JSON.stringify(envelope),
  );
}

async function scanLoop() {
  while (running) {
    for (const symbol of symbols) {
      try {
        const opp = scanSymbol(state, symbol, {
          feePct: Number(process.env.SCAN_FEE_PCT ?? 0.08),
          slippagePct: Number(process.env.SCAN_SLIP_PCT ?? 0.04),
          maxPaybackHours: Number(process.env.SCAN_MAX_PAYBACK_H ?? 72),
          minTopSize: Number(process.env.SCAN_MIN_TOP_SIZE ?? 0.001),
        });

        if (opp && opp.depthOk) {
          console.log(
            `[scanner] opportunity ${symbol}`,
            `long=${opp.longVenue} short=${opp.shortVenue}`,
            `net=${(Number(opp.netHourlyRate) * 100).toFixed(4)}%/h`,
            `payback=${opp.paybackHours.toFixed(2)}h`,
          );
          await publishOpportunity(symbol, opp);
        }
      } catch (err: any) {
        console.error(`[scanner] scan ${symbol}`, err?.message ?? err);
      }
    }
    await sleep(SCAN_INTERVAL_MS);
  }
}

async function consumeLoop() {
  while (running) {
    try {
      await consumeOnce();
    } catch (err: any) {
      console.error('[scanner] consume', err?.message ?? err);
      await sleep(500);
    }
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function shutdown() {
  console.log('[scanner] shutting down');
  running = false;
  redis.quit().catch(() => {});
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

async function main() {
  console.log('[scanner] starting', {
    symbols,
    group: GROUP,
    consumer: CONSUMER,
    redis: config.redisUrl,
  });

  await ensureGroups();
  await Promise.all([consumeLoop(), scanLoop()]);
}

main().catch((e) => {
  console.error('[scanner] fatal', e);
  process.exit(1);
});
