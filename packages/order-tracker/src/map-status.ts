import type { OrderStatus } from '@arb/domain';

/** Map heterogeneous venue status strings → domain OrderStatus */
export function mapVenueStatus(status: string): OrderStatus {
  const s = status.toUpperCase().replace(/\s+/g, '_');
  if (['FILLED', 'FILL', 'CLOSED_FILLED'].includes(s)) return 'FILLED';
  if (['CANCELED', 'CANCELLED', 'CANCELED_BY_USER'].includes(s)) return 'CANCELLED';
  if (['REJECTED', 'EXPIRED', 'EXPIRED_IN_MATCH'].includes(s)) return 'REJECTED';
  if (
    ['PARTIAL', 'PARTIALLY_FILLED', 'PARTIAL_FILL', 'PARTIALLYFILLED'].includes(s)
  ) {
    return 'PARTIAL';
  }
  if (
    ['NEW', 'OPEN', 'LIVE', 'SUBMITTED', 'PENDING', 'NEW_ORDER', 'ACCEPTED'].includes(
      s,
    )
  ) {
    return 'SUBMITTED';
  }
  return 'UNKNOWN';
}

export const TERMINAL_STATUSES: OrderStatus[] = [
  'FILLED',
  'CANCELLED',
  'REJECTED',
];

export function isTerminal(status: OrderStatus): boolean {
  return TERMINAL_STATUSES.includes(status);
}
