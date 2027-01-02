import {
  pgTable,
  text,
  timestamp,
  numeric,
  boolean,
  jsonb,
  uuid,
  index,
  uniqueIndex,
  integer,
} from 'drizzle-orm/pg-core';

export const venues = pgTable('venues', {
  venueId: text('venue_id').primaryKey(),
  type: text('type').notNull(),
  status: text('status').notNull().default('ACTIVE'),
  capitalLimit: numeric('capital_limit').notNull(),
  lastHeartbeatAt: timestamp('last_heartbeat_at'),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const arbitrageIntents = pgTable('arbitrage_intents', {
  intentId: text('intent_id').primaryKey(),
  strategyType: text('strategy_type').notNull(),
  mode: text('mode').notNull().default('shadow'),
  payload: jsonb('payload').notNull(),
  status: text('status').notNull().default('created'),
  createdAt: timestamp('created_at').defaultNow(),
  validUntil: timestamp('valid_until'),
});

export const riskVerdicts = pgTable('risk_verdicts', {
  id: uuid('id').primaryKey().defaultRandom(),
  intentId: text('intent_id').notNull(),
  orderParamsHash: text('order_params_hash').notNull(),
  validUntil: timestamp('valid_until').notNull(),
  riskSignature: text('risk_signature').notNull(),
  rulesResult: jsonb('rules_result').notNull(),
  exposureReservationId: text('exposure_reservation_id'),
  decision: text('decision').notNull().default('REJECT'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const shadowRecords = pgTable(
  'shadow_records',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    intentId: text('intent_id').notNull(),
    symbol: text('symbol').notNull(),
    payload: jsonb('payload').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => ({
    intentIdx: index('shadow_records_intent_idx').on(t.intentId),
  }),
);

export const orders = pgTable(
  'orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    clientOrderId: text('client_order_id').notNull().unique(),
    intentId: text('intent_id').notNull(),
    groupId: text('group_id').notNull(),
    venue: text('venue').notNull(),
    instrument: text('instrument').notNull(),
    side: text('side').notNull(),
    orderType: text('order_type').notNull(),
    qty: numeric('qty').notNull(),
    filledQty: numeric('filled_qty').default('0'),
    avgFillPx: numeric('avg_fill_px'),
    status: text('status').notNull().default('NEW'),
    reduceOnly: boolean('reduce_only').default(false),
    fee: numeric('fee'),
    rawExchangeId: text('raw_exchange_id'),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (t) => ({
    clientOrderIdIdx: uniqueIndex('orders_client_order_id_idx').on(t.clientOrderId),
    groupIdIdx: index('orders_group_id_idx').on(t.groupId),
    statusIdx: index('orders_status_idx').on(t.status),
  }),
);

export const fills = pgTable(
  'fills',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderId: uuid('order_id').notNull(),
    clientOrderId: text('client_order_id').notNull(),
    venue: text('venue').notNull(),
    qty: numeric('qty').notNull(),
    px: numeric('px').notNull(),
    fee: numeric('fee').default('0'),
    tradeId: text('trade_id').notNull(),
    ts: timestamp('ts').notNull(),
    createdAt: timestamp('created_at').defaultNow(),
  },
  (t) => ({
    tradeIdIdx: uniqueIndex('fills_trade_id_idx').on(t.venue, t.tradeId),
  }),
);

export const positionGroups = pgTable('position_groups', {
  groupId: text('group_id').primaryKey(),
  intentId: text('intent_id').notNull(),
  status: text('status').notNull().default('PENDING'),
  mode: text('mode').notNull().default('shadow'),
  legs: jsonb('legs').notNull(),
  netDelta: numeric('net_delta').default('0'),
  cumulativeFunding: numeric('cumulative_funding').default('0'),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const events = pgTable('events', {
  id: uuid('id').primaryKey().defaultRandom(),
  type: text('type').notNull(),
  aggregateId: text('aggregate_id'),
  payload: jsonb('payload').notNull(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const outbox = pgTable(
  'outbox',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    msgId: text('msg_id').notNull().unique(),
    topic: text('topic').notNull(),
    key: text('key').notNull(),
    seq: integer('seq').notNull().default(0),
    schemaVer: integer('schema_ver').notNull().default(1),
    producer: text('producer').notNull(),
    epoch: integer('epoch').notNull().default(0),
    correlationId: text('correlation_id'),
    causationId: text('causation_id'),
    payload: jsonb('payload').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    publishedAt: timestamp('published_at'),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
  },
  (t) => ({
    unpublishedIdx: index('outbox_unpublished_idx').on(t.publishedAt, t.createdAt),
    topicKeyIdx: index('outbox_topic_key_idx').on(t.topic, t.key),
  }),
);

export const processedMessages = pgTable(
  'processed_messages',
  {
    msgId: text('msg_id').primaryKey(),
    topic: text('topic').notNull(),
    key: text('key').notNull(),
    processedAt: timestamp('processed_at').defaultNow().notNull(),
    consumer: text('consumer').notNull(),
  },
  (t) => ({
    topicKeyIdx: index('processed_messages_topic_key_idx').on(t.topic, t.key),
  }),
);

export const exposureReservations = pgTable('exposure_reservations', {
  id: text('id').primaryKey(),
  intentId: text('intent_id').notNull(),
  amount: numeric('amount').notNull(),
  status: text('status').notNull().default('active'),
  createdAt: timestamp('created_at').defaultNow(),
  releasedAt: timestamp('released_at'),
});

/** Persisted risk control plane */
export const riskControlState = pgTable('risk_control_state', {
  id: text('id').primaryKey(), // 'killswitch' | venue id
  kind: text('kind').notNull(), // killswitch | venue
  value: text('value').notNull(),
  reason: text('reason'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  payload: jsonb('payload'),
});
