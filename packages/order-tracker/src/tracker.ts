import {
  ORDER_TRANSITIONS,
  canTransition,
  type OrderStatus,
  type VenueId,
} from '@arb/domain';
import { deriveClientOrderId } from './client-order-id';
import type { QueryPort, TrackedOrder, TrackedOrderPhase } from './types';

const TERMINAL: OrderStatus[] = ['FILLED', 'CANCELLED', 'REJECTED'];

export interface OrderTrackerOptions {
  /** Max query retries before leaving as UNKNOWN permanently for auto-path */
  maxQueryAttempts?: number;
  /** ms between UNKNOWN re-queries */
  unknownRequeryMs?: number;
}

/**
 * Tracks in-flight / cached / lost orders.
 *
 * Rules:
 * - "Not found" after submit → UNKNOWN (never auto re-place)
 * - UNKNOWN only allows query + reduce-only paths upstream
 * - client_order_id = intent + leg + attempt
 */
export class OrderTracker {
  private orders = new Map<string, TrackedOrder>();
  private readonly maxQueryAttempts: number;
  private readonly unknownRequeryMs: number;

  constructor(
    private readonly queryPort: QueryPort,
    opts: OrderTrackerOptions = {},
  ) {
    this.maxQueryAttempts = opts.maxQueryAttempts ?? 5;
    this.unknownRequeryMs = opts.unknownRequeryMs ?? 10_000;
  }

  /** Register a local order before submit */
  registerLocal(input: {
    intentId: string;
    groupId: string;
    venue: VenueId;
    legIndex: number;
    attempt: number;
  }): TrackedOrder {
    const clientOrderId = deriveClientOrderId(
      input.intentId,
      input.legIndex,
      input.attempt,
    );
    if (this.orders.has(clientOrderId)) {
      return this.orders.get(clientOrderId)!;
    }
    const tracked: TrackedOrder = {
      clientOrderId,
      intentId: input.intentId,
      groupId: input.groupId,
      venue: input.venue,
      legIndex: input.legIndex,
      attempt: input.attempt,
      status: 'NEW',
      phase: 'local',
      queryAttempts: 0,
    };
    this.orders.set(clientOrderId, tracked);
    return { ...tracked };
  }

  markSubmitted(clientOrderId: string, rawExchangeId?: string): TrackedOrder {
    const o = this.require(clientOrderId);
    this.setStatus(o, 'SUBMITTED');
    o.phase = 'in_flight';
    o.submittedAt = Date.now();
    o.rawExchangeId = rawExchangeId ?? o.rawExchangeId;
    return { ...o };
  }

  markTerminal(
    clientOrderId: string,
    status: 'FILLED' | 'CANCELLED' | 'REJECTED',
  ): TrackedOrder {
    const o = this.require(clientOrderId);
    this.setStatus(o, status);
    o.phase = 'terminal';
    return { ...o };
  }

  /**
   * Timeout or lost response path.
   * Transitions to UNKNOWN and schedules inquiry — does NOT invent a new order.
   */
  markUnknown(clientOrderId: string, note?: string): TrackedOrder {
    const o = this.require(clientOrderId);
    if (!TERMINAL.includes(o.status)) {
      this.setStatus(o, 'UNKNOWN');
    }
    o.phase = 'unknown';
    o.note = note ?? o.note;
    return { ...o };
  }

