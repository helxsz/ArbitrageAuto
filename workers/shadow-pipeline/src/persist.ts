import {
  arbitrageIntents,
  riskVerdicts,
  shadowRecords,
  exposureReservations,
} from '@arb/db';
import type { Db } from '@arb/db';
import { insertOutbox } from '@arb/messaging';
import { TOPICS } from '@arb/shared';
import type { ArbitrageIntent, RiskVerdict } from '@arb/domain';

export async function persistIntentAndVerdict(args: {
  db: Db;
  intent: ArbitrageIntent;
  verdict: RiskVerdict;
  decision: 'APPROVE' | 'REJECT';
  opportunity: unknown;
}) {
  const { db, intent, verdict, decision, opportunity } = args;

  await db.transaction(async (tx) => {
    await tx
      .insert(arbitrageIntents)
      .values({
        intentId: intent.intentId,
        strategyType: intent.strategyType,
        mode: intent.mode,
        payload: intent as any,
        status: 'created',
        validUntil: new Date(intent.validUntil),
      })
      .onConflictDoNothing();

    await insertOutbox(tx as any, {
      topic: TOPICS.STRATEGY_INTENT_EVENT,
      key: intent.intentId,
      payload: intent,
      producer: 'shadow-pipeline',
      correlationId: intent.intentId,
    });

    await tx.insert(riskVerdicts).values({
      intentId: intent.intentId,
      orderParamsHash: verdict.orderParamsHash,
      validUntil: new Date(verdict.validUntil),
      riskSignature: verdict.riskSignature,
      rulesResult: verdict.rulesResult as any,
      exposureReservationId: verdict.exposureReservationId,
      decision,
    });

    await insertOutbox(tx as any, {
      topic: TOPICS.RISK_INTENT_VERDICT,
      key: intent.intentId,
      payload: { ...verdict, decision },
      producer: 'shadow-pipeline',
      correlationId: intent.intentId,
    });

    if (decision === 'APPROVE' && verdict.exposureReservationId) {
      await tx
        .insert(exposureReservations)
        .values({
          id: verdict.exposureReservationId,
          intentId: intent.intentId,
          amount: String(intent.sizeHint ?? 0),
          status: 'active',
        })
        .onConflictDoNothing();

      await insertOutbox(tx as any, {
        topic: TOPICS.RISK_RESERVATION_STATE,
        key: intent.intentId,
        payload: {
          reservation_id: verdict.exposureReservationId,
          intent_id: intent.intentId,
          status: 'active',
          amount: intent.sizeHint ?? 0,
        },
        producer: 'shadow-pipeline',
        correlationId: intent.intentId,
      });
    }

    if (decision === 'APPROVE') {
      const shadowPayload = {
        intent_id: intent.intentId,
        decision: 'APPROVE',
        mode: 'shadow',
        intent,
        verdict: { ...verdict, decision },
        opportunity,
        recorded_at: new Date().toISOString(),
      };

      await tx.insert(shadowRecords).values({
        intentId: intent.intentId,
        symbol: intent.legs[0]?.instrument ?? 'UNKNOWN',
        payload: shadowPayload as any,
      });

      await insertOutbox(tx as any, {
        topic: TOPICS.STRATEGY_SHADOW_RECORD,
        key: intent.intentId,
        payload: shadowPayload,
        producer: 'shadow-pipeline',
        correlationId: intent.intentId,
      });
    }
  });
}
