/**
 * Explicit transition tables.
 * Illegal transitions must throw. Combined with outbox in the same transaction.
 */

export const ORDER_TRANSITIONS: Record<string, readonly string[]> = {
  NEW: ['SUBMITTED', 'REJECTED'],
  SUBMITTED: ['PARTIAL', 'FILLED', 'CANCELLED', 'REJECTED', 'UNKNOWN'],
  PARTIAL: ['PARTIAL', 'FILLED', 'CANCELLED', 'UNKNOWN'],
  UNKNOWN: ['FILLED', 'CANCELLED', 'REJECTED', 'PARTIAL'], // only after confirmed query
  FILLED: [],
  CANCELLED: [],
  REJECTED: [],
} as const;

export const GROUP_TRANSITIONS: Record<string, readonly string[]> = {
  PENDING: ['PARTIAL_FILLED', 'HEDGED', 'ABORTED'],
  PARTIAL_FILLED: ['HEDGED', 'UNWINDING', 'FAULTED'],
  HEDGED: ['UNWINDING', 'FAULTED'],
  UNWINDING: ['CLOSED', 'FAULTED'],
  FAULTED: ['UNWINDING'],
  CLOSED: [],
  ABORTED: [],
} as const;

export function canTransition(
  table: Record<string, readonly string[]>,
  from: string,
  to: string,
): boolean {
  return (table[from] ?? []).includes(to);
}
