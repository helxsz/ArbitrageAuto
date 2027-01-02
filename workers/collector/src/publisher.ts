import { randomUUID } from 'crypto';
import type Redis from 'ioredis';
import type { Topic } from '@arb/shared';
import type { BusMessage } from '@arb/shared';

/**
 * Lightweight T-class publisher (direct XADD).
 * Telemetry may be dropped under backlog; no outbox required.
 */
export class TelemetryPublisher {
  private seqByKey = new Map<string, number>();
  private readonly epoch: number;

  constructor(
    private readonly redis: Redis,
    private readonly producer = 'collector',
  ) {
    this.epoch = Date.now(); // simple process epoch
  }

  async publish<T>(topic: Topic | string, key: string, payload: T): Promise<void> {
    const seq = (this.seqByKey.get(key) ?? 0) + 1;
    this.seqByKey.set(key, seq);

    const envelope: BusMessage<T> = {
      msg_id: randomUUID(),
      topic: topic as Topic,
      key,
      seq,
      schema_ver: 1,
      producer: this.producer,
      epoch: this.epoch,
      ts_local: new Date().toISOString(),
      payload,
    };

    await this.redis.xadd(topic, '*', 'data', JSON.stringify(envelope));
  }
}
