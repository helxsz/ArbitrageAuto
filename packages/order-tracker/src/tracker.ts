import {
  ORDER_TRANSITIONS,
  canTransition,
  type OrderStatus,
  type VenueId,
} from '@arb/domain';
import { deriveClientOrderId } from './client-order-id';
import { isTerminal, mapVenueStatus, TERMINAL_STATUSES } from './map-status';
import type {
  QueryPort,
  TrackedOrder,
  TrackedOrderPhase,
  TrackerChangeReason,
  TrackerListener,
} from './types';

export interface OrderTrackerOptions {
  maxQueryAttempts?: number;
  unknownRequeryMs?: number;
  onChange?: TrackerListener;
}

/**
 * Full Order Tracker
 *
 * Lifecycle: local → in_flight → terminal | unknown
 * UNKNOWN after lost submit: query only, never auto re-place same clientOrderId.
 */
export class OrderTracker {
  private orders = new Map<string, TrackedOrder>();
  private readonly maxQueryAttempts: number;
  private readonly unknownRequeryMs: number;
  private readonly listeners: TrackerListener[] = [];

  constructor(
    private readonly queryPort: QueryPort,
    opts: OrderTrackerOptions = {},
  ) {
    this.maxQueryAttempts = opts.maxQueryAttempts ?? 5;
    this.unknownRequeryMs = opts.unknownRequeryMs ?? 10_000;
    if (opts.onChange) this.listeners.push(opts.onChange);
  }

  onChange(listener: TrackerListener): () => void {
    this.listeners.push(listener);
    return () => {
      const i = this.listeners.indexOf(listener);
      if (i >= 0) this.listeners.splice(i, 1);
    };
  }

  // ── registration ───────────────────────────────────────

  registerLocal(input: {
    intentId: string;
    groupId: string;
    venue: VenueId;
    legIndex: number;
    attempt: number;
    qty?: string;
  }): TrackedOrder {
    const clientOrderId = deriveClientOrderId(
      input.intentId,
      input.legIndex,
      input.attempt,
    );
    if (this.orders.has(clientOrderId)) {
      return this.snapshot(this.orders.get(clientOrderId)!);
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
      qty: input.qty,
      filledQty: '0',
      queryAttempts: 0,
      updatedAt: Date.now(),
    };
    this.orders.set(clientOrderId, tracked);
    this.emit(tracked, 'register');
    return this.snapshot(tracked);
  }

  // ── status transitions ────────────────────────────────

  markSubmitted(clientOrderId: string, rawExchangeId?: string): TrackedOrder {
    const o = this.require(clientOrderId);
    this.setStatus(o, 'SUBMITTED');
    o.phase = 'in_flight';
    o.submittedAt = o.submittedAt ?? Date.now();
    o.rawExchangeId = rawExchangeId ?? o.rawExchangeId;
    o.updatedAt = Date.now();
    this.emit(o, 'submit');
    return this.snapshot(o);
  }

  markPartial(
    clientOrderId: string,
    filledQty: string,
    avgPx?: string,
  ): TrackedOrder {
    const o = this.require(clientOrderId);
    this.setStatus(o, 'PARTIAL');
    o.phase = 'in_flight';
    o.filledQty = filledQty;
    if (avgPx !== undefined) o.avgPx = avgPx;
    o.updatedAt = Date.now();
    this.emit(o, 'partial');
    return this.snapshot(o);
  }

