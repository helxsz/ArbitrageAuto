import type { VenueAdapter } from '@arb/adapters';
import type { VenueId } from '@arb/domain';
import type { OrderTracker } from '@arb/order-tracker';
import type { SignerService } from '@arb/signer';
import { VenueRateLimiter } from './rate-limiter';
import type {
  GatewayCancelOutcome,
  GatewayCancelRequest,
  GatewayPlaceOutcome,
  GatewayPlaceRequest,
} from './types';

export interface ExecutionGatewayOptions {
  adapters: Partial<Record<VenueId, VenueAdapter>>;
  signer: SignerService;
  tracker?: OrderTracker;
  /** When true, place/cancel always short-circuit */
  forceShadow?: boolean;
}

/**
 * Execution Gateway
 * - Shadow: never calls adapter.place / signer for opens
 * - Live: rate-limit → sign → adapter.place; unknown on timeout path
 * - Does not decide strategy; OMS drives it in-process (not via bus)
 */
export class ExecutionGateway {
  private readonly limiter = new VenueRateLimiter();
  private readonly adapters: Partial<Record<VenueId, VenueAdapter>>;
  private readonly signer: SignerService;
  private readonly tracker?: OrderTracker;
  private readonly forceShadow: boolean;

  constructor(opts: ExecutionGatewayOptions) {
    this.adapters = opts.adapters;
    this.signer = opts.signer;
    this.tracker = opts.tracker;
    this.forceShadow = opts.forceShadow ?? false;
  }

  async place(req: GatewayPlaceRequest): Promise<GatewayPlaceOutcome> {
    if (this.forceShadow || req.mode === 'shadow') {
      return { ok: false, status: 'shadow_skipped', reason: 'SHADOW_MODE' };
    }

    if (!req.reduceOnly) {
      if (!req.verdict) {
        return { ok: false, status: 'rejected', reason: 'MISSING_VERDICT' };
      }
      if (req.verdict.validUntil < Date.now()) {
        return { ok: false, status: 'rejected', reason: 'VERDICT_EXPIRED' };
      }
    }

    if (this.tracker && !req.reduceOnly) {
      if (!this.tracker.canSubmitOpen(req.clientOrderId)) {
        // allow first submit if registered local
        const tracked = this.tracker.get(req.clientOrderId);
        if (!tracked || tracked.phase !== 'local') {
          return {
            ok: false,
            status: 'rejected',
            reason: 'TRACKER_BLOCK_OPEN',
          };
        }
      }
    }

    if (!this.limiter.tryTake(req.venue)) {
      return { ok: false, status: 'rejected', reason: 'RATE_LIMITED' };
    }

    const adapter = this.adapters[req.venue];
    if (!adapter) {
      return { ok: false, status: 'rejected', reason: 'NO_ADAPTER' };
    }

    const sign = await this.signer.sign({
      venue: req.venue,
      action: 'place',
      payload: {
        symbol: req.symbol,
        side: req.side,
        orderType: req.orderType,
        qty: req.qty,
        price: req.price,
        reduceOnly: req.reduceOnly,
        clientOrderId: req.clientOrderId,
      },
      intentId: req.intentId,
      clientOrderId: req.clientOrderId,
      verdict: req.verdict,
      reduceOnly: req.reduceOnly,
    });

    if (!sign.ok) {
      return {
        ok: false,
        status: 'rejected',
        reason: sign.reason ?? 'SIGN_DENIED',
      };
    }

    try {
      const result = await adapter.place({
        clientOrderId: req.clientOrderId,
        symbol: req.symbol,
        side: req.side,
        orderType: req.orderType,
        qty: req.qty,
        price: req.price,
        reduceOnly: req.reduceOnly,
        signedPayload: sign.signedPayload,
      });

      if (result.status === 'submitted') {
        this.tracker?.markSubmitted(req.clientOrderId, result.rawExchangeId);
        return {
          ok: true,
          status: 'submitted',
          rawExchangeId: result.rawExchangeId,
        };
      }
      if (result.status === 'unknown') {
        this.tracker?.markUnknown(req.clientOrderId, result.message ?? 'adapter_unknown');
        return { ok: false, status: 'unknown', reason: result.message ?? 'UNKNOWN' };
      }
      return {
        ok: false,
        status: 'rejected',
        reason: result.message ?? 'REJECTED',
      };
    } catch (err: any) {
      this.tracker?.markUnknown(
        req.clientOrderId,
        err?.message ?? 'place_exception',
      );
      return {
        ok: false,
        status: 'unknown',
        reason: err?.message ?? 'PLACE_EXCEPTION',
      };
    }
  }

  async cancel(req: GatewayCancelRequest): Promise<GatewayCancelOutcome> {
    if (this.forceShadow || req.mode === 'shadow') {
      return { ok: false, status: 'shadow_skipped', reason: 'SHADOW_MODE' };
    }

    const adapter = this.adapters[req.venue];
    if (!adapter) {
      return { ok: false, status: 'rejected', reason: 'NO_ADAPTER' };
    }

    if (!this.limiter.tryTake(req.venue)) {
      return { ok: false, status: 'rejected', reason: 'RATE_LIMITED' };
    }

    try {
      const result = await adapter.cancel(req.clientOrderId);
      if (result.status === 'cancelled') {
        this.tracker?.markTerminal(req.clientOrderId, 'CANCELLED');
        return { ok: true, status: 'cancelled' };
      }
      if (result.status === 'unknown') {
        this.tracker?.markUnknown(req.clientOrderId, 'cancel_unknown');
        return { ok: true, status: 'unknown' };
      }
      return { ok: false, status: 'rejected', reason: 'NOT_FOUND' };
    } catch (err: any) {
      this.tracker?.markUnknown(
        req.clientOrderId,
        err?.message ?? 'cancel_exception',
      );
      return {
        ok: false,
        status: 'unknown',
        reason: err?.message ?? 'CANCEL_EXCEPTION',
      };
    }
  }
}
