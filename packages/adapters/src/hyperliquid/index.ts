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

/**
 * Hyperliquid adapter (official SDK based).
 * First phase: read-only methods fully implemented later.
 * place/cancel must receive pre-signed payload from Signer.
 */
export class HyperliquidAdapter implements VenueAdapter {
  readonly venueId = 'hyperliquid' as const;

  constructor(private readonly opts: { baseUrl?: string } = {}) {}

  async getSpecs(_symbols?: string[]): Promise<ContractSpec[]> {
    // TODO: call metaAndAssetCtxs / meta
    throw new AdapterError('HyperliquidAdapter.getSpecs not implemented', 'fatal');
  }

  async getBook(_symbol: string, _depth?: number): Promise<BookSnapshot> {
    throw new AdapterError('HyperliquidAdapter.getBook not implemented', 'fatal');
  }

  async getFunding(_symbol: string): Promise<FundingSnapshot> {
    throw new AdapterError('HyperliquidAdapter.getFunding not implemented', 'fatal');
  }

  async getPositions(): Promise<PositionSnapshot[]> {
    throw new AdapterError('HyperliquidAdapter.getPositions not implemented', 'fatal');
  }

  async place(_req: PlaceOrderRequest): Promise<PlaceOrderResult> {
    throw new AdapterError('HyperliquidAdapter.place not implemented', 'fatal');
  }

  async cancel(_clientOrderId: string): Promise<CancelResult> {
    throw new AdapterError('HyperliquidAdapter.cancel not implemented', 'fatal');
  }

  async queryByClientId(_clientOrderId: string): Promise<QueryOrderResult | null> {
    throw new AdapterError('HyperliquidAdapter.queryByClientId not implemented', 'fatal');
  }
}
