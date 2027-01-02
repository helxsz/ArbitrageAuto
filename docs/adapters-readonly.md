# Adapters · Read-only Implementation

## Hyperliquid (`HyperliquidAdapter`)

| Method | Endpoint | Notes |
|--------|----------|-------|
| `getSpecs` | `POST /info` `{type: metaAndAssetCtxs}` | `szDecimals` → minQty/stepSize; funding interval = 1h |
| `getFunding` | same | `assetCtxs[i].funding` is **hourly** rate |
| `getBook` | `POST /info` `{type: l2Book, coin}` | levels[0]=bids, levels[1]=asks |

Base URL: `https://api.hyperliquid.xyz/info`

## Binance USDT-M (`BinanceAdapter`)

| Method | Endpoint | Notes |
|--------|----------|-------|
| `getSpecs` | `GET /fapi/v1/exchangeInfo` | filter PERPETUAL + TRADING + USDT |
| `getFunding` | `GET /fapi/v1/premiumIndex` | `lastFundingRate` is **8h** → divided by 8 for hourly |
| `getBook` | `GET /fapi/v1/depth` | limit ∈ {5,10,20,50,...} |

Symbol mapping: internal `BTC` ↔ Binance `BTCUSDT` (`toBinanceSymbol` / `fromBinanceSymbol`).

## Error kinds

- `retryable` — 5xx / 429 / network
- `unknown` — timeout (AbortError)
- `fatal` — 4xx / symbol not found / not implemented

## Smoke test

```bash
pnpm --filter @arb/adapters smoke
```

No API keys required for these three methods.
