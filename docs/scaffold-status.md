# Module Scaffold Status

| Package / App | Status | Notes |
|---------------|--------|-------|
| packages/domain | ✅ entities + state-machines + formulas | |
| packages/db | ✅ schema + outbox + processed_messages | |
| packages/shared | ✅ TOPICS + BusMessage | |
| packages/messaging | ✅ OutboxPublisher + PartitionedConsumer | |
| packages/adapters | ✅ interface + HL/Binance stubs | read methods TODO |
| packages/strategy | ✅ FundingRateStrategy skeleton | |
| packages/risk | ✅ rules + RiskEngine | reservation TX TODO |
| packages/signer | ✅ SignRequest/Result + stub service | isolated deploy |
| packages/redis | ✅ createRedis helper | |
| packages/config | ✅ zod AppConfig | default shadow |
| apps/api | ✅ Hono health + mode + opportunities | |
| apps/web | ✅ placeholder README | Next.js later |
| workers/collector | ✅ stub | |
| workers/scanner | ✅ stub | |
| workers/watchdog | ✅ stub | must isolate |

Next implementation priority: adapters read-only (getFunding/getBook/getSpecs) → scanner loop → shadow intent path.