  /** Accumulate fill; auto FILLED if filledQty >= qty when qty known */
  applyFill(
    clientOrderId: string,
    fillQty: string,
    fillPx?: string,
  ): TrackedOrder {
    const o = this.require(clientOrderId);
    if (isTerminal(o.status) && o.status !== 'FILLED') {
      return this.snapshot(o);
    }

    const prev = Number(o.filledQty || 0);
    const add = Number(fillQty);
    const next = prev + add;
    o.filledQty = String(next);

    if (fillPx !== undefined) {
      // simple VWAP if prior avg exists
      if (o.avgPx && prev > 0) {
        o.avgPx = String((Number(o.avgPx) * prev + Number(fillPx) * add) / next);
      } else {
        o.avgPx = fillPx;
      }
    }

    const target = o.qty !== undefined ? Number(o.qty) : NaN;
    if (!Number.isNaN(target) && next >= target - 1e-12) {
      this.setStatus(o, 'FILLED');
      o.phase = 'terminal';
      this.emit(o, 'fill');
    } else {
      this.setStatus(o, o.status === 'NEW' ? 'SUBMITTED' : 'PARTIAL');
      if (o.status === 'SUBMITTED') this.setStatus(o, 'PARTIAL');
      o.phase = 'in_flight';
      o.updatedAt = Date.now();
      this.emit(o, 'partial');
    }
    o.updatedAt = Date.now();
    return this.snapshot(o);
  }

  markTerminal(
    clientOrderId: string,
    status: 'FILLED' | 'CANCELLED' | 'REJECTED',
  ): TrackedOrder {
    const o = this.require(clientOrderId);
    this.setStatus(o, status);
    o.phase = 'terminal';
    o.updatedAt = Date.now();
    this.emit(o, 'terminal');
    return this.snapshot(o);
  }

  markUnknown(clientOrderId: string, note?: string): TrackedOrder {
    const o = this.require(clientOrderId);
    if (!isTerminal(o.status)) {
      this.setStatus(o, 'UNKNOWN');
    }
    o.phase = 'unknown';
    o.note = note ?? o.note;
    o.updatedAt = Date.now();
    this.emit(o, 'unknown');
    return this.snapshot(o);
  }

  // ── reconcile ────────────────────────────────────────

  async reconcile(clientOrderId: string): Promise<TrackedOrder> {
    const o = this.require(clientOrderId);
    if (o.phase === 'terminal') return this.snapshot(o);

    o.lastQueryAt = Date.now();
    o.queryAttempts += 1;
    o.updatedAt = Date.now();

    let result: Awaited<ReturnType<QueryPort['queryByClientId']>>;
    try {
      result = await this.queryPort.queryByClientId(o.venue, clientOrderId);
    } catch {
      if (o.status !== 'NEW') {
        this.setStatus(o, 'UNKNOWN');
        o.phase = 'unknown';
        o.note = 'query_error';
      }
      this.emit(o, 'reconcile');
      return this.snapshot(o);
    }

    if (result === null) {
      if (o.phase === 'local' || o.status === 'NEW') {
        this.setStatus(o, 'REJECTED');
        o.phase = 'terminal';
        o.note = 'not_found_before_ack';
      } else {
        this.setStatus(o, 'UNKNOWN');
        o.phase = 'unknown';
        o.note = 'not_found_on_venue';
      }
      this.emit(o, 'reconcile');
      return this.snapshot(o);
    }

    const mapped = mapVenueStatus(result.status);
    this.setStatus(o, mapped);
    o.filledQty = result.filledQty ?? o.filledQty;
    if (result.avgPx !== undefined) o.avgPx = result.avgPx;

    if (isTerminal(mapped)) {
      o.phase = 'terminal';
    } else if (mapped === 'UNKNOWN') {
      o.phase = 'unknown';
    } else {
      o.phase = 'in_flight';
    }

    this.emit(o, 'reconcile');
    return this.snapshot(o);
  }

  async reconcileDue(now = Date.now()): Promise<TrackedOrder[]> {
    const due = [
      ...this.listUnknownDue(now),
      ...this.list({ phase: 'in_flight' }).filter((o) => {
        if (!o.lastQueryAt) return true;
        return now - o.lastQueryAt >= this.unknownRequeryMs;
      }),
    ];
    // dedupe by clientOrderId
    const seen = new Set<string>();
    const out: TrackedOrder[] = [];
    for (const o of due) {
      if (seen.has(o.clientOrderId)) continue;
      seen.add(o.clientOrderId);
      out.push(await this.reconcile(o.clientOrderId));
    }
    return out;
  }

  // ── policy ──────────────────────────────────────────

