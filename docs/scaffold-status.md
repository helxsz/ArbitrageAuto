# Module Scaffold Status

| Package / App | Status | Notes |
|---------------|--------|-------|
| packages/domain | ✅ | entities, state-machines, formulas |
| packages/db | ✅ | schema + 0000_initial.sql |
| packages/shared | ✅ | TOPICS, BusMessage |
| packages/messaging | ✅ | outbox + consumer |
| packages/adapters | ✅ | getSpecs/Funding/Book; place/query stub |
| packages/strategy | ✅ | FundingRateStrategy |
| packages/risk | ✅ | rules + engine |
| packages/signer | ✅ | shadow reject + verdict checks |
| packages/oms | ✅ | shadow orchestrator/executor |
| packages/order-tracker | ✅ | full tracker + smoke |
| packages/execution-gateway | ✅ | shadow short-circuit + live path stub |
| packages/account | ✅ | inventory + service skeleton |
| packages/notifier | ✅ | stdout + dedupe |
| packages/redis / config | ✅ | |
| apps/api | ✅ | dashboard endpoints |
| apps/web | ⏳ | placeholder |
| workers/* | ✅ | collector, scanner, shadow, oms, reconcile, watchdog |

Next: web UI, adapter queryByClientId/place, authenticated account pulls.
