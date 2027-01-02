import type { VenueAdapter } from '@arb/adapters';
import type { VenueId } from '@arb/domain';
import type { OrderTracker } from '@arb/order-tracker';
import type { SignerService } from '@arb/signer';
import {
  DistributedRateLimiter,
} from './distributed-rate-limiter';
import { VenueGate } from './venue-gate';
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
  rateLimiter: DistributedRateLimiter;
  venueGate?: VenueGate;
  forceShadow?: boolean;
}

/**
 * Execution Gateway with distributed rate limits + venue gate.
 */
export class ExecutionGateway {
  private readonly adapters: Partial<Record<VenueId, VenueAdapter>>;
  private readonly signer: SignerService;
  private readonly tracker?: OrderTracker;
  private readonly limiter: DistributedRateLimiter;
  private readonly gate: VenueGate;
  private readonly forceShadow: boolean;

  constructor(opts: ExecutionGatewayOptions) {
    this.adapters = opts.adapters;
    this.signer = opts.signer;
    this.tracker = opts.tracker;
    this.limiter = opts.rateLimiter;
    this.gate = opts.venueGate ?? new VenueGate(opts.rateLimiter);
    this.forceShadow = opts.forceShadow ?? false;
  }

  get venueGate(): VenueGate {
    return this.gate;
  }

  async place(req: GatewayPlaceRequest): Promise<GatewayPlaceOutcome> {
    if (this.forceShadow || req.mode === 'shadow') {
      return { ok: false, status: 'shadow_skipped', reason: 'SHADOW_MODE' };
    }

    if (!req.reduceOnly && !this.gate.allowsOpen(req.venue)) {
      return {
        ok: false,
        status: 'rejected',
        reason: `VENUE_${this.gate.getStatus(req.venue)}`,
      };
    }
    if (req.reduceOnly && !this.gate.allowsReduce(req.venue)) {
      return {
        ok: false,
        status: 'rejected',
        reason: `VENUE_${this.gate.getStatus(req.venue)}`,
      };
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
      const tracked = this.tracker.get(req.clientOrderId);
      if (!tracked || tracked.phase !== 'local') {
        if (!this.tracker.canSubmitOpen(req.clientOrderId)) {
          return { ok: false, status: 'rejected', reason: 'TRACKER_BLOCK_OPEN' };
        }
      }
    }

    const action = DistributedRateLimiter.actionFor({
      op: 'place',
      reduceOnly: req.reduceOnly,
    });
    const rl = await this.limiter.tryTake({
      venue: req.venue,
      action,
    });
    if (!rl.allowed) {
      return {
        ok: false,
        status: 'rejected',
        reason: rl.reason ?? 'RATE_LIMITED',
      };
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

      this.limiter.onExchangeOk(req.venue, action);

      if (result.status === 'submitted') {
        this.tracker?.markSubmitted(req.clientOrderId, result.rawExchangeId);
        return {
          ok: true,
          status: 'submitted',
          rawExchangeId: result.rawExchangeId,
        };
      }
      if (result.status === 'unknown') {
        this.tracker?.markUnknown(
          req.clientOrderId,
          result.message ?? 'adapter_unknown',
        );
        return {
          ok: false,
          status: 'unknown',
          reason: result.message ?? 'UNKNOWN',
        };
      }
      return {
        ok: false,
        status: 'rejected',
        reason: result.message ?? 'REJECTED',
      };
    } catch (err: any) {
      const msg = String(err?.message ?? err);
      if (/\b429\b|\b418\b|rate.?limit/i.test(msg)) {
        this.gate.on429(req.venue, action, {
          degradeVenue: true,
          retryAfterMs: 60_000,
        });
      }
      this.tracker?.markUnknown(req.clientOrderId, msg);
      return { ok: false, status: 'unknown', reason: msg };
    }
  }

  async cancel(req: GatewayCancelRequest): Promise<GatewayCancelOutcome> {
    if (this.forceShadow || req.mode === 'shadow') {
      return { ok: false, status: 'shadow_skipped', reason: 'SHADOW_MODE' };
    }

    if (!this.gate.allowsReduce(req.venue)) {
      return {
        ok: false,
        status: 'rejected',
        reason: `VENUE_${this.gate.getStatus(req.venue)}`,
      };
    }

    const rl = await this.limiter.tryTake({
      venue: req.venue,
      action: 'cancel',
    });
    if (!rl.allowed) {
      return {
        ok: false,
        status: 'rejected',
        reason: rl.reason ?? 'RATE_LIMITED',
      };
    }

    const adapter = this.adapters[req.venue];
    if (!adapter) {
      return { ok: false, status: 'rejected', reason: 'NO_ADAPTER' };
    }

    try {
      const result = await adapter.cancel(req.clientOrderId);
      this.limiter.onExchangeOk(req.venue, 'cancel');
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
      const msg = String(err?.message ?? err);
      if (/\b429\b|\b418\b|rate.?limit/i.test(msg)) {
        this.gate.on429(req.venue, 'cancel', { retryAfterMs: 30_000 });
      }
      this.tracker?.markUnknown(req.clientOrderId, msg);
      return { ok: false, status: 'unknown', reason: msg };
    }
  }
}
