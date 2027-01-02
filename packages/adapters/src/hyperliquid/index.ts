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

const DEFAULT_INFO_URL = 'https://api.hyperliquid.xyz/info';

interface HlUniverseItem {
  name: string;
  szDecimals: number;
  maxLeverage?: number;
}

interface HlMeta {
  universe: HlUniverseItem[];
}

interface HlAssetCtx {
  funding: string;
  openInterest: string;
  markPx: string;
  midPx?: string | null;
  oraclePx?: string;
  premium?: string;
  dayNtlVlm?: string;
  prevDayPx?: string;
}

interface HlBookLevel {
  px: string;
  sz: string;
  n?: number;
}

interface HlL2Book {
  coin: string;
  time: number;
  levels: [HlBookLevel[], HlBookLevel[]];
}

/**
 * Hyperliquid read-only adapter (official info endpoint).
 * place/cancel remain stubs until Signer is wired.
 */
export class HyperliquidAdapter implements VenueAdapter {
  readonly venueId = 'hyperliquid' as const;
  private readonly infoUrl: string;

  constructor(opts: { infoUrl?: string } = {}) {
    this.infoUrl = opts.infoUrl ?? DEFAULT_INFO_URL;
  }

  private async info<T>(body: Record<string, unknown>): Promise<T> {
    return httpJson<T>(this.infoUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  async getSpecs(symbols?: string[]): Promise<ContractSpec[]> {
    const [meta] = await this.info<[HlMeta, HlAssetCtx[]]>({
      type: 'metaAndAssetCtxs',
    });

    const filter = symbols?.length
      ? new Set(symbols.map((s) => s.toUpperCase()))
      : null;

    return meta.universe
      .filter((u) => !filter || filter.has(u.name.toUpperCase()))
      .map((u) => ({
        symbol: u.name,
        // Hyperliquid size is in base coin; step = 10^-szDecimals
        minQty: Math.pow(10, -u.szDecimals).toFixed(u.szDecimals),
        stepSize: Math.pow(10, -u.szDecimals).toFixed(u.szDecimals),
        multiplier: '1',
        fundingIntervalHours: 1, // HL funds hourly
      }));
  }

  async getBook(symbol: string, depth = 20): Promise<BookSnapshot> {
    const localTs = Date.now();
    const book = await this.info<HlL2Book>({
      type: 'l2Book',
      coin: symbol,
    });

    const bids = (book.levels?.[0] ?? []).slice(0, depth).map((l) => ({
      price: l.px,
      size: l.sz,
    }));
    const asks = (book.levels?.[1] ?? []).slice(0, depth).map((l) => ({
      price: l.px,
      size: l.sz,
    }));

    return {
      venue: this.venueId,
      symbol: book.coin ?? symbol,
      bids,
      asks,
      venueTs: book.time ?? localTs,
      localTs,
    };
  }

  async getFunding(symbol: string): Promise<FundingSnapshot> {
    const localTs = Date.now();
    const [meta, ctxs] = await this.info<[HlMeta, HlAssetCtx[]]>({
      type: 'metaAndAssetCtxs',
    });

    const idx = meta.universe.findIndex(
      (u) => u.name.toUpperCase() === symbol.toUpperCase(),
    );
    if (idx < 0 || !ctxs[idx]) {
      throw new AdapterError(`symbol not found: ${symbol}`, 'fatal');
    }

    const ctx = ctxs[idx];
    // HL funding is already an hourly rate (string decimal)
    return {
      venue: this.venueId,
      symbol: meta.universe[idx].name,
      rateHourly: ctx.funding,
      predicted: undefined,
      nextFundingTime: undefined, // continuous hourly; exact next boundary optional
      venueTs: localTs,
      localTs,
    };
  }

  async getPositions(): Promise<PositionSnapshot[]> {
    throw new AdapterError(
      'HyperliquidAdapter.getPositions requires address (not implemented in read-only phase)',
      'fatal',
    );
  }

  async place(_req: PlaceOrderRequest): Promise<PlaceOrderResult> {
    throw new AdapterError('HyperliquidAdapter.place not implemented', 'fatal');
  }

  async cancel(_clientOrderId: string): Promise<CancelResult> {
    throw new AdapterError('HyperliquidAdapter.cancel not implemented', 'fatal');
  }

  async queryByClientId(_clientOrderId: string): Promise<QueryOrderResult | null> {
    throw new AdapterError(
      'HyperliquidAdapter.queryByClientId not implemented',
      'fatal',
    );
  }
}