  /** Always false — never reuse clientOrderId for another submit */
  allowsAutoReplace(_clientOrderId: string): boolean {
    return false;
  }

  /** Open/increase only when not UNKNOWN and not terminal failure path */
  canSubmitOpen(clientOrderId: string): boolean {
    const o = this.orders.get(clientOrderId);
    if (!o) return false;
    return o.phase === 'local' && o.status === 'NEW';
  }

  /** Reduce-only / cancel allowed even when UNKNOWN (inquiry may still be running) */
  canReduceOnly(clientOrderId: string): boolean {
    const o = this.orders.get(clientOrderId);
    if (!o) return false;
    if (o.status === 'REJECTED' || o.status === 'CANCELLED') return false;
    return true;
  }

  nextAttemptId(
    intentId: string,
    legIndex: number,
    previousAttempt: number,
  ): string {
    return deriveClientOrderId(intentId, legIndex, previousAttempt + 1);
  }

  // ── queries ─────────────────────────────────────────

  get(clientOrderId: string): TrackedOrder | undefined {
    const o = this.orders.get(clientOrderId);
    return o ? this.snapshot(o) : undefined;
  }

  list(filter?: {
    groupId?: string;
    intentId?: string;
    phase?: TrackedOrderPhase;
    venue?: VenueId;
  }): TrackedOrder[] {
    let all = [...this.orders.values()];
    if (filter?.groupId) all = all.filter((o) => o.groupId === filter.groupId);
    if (filter?.intentId) all = all.filter((o) => o.intentId === filter.intentId);
    if (filter?.phase) all = all.filter((o) => o.phase === filter.phase);
    if (filter?.venue) all = all.filter((o) => o.venue === filter.venue);
    return all.map((o) => this.snapshot(o));
  }

  listUnknownDue(now = Date.now()): TrackedOrder[] {
    return this.list({ phase: 'unknown' }).filter((o) => {
      if (o.queryAttempts >= this.maxQueryAttempts) return false;
      if (!o.lastQueryAt) return true;
      return now - o.lastQueryAt >= this.unknownRequeryMs;
    });
  }

  countByPhase(): Record<TrackedOrderPhase, number> {
    const c: Record<TrackedOrderPhase, number> = {
      local: 0,
      in_flight: 0,
      terminal: 0,
      unknown: 0,
    };
    for (const o of this.orders.values()) c[o.phase] += 1;
    return c;
  }

  hydrate(list: TrackedOrder[]) {
    for (const o of list) {
      this.orders.set(o.clientOrderId, {
        ...o,
        filledQty: o.filledQty ?? '0',
        updatedAt: o.updatedAt ?? Date.now(),
        queryAttempts: o.queryAttempts ?? 0,
      });
      this.emit(this.orders.get(o.clientOrderId)!, 'hydrate');
    }
  }

  // ── internals ──────────────────────────────────────

  private require(clientOrderId: string): TrackedOrder {
    const o = this.orders.get(clientOrderId);
    if (!o) {
      throw new Error(`OrderTracker: unknown clientOrderId ${clientOrderId}`);
    }
    return o;
  }

  private setStatus(o: TrackedOrder, to: OrderStatus) {
    if (o.status === to) return;
    if (!canTransition(ORDER_TRANSITIONS, o.status, to)) {
      if (to === 'UNKNOWN' && !isTerminal(o.status)) {
        o.status = 'UNKNOWN';
        return;
      }
      // PARTIAL → PARTIAL allowed in table; FILLED from SUBMITTED ok
      throw new Error(`Illegal order transition ${o.status} → ${to}`);
    }
    o.status = to;
  }

  private snapshot(o: TrackedOrder): TrackedOrder {
    return { ...o };
  }

  private emit(o: TrackedOrder, reason: TrackerChangeReason) {
    const snap = this.snapshot(o);
    for (const l of this.listeners) {
      try {
        l(snap, reason);
      } catch {
        // listener errors must not break tracker
      }
    }
  }
}

export { TERMINAL_STATUSES, mapVenueStatus, isTerminal };
