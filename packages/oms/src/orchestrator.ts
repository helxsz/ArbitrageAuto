import type { ArbitrageIntent, PositionGroup, RiskVerdict } from '@arb/domain';
import { GroupExecutor } from './executor';

export interface OrchestratorDeps {
  /** Persist group after transition (DB + outbox in caller) */
  saveGroup: (group: PositionGroup) => Promise<void>;
  /** Load open groups for restart recovery */
  loadOpenGroups?: () => Promise<
    Array<{ group: PositionGroup; intent: ArbitrageIntent; verdict: RiskVerdict }>
  >;
}

/**
 * OMS Orchestrator
 * - One approved intent → one GroupExecutor
 * - Shadow: never calls gateway / signer
 * - Rebuilds in-memory map from DB on recover()
 */
export class OmsOrchestrator {
  private executors = new Map<string, GroupExecutor>();

  constructor(private readonly deps: OrchestratorDeps) {}

  getExecutor(groupId: string): GroupExecutor | undefined {
    return this.executors.get(groupId);
  }

  listGroups(): PositionGroup[] {
    return [...this.executors.values()].map((e) => e.getGroup());
  }

  async onApprovedIntent(
    intent: ArbitrageIntent,
    verdict: RiskVerdict,
  ): Promise<PositionGroup> {
    if (intent.mode !== 'shadow') {
      throw new Error('OMS_LIVE_NOT_ENABLED');
    }

    const existing = this.executors.get(intent.intentId);
    if (existing) {
      return existing.getGroup();
    }

    const executor = new GroupExecutor(intent, verdict);
    this.executors.set(intent.intentId, executor);

    const result = executor.handle({ type: 'START' });
    await this.deps.saveGroup(result.group);
    return result.group;
  }

  async recover(): Promise<number> {
    if (!this.deps.loadOpenGroups) return 0;
    const rows = await this.deps.loadOpenGroups();
    let n = 0;
    for (const row of rows) {
      const ex = new GroupExecutor(row.intent, row.verdict, row.group);
      this.executors.set(row.group.groupId, ex);
      n++;
    }
    return n;
  }

  async unwind(groupId: string, reason: string): Promise<PositionGroup | null> {
    const ex = this.executors.get(groupId);
    if (!ex) return null;
    const result = ex.handle({ type: 'UNWIND', reason });
    await this.deps.saveGroup(result.group);
    return result.group;
  }
}
