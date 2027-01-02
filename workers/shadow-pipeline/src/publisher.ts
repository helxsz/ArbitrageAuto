import { randomUUID } from 'crypto';
import type Redis from 'ioredis';
import type { BusMessage, Topic } from '@arb/shared';

export class StreamPublisher {
  private seqByKey = new Map<string, number>();
  private readonly epoch = Date.now();

  constructor(
    private readonly redis: Redis,
    private readonly producer: string,
  ) {}

  async publish(topic: Topic | string, key: string, payload: unknown): Promise<string> {
    const seq = (this.seqByKey.get(key) ?? 0) + 1;
    this.seqByKey.set(key, seq);
    const msgId = randomUUID();

    const envelope: BusMessage = {
      msg_id: msgId,
      topic: topic as Topic,
      key,
      seq,
      schema_ver: 1,
      producer: this.producer,
      epoch: this.epoch,
      correlation_id: typeof (payload as any)?.intentId === 'string'
        ? (payload as any).intentId
        : typeof (payload as any)?.intent_id === 'string'
          ? (payload as any).intent_id
          : undefined,
      ts_local: new Date().toISOString(),
      payload,
    };

    await this.redis.xadd(topic, '*', 'data', JSON.stringify(envelope));
    return msgId;
  }
}
