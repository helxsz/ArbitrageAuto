/**
 * Collector worker skeleton.
 * Polls / subscribes funding + book, emits md.* events.
 * Can be restarted anytime.
 */
import { loadConfig } from '@arb/config';

const config = loadConfig();
console.log('[collector] starting', { symbols: config.symbols, mode: config.mode });

// TODO: wire HyperliquidAdapter + BinanceAdapter getFunding/getBook loops
// TODO: publish via outbox or direct T-class stream write

setInterval(() => {
  // heartbeat placeholder
}, 2000);
