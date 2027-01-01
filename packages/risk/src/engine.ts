import { createHash, randomUUID } from 'crypto';
import type { ArbitrageIntent, RiskVerdict } from '@arb/domain';
import type { RiskRule, RiskSnapshot, RuleResult } from './rules';

export interface RiskEngineOptions {
  rules: RiskRule[];
  /** Placeholder for real HMAC / KMS signature */
  signVerdict?: (payload: string) => string;
}

/**
 * Runs all rules, then (if all PASS) creates a RiskVerdict with reservation id.
 * Actual atomic exposure reservation is done by the caller with DB transaction.
 */
export class RiskEngine {
  constructor(private readonly opts: RiskEngineOptions) {}

  evaluate(intent: ArbitrageIntent, snapshot: RiskSnapshot): RiskVerdict {
    const rulesResult: RiskVerdict['rulesResult'] = [];
    let rejected = false;

    for (const rule of this.opts.rules) {
      const r: RuleResult = rule.check(intent, snapshot);
      if (r.result === 'PASS') {
        rulesResult.push({ ruleId: rule.id, result: 'PASS' });
      } else {
        rejected = true;
        rulesResult.push({
          ruleId: rule.id,
          result: 'REJECT',
          code: r.code,
          detail: r.detail,
        });
      }
    }

    const orderParamsHash = hashIntent(intent);
    const validUntil = Date.now() + 30_000;
    const payload = JSON.stringify({ intentId: intent.intentId, orderParamsHash, validUntil });
    const riskSignature = this.opts.signVerdict?.(payload) ?? `stub:${payload.slice(0, 16)}`;

    return {
      intentId: intent.intentId,
      orderParamsHash,
      validUntil,
      riskSignature,
      rulesResult,
      exposureReservationId: rejected ? undefined : randomUUID(),
    };
  }
}

function hashIntent(intent: ArbitrageIntent): string {
  const canonical = JSON.stringify({
    legs: intent.legs,
    sizingMode: intent.sizingMode,
    executionPolicy: intent.executionPolicy,
  });
  return createHash('sha256').update(canonical).digest('hex');
}
