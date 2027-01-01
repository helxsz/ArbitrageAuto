import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { loadConfig } from '@arb/config';

const config = loadConfig();
const app = new Hono();

app.get('/health', (c) => c.json({ ok: true, mode: config.mode }));

app.get('/api/mode', (c) => c.json({ mode: config.mode }));

/** Explicit switch requires token in real deployment */
app.post('/api/mode', async (c) => {
  const body = await c.req.json<{ mode?: string; token?: string }>().catch(() => ({}));
  // Skeleton: only allow reading; live switch not enabled yet
  return c.json(
    { error: 'LIVE_SWITCH_NOT_IMPLEMENTED', current: config.mode },
    501,
  );
});

app.get('/api/opportunities', (c) => {
  // Placeholder — will read from scanner / redis
  return c.json({ items: [], mode: config.mode });
});

const port = Number(process.env.PORT ?? 3001);
console.log(`[api] starting on :${port} mode=${config.mode}`);
serve({ fetch: app.fetch, port });
