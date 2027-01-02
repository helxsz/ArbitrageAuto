/**
 * Collector worker
 * - Polls Hyperliquid + Binance for funding & book (BTC/ETH)
 * - Publishes md.funding.update / md.book.update / md.tick.update / ops.health.update
 * - T-class only; safe to restart anytime
 */
import { HyperliquidAdapter, BinanceAdapter } from '@arb/adapters';
import type { VenueAdapter, BookSnapshot, FundingSnapshot } from '@arb/adapters';
import { loadConfig } from '@arb/config';
import { createRedis } from '@arb/redis';
import { TOPICS } from '@arb/shared';
import { TelemetryPublisher } from './publisher';

const config = loadConfig();
const symbols = config.symbols.length ? config.symbols : ['BTC', 'ETH'];

const FUNDING_INTERVAL_MS = Number(process.env.COLLECTOR_FUNDING_MS ?? 5_000);
const BOOK_INTERVAL_MS = Number(process.env.COLLECTOR_BOOK_MS ?? 1_000);
const HEALTH_INTERVAL_MS = 2_000;
const BOOK_DEPTH = 10;

const redis = createRedis(config.redisUrl);
const pub = new TelemetryPublisher(redis, 'collector');

const adapters: VenueAdapter[] = [
  new HyperliquidAdapter({ infoUrl: config.hyperliquid?.baseUrl ? undefined : undefined }),
  new BinanceAdapter({ baseUrl: config.binance?.baseUrl }),
];

// Fix HL base: HyperliquidAdapter uses info endpoint path; config has api root
// Override if needed via env
if (process.env.HL_INFO_URL) {
  adapters[0] = new HyperliquidAdapter({ infoUrl: process.env.HL_INFO_URL });
}

let running = true;
const lastOk = new Map<string, number>(); // venue:symbol:kind -> ts

function keyOf(venue: string, symbol: string) {
  return `${venue}:${symbol}`;
}

async function pollFunding(adapter: VenueAdapter, symbol: string) {
  const k = keyOf(adapter.venueId, symbol);
  try {
    const f: FundingSnapshot = await adapter.getFunding(symbol);
    await pub.publish(TOPICS.MD_FUNDING_UPDATE, k, {
      venue: f.venue,
      symbol: f.symbol,
      rate_hourly: f.rateHourly,
      predicted: f.predicted ?? null,
      next_funding_time: f.nextFundingTime ?? null,
      venue_ts: f.venueTs,
      local_ts: f.localTs,
    });
    lastOk.set(`${k}:funding`, Date.now());
  } catch (err: any) {
    console.error(`[collector] funding ${k}`, err?.message ?? err);
  }
}

async function pollBook(adapter: VenueAdapter, symbol: string) {
  const k = keyOf(adapter.venueId, symbol);
  try {
    const book: BookSnapshot = await adapter.getBook(symbol, BOOK_DEPTH);
    const bestBid = book.bids[0];
    const bestAsk = book.asks[0];

    await pub.publish(TOPICS.MD_BOOK_UPDATE, k, {
      venue: book.venue,
      symbol: book.symbol,
      bids: book.bids,
      asks: book.asks,
      venue_ts: book.venueTs,
      local_ts: book.localTs,
    });

    if (bestBid && bestAsk) {
      await pub.publish(TOPICS.MD_TICK_UPDATE, k, {
        venue: book.venue,
        symbol: book.symbol,
        bid: bestBid.price,
        ask: bestAsk.price,
        bid_sz: bestBid.size,
        ask_sz: bestAsk.size,
        venue_ts: book.venueTs,
        local_ts: book.localTs,
        lag_ms: book.localTs - book.venueTs,
      });
    }

    lastOk.set(`${k}:book`, Date.now());
  } catch (err: any) {
    console.error(`[collector] book ${k}`, err?.message ?? err);
  }
}

async function fundingLoop() {
  while (running) {
    const tasks: Promise<void>[] = [];
    for (const adapter of adapters) {
      for (const symbol of symbols) {
        tasks.push(pollFunding(adapter, symbol));
      }
    }
    await Promise.allSettled(tasks);
    await sleep(FUNDING_INTERVAL_MS);
  }
}

async function bookLoop() {
  while (running) {
    const tasks: Promise<void>[] = [];
    for (const adapter of adapters) {
      for (const symbol of symbols) {
        tasks.push(pollBook(adapter, symbol));
      }
    }
    await Promise.allSettled(tasks);
    await sleep(BOOK_INTERVAL_MS);
  }
}

async function healthLoop() {
  while (running) {
    try {
      const stale: string[] = [];
      const now = Date.now();
      for (const adapter of adapters) {
        for (const symbol of symbols) {
          const k = keyOf(adapter.venueId, symbol);
          for (const kind of ['funding', 'book']) {
            const t = lastOk.get(`${k}:${kind}`);
            if (!t || now - t > 15_000) stale.push(`${k}:${kind}`);
          }
        }
      }

      await pub.publish(TOPICS.OPS_HEALTH_UPDATE, 'collector', {
        service: 'collector',
        ok: stale.length === 0,
        stale,
        symbols,
        venues: adapters.map((a) => a.venueId),
        ts: now,
      });
    } catch (err: any) {
      console.error('[collector] health', err?.message ?? err);
    }
    await sleep(HEALTH_INTERVAL_MS);
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function shutdown() {
  console.log('[collector] shutting down');
  running = false;
  redis.quit().catch(() => {});
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

console.log('[collector] starting', {
  symbols,
  mode: config.mode,
  fundingMs: FUNDING_INTERVAL_MS,
  bookMs: BOOK_INTERVAL_MS,
  redis: config.redisUrl,
});

Promise.all([fundingLoop(), bookLoop(), healthLoop()]).catch((e) => {
  console.error('[collector] fatal', e);
  process.exit(1);
});
