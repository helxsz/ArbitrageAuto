import { eq } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import {
  arbitrageIntents,
  riskVerdicts,
  shadowRecords,
} from '@arb/db';
import { insertOutbox } from '@arb/messaging';
import { TOPICS } from '@arb/shared';

export type ConfirmDecision = 'CONFIRM' | 'REJECT';

/**
 * Phase-1 manual confirm:
 * - Operator reviews APPROVE intent + shadow record
 * - CONFIRM only records operator ack in shadow (still no live order)
 * - Emits ops.manual_confirm.event via outbox for audit
 * Live execution path remains gated by mode === live (not enabled).
 */
export async function applyManualConfirm(
  db: PostgresJsDatabase<any>,
  input: {
    intentId: string;
    decision: ConfirmDecision;
    operator: string;
    note?: string;
  },
) {
  const [intent] = await db
    .select()
    .from(arbitrageIntents)
    .where(eq(arbitrageIntents.intentId, input.intentId))
    .limit(1);

  if (!intent) {
    return { ok: false as const, error: 'INTENT_NOT_FOUND' };
  }

  const verdicts = await db
    .select()
    .from(riskVerdicts)
    .where(eq(riskVerdicts.intentId, input.intentId))
    .orderBy(riskVerdicts.createdAt);

  const latest = verdicts[verdicts.length - 1];
  if (!latest || latest.decision !== 'APPROVE') {
    return {
      ok: false as const,
      error: 'NOT_APPROVED',
      latestDecision: latest?.decision ?? null,
    };
  }

  if (latest.validUntil && latest.validUntil.getTime() < Date.now()) {
    return { ok: false as const, error: 'VERDICT_EXPIRED' };
  }

  const [shadow] = await db
    .select()
    .from(shadowRecords)
    .where(eq(shadowRecords.intentId, input.intentId))
    .limit(1);

  const confirmPayload = {
    intent_id: input.intentId,
    decision: input.decision,
    operator: input.operator,
    note: input.note ?? null,
    mode: 'shadow',
    verdict_id: latest.verdictId,
    symbol: intent.symbol,
    confirmed_at: Date.now(),
  };

  await db.transaction(async (tx) => {
    if (shadow) {
      const prev = (shadow.payload as Record<string, unknown>) ?? {};
      await tx
        .update(shadowRecords)
        .set({
          payload: {
            ...prev,
            manual_confirm: confirmPayload,
          },
        })
        .where(eq(shadowRecords.intentId, input.intentId));
    }

    await insertOutbox(tx as any, {
      topic: TOPICS.OPS_MANUAL_CONFIRM_EVENT ?? 'ops.manual_confirm.event',
      key: input.intentId,
      payload: confirmPayload,
      producer: 'api-confirm',
      correlationId: input.intentId,
    });
  });

  return {
    ok: true as const,
    intent_id: input.intentId,
    decision: input.decision,
    mode: 'shadow',
    message:
      input.decision === 'CONFIRM'
        ? 'Recorded operator CONFIRM in shadow (no live order)'
        : 'Recorded operator REJECT',
  };
}
