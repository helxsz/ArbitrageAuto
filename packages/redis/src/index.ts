import Redis from 'ioredis';

export function createRedis(url = process.env.REDIS_URL ?? 'redis://127.0.0.1:6379') {
  return new Redis(url, {
    maxRetriesPerRequest: 3,
    enableReadyCheck: true,
  });
}

export type { Redis };
