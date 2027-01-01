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
 * Binance USDT-M Futures adapter (official REST/WS).
 * place/cancel must use signed requests prepared by Signer.
 */
export class BinanceAdapter implements VenueAdapter {
  readonly venueId = 'binance' as const;

  constructor(
    private readonly opts: {
      apiKey?: string; // public endpoints only in first phase
      baseUrl?: string;
    } = {},
  ) {}

  async getSpecs(_symbols?: string[]): Promise<ContractSpec[]> {
    throw new AdapterError('BinanceAdapter.getSpecs not implemented', 'fatal');
  }

  async getBook(_symbol: string, _depth?: number): Promise<BookSnapshot> {
    throw new AdapterError('BinanceAdapter.getBook not implemented', 'fatal');
  }

  async getFunding(_symbol: string): Promise<FundingSnapshot> {
    throw new AdapterError('BinanceAdapter.getFunding not implemented', 'fatal');
  }

  async getPositions(): Promise<PositionSnapshot[]> {
    throw new AdapterError('BinanceAdapter.getPositions not implemented', 'fatal');
  }

  async place(_req: PlaceOrderRequest): Promise<PlaceOrderResult> {
    throw new AdapterError('BinanceAdapter.place not implemented', 'fatal');
  }

  async cancel(_clientOrderId: string): Promise<CancelResult> {
    throw new AdapterError('BinanceAdapter.cancel not implemented', 'fatal');
  }

  async queryByClientId(_clientOrderId: string): Promise<QueryOrderResult | null> {
    throw new AdapterError('BinanceAdapter.queryByClientId not implemented', 'fatal');
  }
}
