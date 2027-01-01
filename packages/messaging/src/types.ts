import type { Topic } from '@arb/shared';

export interface OutboxRow {
  id: string;
  msgId: string;
  topic: string;
  key: string;
  seq: number;
  schemaVer: number;
  producer: string;
  epoch: number;
  correlationId?: string | null;
  causationId?: string | null;
  payload: unknown;
  createdAt: Date;
  publishedAt?: Date | null;
  attempts: number;
  lastError?: string | null;
}

export interface PublishInput {
  topic: Topic | string;
  key: string;
  payload: unknown;
  producer: string;
  epoch?: number;
  seq?: number;
  correlationId?: string;
  causationId?: string;
  schemaVer?: number;
}

export interface BusEnvelope<T = unknown> {
  msg_id: string;
  topic: string;
  key: string;
  seq: number;
  schema_ver: number;
  producer: string;
  epoch: number;
  correlation_id?: string;
  causation_id?: string;
  ts_local: string;
  payload: T;
}

export type MessageHandler<T = unknown> = (
  envelope: BusEnvelope<T>,
) => Promise<void>;

export interface ConsumerOptions {
  group: string;
  consumerName: string;
  topics: string[];
  /** Number of logical partitions (hash(key) % partitionCount) */
  partitionCount?: number;
  /** Which partitions this instance owns (for multi-instance) */
  ownedPartitions?: number[];
  batchSize?: number;
  blockMs?: number;
  maxRetries?: number;
  /** Called when a message fails after maxRetries */
  onDeadLetter?: (envelope: BusEnvelope, error: Error) => Promise<void>;
}
