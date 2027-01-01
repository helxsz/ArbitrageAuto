import { eq, isNull, asc, sql } from 'drizzle-orm';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { randomUUID } from 'crypto';
import type Redis from 'ioredis';
import { outbox } from '@arb/db';
import type { PublishInput, BusEnvelope, OutboxRow } from './types';

/**
 * Insert an outbox row. MUST be called inside the same DB transaction
 * that writes the business state (orders, position_groups, events, ...).
 *
 * Example:
 *   await db.transaction(async (tx) => {
 *     await tx.insert(orders).values(...);
 *     await insertOutbox(tx, { topic, key, payload, producer });
 *   });
 */
export async function insertOutbox(
  tx: PostgresJsDatabase<any>,
  input: PublishInput,
): Promise<string> {
  const msgId = randomUUID();
  await tx.insert(outbox).values({
    msgId,
    topic: input.topic,
    key: input.key,
    seq: input.seq ?? 0,
    schemaVer: input.schemaVer ?? 1,
    producer: input.producer,
    epoch: input.epoch ?? 0,
    correlationId: input.correlationId,
    causationId: input.causationId,
    payload: input.payload as any,
  });
  return msgId;
}

/**
 * Outbox Publisher
 * Polls unpublished rows and XADD them to Redis Streams.
 * Safe to run as a single background process.
 */
export class OutboxPublisher {
  private running = false;
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly db: PostgresJsDatabase<any>,
    private readonly redis: Redis,
    private readonly opts: {
      pollIntervalMs?: number;
      batchSize?: number;
      maxAttempts?: number;
    } = {},
  ) {}

  start() {
    if (this.running) return;
    this.running = true;
    this.loop();
  }

  stop() {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
  }

  private async loop() {
    while (this.running) {
      try {
        await this.publishBatch();
      } catch (err) {
        console.error('[OutboxPublisher] batch error', err);
      }
      await sleep(this.opts.pollIntervalMs ?? 200);
    }
  }

  private async publishBatch() {
    const batchSize = this.opts.batchSize ?? 50;
    const maxAttempts = this.opts.maxAttempts ?? 10;

    const rows = await this.db
      .select()
      .from(outbox)
      .where(isNull(outbox.publishedAt))
      .orderBy(asc(outbox.createdAt))
      .limit(batchSize);

    for (const row of rows) {
      if ((row.attempts ?? 0) >= maxAttempts) {
        // leave unpublished; ops should alert on high attempts
        continue;
      }
      try {
        const envelope: BusEnvelope = {
          msg_id: row.msgId,
          topic: row.topic,
          key: row.key,
          seq: row.seq,
          schema_ver: row.schemaVer,
          producer: row.producer,
          epoch: row.epoch,
          correlation_id: row.correlationId ?? undefined,
          causation_id: row.causationId ?? undefined,
          ts_local: new Date().toISOString(),
          payload: row.payload,
        };

        // Redis Stream name = topic
        await this.redis.xadd(
          row.topic,
          '*',
          'data',
          JSON.stringify(envelope),
        );

        await this.db
          .update(outbox)
          .set({ publishedAt: new Date(), lastError: null })
          .where(eq(outbox.id, row.id));
      } catch (err: any) {
        await this.db
          .update(outbox)
          .set({
            attempts: sql`${outbox.attempts} + 1`,
            lastError: String(err?.message ?? err).slice(0, 500),
          })
          .where(eq(outbox.id, row.id));
      }
    }
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}
