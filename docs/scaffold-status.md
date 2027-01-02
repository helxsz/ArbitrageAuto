# Module Scaffold Status

| Package / App | Status | Notes |
|---------------|--------|-------|
| packages/domain | ✅ | entities, state-machines, formulas |
| packages/db | ✅ | schema + migration SQL |
| packages/shared | ✅ | TOPICS, BusMessage |
| packages/messaging | ✅ | outbox + consumer |
| packages/adapters | ✅ | read APIs; place/query stub |
| packages/strategy | ✅ | FundingRateStrategy |
| packages/risk | ✅ | rules + engine |
| packages/signer | ✅ | shadow + verdict checks |
| packages/oms | ✅ | shadow orchestrator |
| packages/order-tracker | ✅ | full tracker |
| packages/execution-gateway | ✅ | Redis Lua rate limit + venue gate |
| packages/account / notifier | ✅ | skeletons |
| apps/api | ✅ | dashboard + **manual confirm** |
| apps/web | ✅ | Next.js phase-1 board |
| workers/* | ✅ | collector…reconcile |

Next candidates: adapter queryByClientId, live path behind explicit flag, richer UI.
