import { z } from 'zod';

export const AppConfigSchema = z.object({
  mode: z.enum(['shadow', 'live']).default('shadow'),
  symbols: z.array(z.string()).default(['BTC', 'ETH']),
  redisUrl: z.string().default('redis://127.0.0.1:6379'),
  databaseUrl: z.string().default('postgres://localhost:5432/arb'),
  hyperliquid: z.object({
    baseUrl: z.string().default('https://api.hyperliquid.xyz'),
  }).default({}),
  binance: z.object({
    baseUrl: z.string().default('https://fapi.binance.com'),
  }).default({}),
});

export type AppConfig = z.infer<typeof AppConfigSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return AppConfigSchema.parse({
    mode: env.ARB_MODE,
    symbols: env.ARB_SYMBOLS?.split(','),
    redisUrl: env.REDIS_URL,
    databaseUrl: env.DATABASE_URL,
    hyperliquid: { baseUrl: env.HL_BASE_URL },
    binance: { baseUrl: env.BINANCE_BASE_URL },
  });
}
