import {
  GROUP_TRANSITIONS,
  canTransition,
  type ArbitrageIntent,
  type GroupStatus,
  type PositionGroup,
  type RiskVerdict,
} from '@arb/domain';

export type ExecutorEvent =
  | { type: 'START' }
  | { type: 'SHADOW_COMPLETE' }
  | { type: 'TIMEOUT' }
  | { type: 'UNWIND'; reason: string }
  | { type: 'RECOVER'; status: GroupStatus };

export interface ExecutorResult {
  group: PositionGroup;
  transitioned: boolean;
  from: GroupStatus;
  to: GroupStatus;
}

/**
 * One PositionGroup = one Executor instance.
 * Shadow mode: START → synthetic HEDGED without gateway/signer.
 * Live mode (future): START → place legs via gateway.
 */
export class GroupExecutor {
  private group: PositionGroup;

  constructor(
    private readonly intent: ArbitrageIntent,
    private readonly verdict: RiskVerdict,
    existing?: PositionGroup,
  ) {
    this.group =
      existing ??
      ({
        groupId: intent.intentId, // 1:1 for v1
        intentId: intent.intentId,
        status: 'PENDING',
        mode: intent.mode,
        legs: intent.legs.map((l) => ({
          venue: l.venue,
          instrument: l.instrument,
          side: l.side,
          qty: 0,
          avgPx: 0,
          realizedPnl: 0,
        })),
        netDelta: 0,
        cumulativeFunding: 0,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      } satisfies PositionGroup);
  }

  getGroup(): PositionGroup {
    return { ...this.group, legs: [...this.group.legs] };
  }

  handle(event: ExecutorEvent): ExecutorResult {
    const from = this.group.status;

    switch (event.type) {
      case 'START': {
        if (this.group.mode === 'shadow') {
          return this.transitionTo('HEDGED', () => {
            // Simulate equal-qty fill at zero for shadow bookkeeping
            this.group.legs = this.intent.legs.map((l) => ({
              venue: l.venue,
              instrument: l.instrument,
              side: l.side,
              qty: l.qty,
              avgPx: 0,
              realizedPnl: 0,
            }));
            this.group.netDelta = 0;
          });
        }
        // Live: would submit orders via gateway — not implemented
        throw new Error('LIVE_EXECUTION_NOT_IMPLEMENTED');
      }
      case 'SHADOW_COMPLETE':
        return this.transitionTo('HEDGED');
      case 'TIMEOUT':
        if (from === 'PENDING' || from === 'PARTIAL_FILLED') {
          const action = this.intent.legTimeoutAction;
          if (action === 'unwind') return this.transitionTo('UNWINDING');
          if (action === 'hedge') return this.transitionTo('PARTIAL_FILLED');
          return this.transitionTo('FAULTED');
        }
        return { group: this.getGroup(), transitioned: false, from, to: from };
      case 'UNWIND':
        return this.transitionTo('UNWINDING');
      case 'RECOVER':
        return this.transitionTo(event.status);
      default:
        return { group: this.getGroup(), transitioned: false, from, to: from };
    }
  }

  private transitionTo(
    to: GroupStatus,
    mutate?: () => void,
  ): ExecutorResult {
    const from = this.group.status;
    if (from === to) {
      return { group: this.getGroup(), transitioned: false, from, to };
    }
    if (!canTransition(GROUP_TRANSITIONS, from, to)) {
      throw new Error(`Illegal group transition ${from} → ${to}`);
    }
    mutate?.();
    this.group = {
      ...this.group,
      status: to,
      updatedAt: Date.now(),
    };
    return { group: this.getGroup(), transitioned: true, from, to };
  }
}
