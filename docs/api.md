# API (Hono) — Phase-1 Dashboard Backend

Base: `http://localhost:3001`

## Endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | `/health` | Liveness + redis ping |
| GET | `/api/mode` | shadow \| live |
| POST | `/api/mode` | live switch (501 until enabled) |
| GET | `/api/opportunities?limit=` | Latest from Redis stream |
| GET | `/api/shadow-records?symbol=&limit=` | Postgres shadow records |
| GET | `/api/intents` | Recent intents |
| GET | `/api/intents/:intentId` | Intent + verdicts + shadow |
| GET | `/api/risk/state` | Kill switch + venue status |
| GET | `/api/risk/verdicts` | Recent verdicts |
| GET | `/api/risk/reservations` | Active exposure holds |
| GET | `/api/positions` | Position groups + net delta |
| GET | `/api/dashboard` | Aggregate counts + recent shadow |

## Run

```bash
DATABASE_URL=postgres://... REDIS_URL=redis://... pnpm --filter @arb/api dev
```

## Phase-1 board mapping

| Board section | Endpoint |
|---------------|----------|
| Opportunity list + exit/payback | `/api/opportunities` |
| Positions + net Delta | `/api/positions` |
| Risk metrics | `/api/risk/state`, `/api/dashboard` |
| Manual confirm / shadow history | `/api/shadow-records`, `/api/intents/:id` |
