import type {
  VenueAdapter,
  ContractSpec,
  BookSnapshot,
  FundingSnapshot,
  PositionSnapshot,
  PlaceOrderRequest,
  PlaceOrderResult,
  CancelResult,
  QueryOrderResult,
} from '../base';
import { AdapterError } from '../base';
import { httpJson } from '../http';

const DEFAULT_BASE = 'https://fapi.binance.com';

interface BnFilter {
  filterType: string;
  tickSize?: string;
  stepSize?: string;
  minQty?: string;
  maxQty?: string;
}

interface BnSymbol {
  symbol: string;
  pair?: string;
  contractType: string;
  status: string;
  baseAsset: string;
  quoteAsset: string;
  marginAsset?: string;
  pricePrecision: number;
  quantityPrecision: number;
  filters: BnFilter[];
}

interface BnExchangeInfo {
  symbols: BnSymbol[];
}

interface BnPremiumIndex {
  symbol: string;
  markPrice: string;
  indexPrice: string;
  lastFundingRate: string;
  nextFundingTime: number;
  interestRate?: string;
  time: number;
}

interface BnDepth {
  lastUpdateId: number;
  E?: number;
  T?: number;
  bids: [string, string][];
  asks: [string, string][];
}

/** Map internal symbol (BTC) → Binance USDT-M symbol (BTCUSDT) */
export function toBinanceSymbol(symbol: string): string {
  const s = symbol.toUpperCase();
  if (s.endsWith('USDT') || s.endsWith('USD')) return s;
  return `${s}USDT`;
}

/** Map Binance symbol → internal base (BTCUSDT → BTC) */
export function fromBinanceSymbol(symbol: string): string {
  return symbol.replace(/USDT$|USD$/, '');
}

/**
 * Binance USDT-M Futures read-only adapter (public REST, no API key).
 */
export class BinanceAdapter implements VenueAdapter {
  readonly venueId = 'binance' as const;
  private readonly baseUrl: string;

  constructor(opts: { baseUrl?: string } = {}) {
    this.baseUrl = (opts.baseUrl ?? DEFAULT_BASE).replace(/\/$/, '');
  }

  private url(path: string, params?: Record<string, string | number>) {
    const u = new URL(path, this.baseUrl);
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        u.searchParams.set(k, String(v));
      }
    }
    return u.toString();
  }

  async getSpecs(symbols?: string[]): Promise<ContractSpec[]> {
    const info = await httpJson<BnExchangeInfo>(
      this.url('/fapi/v1/exchangeInfo'),
    );

    const want = symbols?.length
      ? new Set(symbols.map((s) => toBinanceSymbol(s)))
      : null;

    return info.symbols
      .filter(
        (s) =>
          s.contractType === 'PERPETUAL' &&
          s.status === 'TRADING' &&
          s.quoteAsset === 'USDT' &&
          (!want || want.has(s.symbol)),
      )
      .map((s) => {
        const lot = s.filters.find((f) => f.filterType === 'LOT_SIZE');
        return {
          symbol: fromBinanceSymbol(s.symbol),
          minQty: lot?.minQty ?? Math.pow(10, -s.quantityPrecision).toFixed(s.quantityPrecision),
          stepSize: lot?.stepSize ?? Math.pow(10, -s.quantityPrecision).toFixed(s.quantityPrecision),
          multiplier: '1',
          fundingIntervalHours: 8, // standard USDT-M interval
        };
      });
  }

  async getBook(symbol: string, depth = 20): Promise<BookSnapshot> {
    const localTs = Date.now();
    const bnSym = toBinanceSymbol(symbol);
    // Binance limit must be one of 5,10,20,50,100,...
    const limit = [5, 10, 20, 50, 100, 500, 1000].find((n) => n >= depth) ?? 20;

    const depthData = await httpJson<BnDepth>(
      this.url('/fapi/v1/depth', { symbol: bnSym, limit }),
    );

    return {
      venue: this.venueId,
      symbol: fromBinanceSymbol(bnSym),
      bids: (depthData.bids ?? []).slice(0, depth).map(([price, size]) => ({
        price,
        size,
      })),
      asks: (depthData.asks ?? []).slice(0, depth).map(([price, size]) => ({
        price,
        size,
      })),
      venueTs: depthData.T ?? depthData.E ?? localTs,
      localTs,
    };
  }

  async getFunding(symbol: string): Promise<FundingSnapshot> {
    const localTs = Date.now();
    const bnSym = toBinanceSymbol(symbol);

    const data = await httpJson<BnPremiumIndex>(
      this.url('/fapi/v1/premiumIndex', { symbol: bnSym }),
    );

    // Binance lastFundingRate is for the 8h period → convert to hourly
    const rate8h = Number(data.lastFundingRate);
    const rateHourly = (rate8h / 8).toString();

    return {
      venue: this.venueId,
      symbol: fromBinanceSymbol(data.symbol),
      rateHourly,
      predicted: undefined,
      nextFundingTime: data.nextFundingTime,
      venueTs: data.time ?? localTs,
      localTs,
    };
  }

  async getPositions(): Promise<PositionSnapshot[]> {
    throw new AdapterError(
      'BinanceAdapter.getPositions requires authenticated API (not in read-only phase)',
      'fatal',
    );
  }

  async place(_req: PlaceOrderRequest): Promise<PlaceOrderResult> {
    throw new AdapterError('BinanceAdapter.place not implemented', 'fatal');
  }

  async cancel(_clientOrderId: string): Promise<CancelResult> {
    throw new AdapterError('BinanceAdapter.cancel not implemented', 'fatal');
  }

  async queryByClientId(_clientOrderId: string): Promise<QueryOrderResult | null> {
    throw new AdapterError(
      'BinanceAdapter.queryByClientId not implemented',
      'fatal',
    );
  }
}