  /**
   * Query venue for truth. Never auto-replaces.
   * Returns updated tracked order.
   */
  async reconcile(clientOrderId: string): Promise<TrackedOrder> {
    const o = this.require(clientOrderId);
    if (o.phase === 'terminal') return { ...o };

    o.lastQueryAt = Date.now();
    o.queryAttempts += 1;

    let result: Awaited<ReturnType<QueryPort['queryByClientId']>>;
    try {
      result = await this.queryPort.queryByClientId(o.venue, clientOrderId);
    } catch {
      // Network error → stay UNKNOWN / in_flight, do not re-place
      if (o.status !== 'NEW') {
        this.setStatus(o, 'UNKNOWN');
        o.phase = 'unknown';
        o.note = 'query_error';
      }
      return { ...o };
    }

    if (result === null) {
      // Not found after submit → UNKNOWN; before submit could be REJECTED locally
      if (o.phase === 'local' || o.status === 'NEW') {
        this.setStatus(o, 'REJECTED');
        o.phase = 'terminal';
        o.note = 'not_found_before_ack';
      } else {
        this.setStatus(o, 'UNKNOWN');
        o.phase = 'unknown';
        o.note = 'not_found_on_venue';
      }
      return { ...o };
    }

    const mapped = mapVenueStatus(result.status);
    this.setStatus(o, mapped);
    o.phase = TERMINAL.includes(mapped) ? 'terminal' : 'in_flight';
    if (mapped === 'UNKNOWN') o.phase = 'unknown';
    return { ...o };
  }

  /**
   * Whether automatic open/re-place is allowed for this order.
   * ALWAYS false for UNKNOWN.
   */
  allowsAutoReplace(clientOrderId: string): boolean {
    const o = this.orders.get(clientOrderId);
    if (!o) return false;
    if (o.phase === 'unknown' || o.status === 'UNKNOWN') return false;
    if (TERMINAL.includes(o.status)) return false;
    return false; // policy: never auto-replace; only explicit new attempt id
  }

  /** Next attempt must use a new client_order_id (new attempt number) */
  nextAttemptId(
    intentId: string,
    legIndex: number,
    previousAttempt: number,
  ): string {
    return deriveClientOrderId(intentId, legIndex, previousAttempt + 1);
  }

  get(clientOrderId: string): TrackedOrder | undefined {
    const o = this.orders.get(clientOrderId);
    return o ? { ...o } : undefined;
  }

  list(filter?: { groupId?: string; phase?: TrackedOrderPhase }): TrackedOrder[] {
    let all = [...this.orders.values()];
    if (filter?.groupId) all = all.filter((o) => o.groupId === filter.groupId);
    if (filter?.phase) all = all.filter((o) => o.phase === filter.phase);
    return all.map((o) => ({ ...o }));
  }

  /** Orders stuck in UNKNOWN that are due for requery */
  listUnknownDue(now = Date.now()): TrackedOrder[] {
    return this.list({ phase: 'unknown' }).filter((o) => {
      if (o.queryAttempts >= this.maxQueryAttempts) return false;
      if (!o.lastQueryAt) return true;
      return now - o.lastQueryAt >= this.unknownRequeryMs;
    });
  }

  hydrate(orders: TrackedOrder[]) {
    for (const o of orders) {
      this.orders.set(o.clientOrderId, { ...o });
    }
  }

  private require(clientOrderId: string): TrackedOrder {
    const o = this.orders.get(clientOrderId);
    if (!o) throw new Error(`OrderTracker: unknown clientOrderId ${clientOrderId}`);
    return o;
  }

  private setStatus(o: TrackedOrder, to: OrderStatus) {
    if (o.status === to) return;
    if (!canTransition(ORDER_TRANSITIONS, o.status, to)) {
      // Allow forced UNKNOWN from any non-terminal for safety
      if (to === 'UNKNOWN' && !TERMINAL.includes(o.status)) {
        o.status = 'UNKNOWN';
        return;
      }
      throw new Error(`Illegal order transition ${o.status} → ${to}`);
    }
    o.status = to;
  }
}

function mapVenueStatus(status: string): OrderStatus {
  const s = status.toUpperCase();
  if (['FILLED', 'FILL'].includes(s)) return 'FILLED';
  if (['CANCELED', 'CANCELLED'].includes(s)) return 'CANCELLED';
  if (['REJECTED', 'EXPIRED'].includes(s)) return 'REJECTED';
  if (['PARTIAL', 'PARTIALLY_FILLED'].includes(s)) return 'PARTIAL';
  if (['NEW', 'OPEN', 'LIVE', 'SUBMITTED', 'PENDING'].includes(s)) return 'SUBMITTED';
  return 'UNKNOWN';
}
