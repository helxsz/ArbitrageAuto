-- ArbitrageAuto initial schema
-- Generated to match packages/db/src/schema.ts
-- Apply: psql "$DATABASE_URL" -f packages/db/drizzle/0000_initial.sql
-- Or: pnpm --filter @arb/db migrate

CREATE TABLE IF NOT EXISTS "venues" (
  "venue_id" text PRIMARY KEY NOT NULL,
  "type" text NOT NULL,
  "status" text DEFAULT 'ACTIVE' NOT NULL,
  "capital_limit" numeric NOT NULL,
  "last_heartbeat_at" timestamp,
  "updated_at" timestamp DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "arbitrage_intents" (
  "intent_id" text PRIMARY KEY NOT NULL,
  "strategy_type" text NOT NULL,
  "mode" text DEFAULT 'shadow' NOT NULL,
  "payload" jsonb NOT NULL,
  "status" text DEFAULT 'created' NOT NULL,
  "created_at" timestamp DEFAULT now(),
  "valid_until" timestamp
);

CREATE TABLE IF NOT EXISTS "risk_verdicts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "intent_id" text NOT NULL,
  "order_params_hash" text NOT NULL,
  "valid_until" timestamp NOT NULL,
  "risk_signature" text NOT NULL,
  "rules_result" jsonb NOT NULL,
  "exposure_reservation_id" text,
  "decision" text DEFAULT 'REJECT' NOT NULL,
  "created_at" timestamp DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "shadow_records" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "intent_id" text NOT NULL,
  "symbol" text NOT NULL,
  "payload" jsonb NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "orders" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "client_order_id" text NOT NULL,
  "intent_id" text NOT NULL,
  "group_id" text NOT NULL,
  "venue" text NOT NULL,
  "instrument" text NOT NULL,
  "side" text NOT NULL,
  "order_type" text NOT NULL,
  "qty" numeric NOT NULL,
  "filled_qty" numeric DEFAULT '0',
  "avg_fill_px" numeric,
  "status" text DEFAULT 'NEW' NOT NULL,
  "reduce_only" boolean DEFAULT false,
  "fee" numeric,
  "raw_exchange_id" text,
  "created_at" timestamp DEFAULT now(),
  "updated_at" timestamp DEFAULT now(),
  CONSTRAINT "orders_client_order_id_unique" UNIQUE("client_order_id")
);

CREATE TABLE IF NOT EXISTS "fills" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "order_id" uuid NOT NULL,
  "client_order_id" text NOT NULL,
  "venue" text NOT NULL,
  "qty" numeric NOT NULL,
  "px" numeric NOT NULL,
  "fee" numeric DEFAULT '0',
  "trade_id" text NOT NULL,
  "ts" timestamp NOT NULL,
  "created_at" timestamp DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "position_groups" (
  "group_id" text PRIMARY KEY NOT NULL,
  "intent_id" text NOT NULL,
  "status" text DEFAULT 'PENDING' NOT NULL,
  "mode" text DEFAULT 'shadow' NOT NULL,
  "legs" jsonb NOT NULL,
  "net_delta" numeric DEFAULT '0',
  "cumulative_funding" numeric DEFAULT '0',
  "created_at" timestamp DEFAULT now(),
  "updated_at" timestamp DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "type" text NOT NULL,
  "aggregate_id" text,
  "payload" jsonb NOT NULL,
  "created_at" timestamp DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "outbox" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "msg_id" text NOT NULL,
  "topic" text NOT NULL,
  "key" text NOT NULL,
  "seq" integer DEFAULT 0 NOT NULL,
  "schema_ver" integer DEFAULT 1 NOT NULL,
  "producer" text NOT NULL,
  "epoch" integer DEFAULT 0 NOT NULL,
  "correlation_id" text,
  "causation_id" text,
  "payload" jsonb NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "published_at" timestamp,
  "attempts" integer DEFAULT 0 NOT NULL,
  "last_error" text,
  CONSTRAINT "outbox_msg_id_unique" UNIQUE("msg_id")
);

CREATE TABLE IF NOT EXISTS "processed_messages" (
  "msg_id" text PRIMARY KEY NOT NULL,
  "topic" text NOT NULL,
  "key" text NOT NULL,
  "processed_at" timestamp DEFAULT now() NOT NULL,
  "consumer" text NOT NULL
);

CREATE TABLE IF NOT EXISTS "exposure_reservations" (
  "id" text PRIMARY KEY NOT NULL,
  "intent_id" text NOT NULL,
  "amount" numeric NOT NULL,
  "status" text DEFAULT 'active' NOT NULL,
  "created_at" timestamp DEFAULT now(),
  "released_at" timestamp
);

CREATE TABLE IF NOT EXISTS "risk_control_state" (
  "id" text PRIMARY KEY NOT NULL,
  "kind" text NOT NULL,
  "value" text NOT NULL,
  "reason" text,
  "updated_at" timestamp DEFAULT now() NOT NULL,
  "payload" jsonb
);

-- Indexes
CREATE UNIQUE INDEX IF NOT EXISTS "orders_client_order_id_idx" ON "orders" ("client_order_id");
CREATE INDEX IF NOT EXISTS "orders_group_id_idx" ON "orders" ("group_id");
CREATE INDEX IF NOT EXISTS "orders_status_idx" ON "orders" ("status");

CREATE UNIQUE INDEX IF NOT EXISTS "fills_trade_id_idx" ON "fills" ("venue", "trade_id");

CREATE INDEX IF NOT EXISTS "shadow_records_intent_idx" ON "shadow_records" ("intent_id");

CREATE INDEX IF NOT EXISTS "outbox_unpublished_idx" ON "outbox" ("published_at", "created_at");
CREATE INDEX IF NOT EXISTS "outbox_topic_key_idx" ON "outbox" ("topic", "key");

CREATE INDEX IF NOT EXISTS "processed_messages_topic_key_idx" ON "processed_messages" ("topic", "key");

CREATE INDEX IF NOT EXISTS "risk_verdicts_intent_idx" ON "risk_verdicts" ("intent_id");
CREATE INDEX IF NOT EXISTS "arbitrage_intents_status_idx" ON "arbitrage_intents" ("status");
CREATE INDEX IF NOT EXISTS "exposure_reservations_intent_idx" ON "exposure_reservations" ("intent_id");
