/**
 * Manual smoke test (no credentials required):
 *   pnpm --filter @arb/adapters smoke
 */
import { HyperliquidAdapter } from './hyperliquid';
import { BinanceAdapter } from './binance';

async function main() {
  const hl = new HyperliquidAdapter();
  const bn = new BinanceAdapter();

  console.log('--- Hyperliquid BTC ---');
  const hlSpecs = await hl.getSpecs(['BTC', 'ETH']);
  console.log('specs', hlSpecs);

  const hlFund = await hl.getFunding('BTC');
  console.log('funding', hlFund);

  const hlBook = await hl.getBook('BTC', 5);
  console.log('book top', {
    bid: hlBook.bids[0],
    ask: hlBook.asks[0],
    venueTs: hlBook.venueTs,
  });

  console.log('--- Binance BTC ---');
  const bnSpecs = await bn.getSpecs(['BTC', 'ETH']);
  console.log('specs', bnSpecs);

  const bnFund = await bn.getFunding('BTC');
  console.log('funding', bnFund);

  const bnBook = await bn.getBook('BTC', 5);
  console.log('book top', {
    bid: bnBook.bids[0],
    ask: bnBook.asks[0],
    venueTs: bnBook.venueTs,
  });

  console.log('OK');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
