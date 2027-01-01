import type Redis from 'ioredis';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { eq } from 'drizzle-orm';
import { createHash } from 'crypto';
import { processedMessages } from '@arb/db';
import type {
  BusEnvelope,
  ConsumerOptions,
  MessageHandler,
} from './types';

/**
 * Key-partitioned, idempotent consumer base.
 *
 * Rules:
 * - partition = hash(key) % partitionCount
 * - only process messages whose partition is in ownedPartitions
 * - dedupe by msg_id via processed_messages table
 * - after maxRetries → dead letter callback + ops.deadletter.event
 */
export class PartitionedConsumer {
  private running = false;
  private readonly partitionCount: number;
  private readonly ownedPartitions: Set<number>;
  private readonly batchSize: number;
  private readonly blockMs: number;
  private readonly maxRetries: number;

  constructor(
    private readonly redis: Redis,
    private readonly db: PostgresJsDatabase<any>,
    private readonly opts: ConsumerOptions,
    private readonly handlers: Map<string, MessageHandler>,
  ) {
    this.partitionCount = opts.partitionCount ?? 16;
    this.ownedPartitions = new Set(
      opts.ownedPartitions ?? Array.from({ length: this.partitionCount }, (_, i) => i),
    );
    this.batchSize = opts.batchSize ?? 20;
    this.blockMs = opts.blockMs ?? 2000;
    this.maxRetries = opts.maxRetries ?? 5;
  }

  async start() {
    if (this.running) return;
    this.running = true;

    // Ensure consumer groups exist
    for (const topic of this.opts.topics) {
      try {
        await this.redis.xgroup('CREATE', topic, this.opts.group, '0', 'MKSTREAM');
      } catch (e: any) {
        // BUSYGROUP = already exists
        if (!String(e.message).includes('BUSYGROUP')) throw e;
      }
    }

    this.loop();
  }

  stop() {
    this.running = false;
  }

  private async loop() {
    while (this.running) {
      try {
        await this.consumeOnce();
      } catch (err) {
        console.error('[PartitionedConsumer] loop error', err);
        await sleep(500);
      }
    }
  }

  private async consumeOnce() {
    // XREADGROUP for all topics
    const streams: (string | number)[] = [];
    for (const t of this.opts.topics) {
      streams.push(t, '>');
    }

    const result = await this.redis.xreadgroup(
      'GROUP',
      this.opts.group,
      this.opts.consumerName,
      'COUNT',
      this.batchSize,
      'BLOCK',
      this.blockMs,
      'STREAMS',
      ...this.opts.topics,
      ...this.opts.topics.map(() => '>'),
    );

    if (!result) return;

    for (const [topic, messages] of result as [string, [string, string[]][]][]) {
      for (const [id, fields] of messages) {
        const dataIdx = fields.indexOf('data');
        if (dataIdx < 0 || dataIdx + 1 >= fields.length) {
          await this.ack(topic, id);
          continue;
        }
        let envelope: BusEnvelope;
        try {
          envelope = JSON.parse(fields[dataIdx + 1]);
        } catch {
          await this.ack(topic, id);
          continue;
        }

        // Partition ownership check
        const part = this.partitionOf(envelope.key);
        if (!this.ownedPartitions.has(part)) {
          // Not ours — ack so it doesn't block the group (or use pending claim in multi-instance)
          await this.ack(topic, id);
          continue;
        }

        await this.handleOne(topic, id, envelope);
      }
    }
  }

  private async handleOne(topic: string, streamId: string, envelope: BusEnvelope) {
    // Idempotency check
    const already = await this.db
      .select()
      .from(processedMessages)
      .where(eq(processedMessages.msgId, envelope.msg_id))
      .limit(1);

    if (already.length > 0) {
      await this.ack(topic, streamId);
      return;
    }

    const handler = this.handlers.get(topic);
    if (!handler) {
      await this.ack(topic, streamId);
      return;
    }

    let attempt = 0;
    let lastErr: Error | null = null;

    while (attempt < this.maxRetries) {
      try {
        await handler(envelope);

        // Mark processed + ack in sequence (ideally same logical unit)
        await this.db.insert(processedMessages).values({
          msgId: envelope.msg_id,
          topic: envelope.topic,
          key: envelope.key,
          consumer: this.opts.consumerName,
        }).onConflictDoNothing();

        await this.ack(topic, streamId);
        return;
      } catch (err: any) {
        lastErr = err;
        attempt++;
        await sleep(100 * attempt);
      }
    }

    // Dead letter
    if (this.opts.onDeadLetter && lastErr) {
      try {
        await this.opts.onDeadLetter(envelope, lastErr);
      } catch (e) {
        console.error('[PartitionedConsumer] onDeadLetter failed', e);
      }
    }
    // Still ack to avoid infinite loop; dead-letter is recorded
    await this.ack(topic, streamId);
  }

  private partitionOf(key: string): number {
    const hash = createHash('sha256').update(key).digest();
    // take first 4 bytes as uint32
    const n = hash.readUInt32BE(0);
    return n % this.partitionCount;
  }

  private async ack(topic: string, id: string) {
    await this.redis.xack(topic, this.opts.group, id);
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}
