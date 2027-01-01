export const TOPICS = {
  MD_TICK_UPDATE: 'md.tick.update',
  MD_FUNDING_UPDATE: 'md.funding.update',
  ACCT_BALANCE_UPDATE: 'acct.balance.update',
  ACCT_FILLS_EVENT: 'acct.fills.event',
  ACCT_LIQUIDATION_EVENT: 'acct.liquidation.event',
  STRATEGY_INTENT_EVENT: 'strategy.intent.event',
  RISK_INTENT_VERDICT: 'risk.intent.verdict',
  EXEC_ORDER_STATE: 'exec.order.state',
  EXEC_GROUP_STATE: 'exec.group.state',
  OPS_METRIC_UPDATE: 'ops.metric.update',
  OPS_ALARM_EVENT: 'ops.alarm.event',
} as const;

export type Topic = (typeof TOPICS)[keyof typeof TOPICS];
