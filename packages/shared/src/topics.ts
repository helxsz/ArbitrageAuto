/**
 * Event bus topics aligned with docs/event-bus-topics-v1.1.md
 * Categories: K = critical fact, C = command, T = telemetry
 */

export const TOPICS = {
  // md.* (T / K)
  MD_BOOK_UPDATE: 'md.book.update',
  MD_BOOK_SNAPSHOT: 'md.book.snapshot',
  MD_TICK_UPDATE: 'md.tick.update',
  MD_FUNDING_UPDATE: 'md.funding.update',
  MD_FUNDING_RECORD: 'md.funding.record',
  MD_MARKET_EVENT: 'md.market.event',

  // acct.* (K)
  ACCT_BALANCE_UPDATE: 'acct.balance.update',
  ACCT_BALANCE_SNAPSHOT: 'acct.balance.snapshot',
  ACCT_POSITION_UPDATE: 'acct.position.update',
  ACCT_FILLS_EVENT: 'acct.fills.event',
  ACCT_LIQUIDATION_EVENT: 'acct.liquidation.event',
  ACCT_FUNDING_EVENT: 'acct.funding.event',
  ACCT_TRANSFER_EVENT: 'acct.transfer.event',

  // strategy.*
  STRATEGY_OPPORTUNITY_EVENT: 'strategy.opportunity.event',
  STRATEGY_INTENT_EVENT: 'strategy.intent.event',
  STRATEGY_LIFECYCLE_STATE: 'strategy.lifecycle.state',
  STRATEGY_SHADOW_RECORD: 'strategy.shadow.record',

  // risk.*
  RISK_INTENT_VERDICT: 'risk.intent.verdict',
  RISK_RESERVATION_STATE: 'risk.reservation.state',
  RISK_ACTION_CMD: 'risk.action.cmd',
  RISK_ACTION_EVENT: 'risk.action.event',
  RISK_KILLSWITCH_STATE: 'risk.killswitch.state',
  RISK_VENUE_STATE: 'risk.venue.state',
  RISK_TRANSFER_VERDICT: 'risk.transfer.verdict',

  // exec.* (facts only; order cmd stays in-process)
  EXEC_ORDER_STATE: 'exec.order.state',
  EXEC_GROUP_STATE: 'exec.group.state',
  EXEC_SLIPPAGE_REPORT: 'exec.slippage.report',
  EXEC_BUNDLE_EVENT: 'exec.bundle.event',

  // signer.*
  SIGNER_AUDIT_RECORD: 'signer.audit.record',

  // treasury.*
  TREASURY_REBALANCE_EVENT: 'treasury.rebalance.event',
  TREASURY_TRANSFER_CMD: 'treasury.transfer.cmd',
  TREASURY_TRANSFER_STATE: 'treasury.transfer.state',

  // ops.*
  OPS_METRIC_UPDATE: 'ops.metric.update',
  OPS_ALARM_EVENT: 'ops.alarm.event',
  OPS_HEALTH_UPDATE: 'ops.health.update',
  OPS_RECON_REPORT: 'ops.recon.report',
  OPS_PNL_REPORT: 'ops.pnl.report',
  OPS_REMOTE_CMD: 'ops.remote.cmd',
  OPS_CONFIG_EVENT: 'ops.config.event',
  OPS_DEADLETTER_EVENT: 'ops.deadletter.event',
} as const;

export type Topic = (typeof TOPICS)[keyof typeof TOPICS];

/** Message envelope (v1.1) */
export interface BusMessage<T = unknown> {
  msg_id: string;
  topic: Topic;
  key: string;
  seq: number;
  schema_ver: number;
  producer: string;
  epoch: number;
  trace_id?: string;
  correlation_id?: string;
  causation_id?: string;
  ts_src?: string;
  ts_local: string;
  valid_until?: string;
  payload: T;
}
