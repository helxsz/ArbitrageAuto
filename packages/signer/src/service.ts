import type { SignRequest, SignResult } from './types';

/**
 * Signer service skeleton.
 * MUST run in an isolated process/container.
 * Business processes never see private keys.
 *
 * Validation steps before signing:
 * 1. Parse payload
 * 2. Check reduceOnly flag vs action
 * 3. Verify verdict signature + hash + validUntil (for opens)
 * 4. Check notional / rate limits
 * 5. Sign and audit
 */
export class SignerService {
  constructor(
    private readonly opts: {
      /** Placeholder — real impl loads keys from KMS/Vault */
      shadowMode?: boolean;
    } = {},
  ) {}

  async sign(req: SignRequest): Promise<SignResult> {
    if (this.opts.shadowMode) {
      return { ok: false, reason: 'SHADOW_MODE_REJECT' };
    }

    // Open orders require a valid verdict
    if (req.action === 'place' && !req.reduceOnly) {
      if (!req.verdict) {
        return { ok: false, reason: 'MISSING_VERDICT' };
      }
      if (req.verdict.validUntil < Date.now()) {
        return { ok: false, reason: 'VERDICT_EXPIRED' };
      }
      // TODO: verify riskSignature and orderParamsHash match payload
    }

    // TODO: actual signing with venue-specific key
    return {
      ok: false,
      reason: 'SIGNER_NOT_IMPLEMENTED',
    };
  }
}
