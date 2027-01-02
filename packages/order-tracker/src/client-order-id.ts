/**
 * Deterministic client_order_id.
 * {intentId_hex16}-L{legIndex}-A{attempt}
 */
export function deriveClientOrderId(
  intentId: string,
  legIndex: number,
  attempt: number,
): string {
  const short = intentId.replace(/-/g, '').slice(0, 16);
  return `${short}-L${legIndex}-A${attempt}`;
}

export function parseClientOrderId(clientOrderId: string): {
  intentPrefix: string;
  legIndex: number;
  attempt: number;
} | null {
  const m = clientOrderId.match(/^([a-f0-9]+)-L(\d+)-A(\d+)$/i);
  if (!m) return null;
  return {
    intentPrefix: m[1],
    legIndex: Number(m[2]),
    attempt: Number(m[3]),
  };
}
