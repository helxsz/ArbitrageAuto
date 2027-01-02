/** Canonical topic names (aligned with event-bus-topics v1.1) */
export const TOPICS = {
  // Market data (T)
  MD_FUNDING_UPDATE: 'md.funding.update',
  MD_BOOK_UPDATE: 'md.book.update',
  MD_SPEC_UPDATE: 'md.spec.update',

  // Strategy (K/T)
  STRATEGY_OPPORTUNITY_EVENT: 'strategy.opportunity.event',
  STRATEGY_INTENT_PROPOSED: 'strategy.intent.proposed',

  // Risk (K)
  RISK_VERDICT_EVENT: 'risk.verdict.event',
  RISK_VENUE_STATE: 'risk.venue.state',
  RISK_KILLSWITCH_STATE: 'risk.killswitch.state',

  // Execution (K)
  EXEC_ORDER_STATE: 'exec.order.state',
  EXEC_GROUP_STATE: 'exec.group.state',
  EXEC_SHADOW_RECORD: 'exec.shadow.record',

  // Ops
  OPS_MANUAL_CONFIRM_EVENT: 'ops.manual_confirm.event',
  OPS_ALERT: 'ops.alert',
} as const;

export type TopicName = (typeof TOPICS)[keyof typeof TOPICS];
