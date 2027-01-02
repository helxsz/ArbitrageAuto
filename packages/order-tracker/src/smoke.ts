/**
 * pnpm --filter @arb/order-tracker exec tsx src/smoke.ts
 */
import { InMemoryQueryPort } from './in-memory-query-port';
import { OrderTracker } from './tracker';

async function main() {
  const port = new InMemoryQueryPort();
  const tracker = new OrderTracker(port, {
    onChange: (o, reason) =>
      console.log('change', reason, o.clientOrderId, o.status, o.phase),
  });

  const intentId = '11111111-2222-3333-4444-555555555555';
  const local = tracker.registerLocal({
    intentId,
    groupId: intentId,
    venue: 'binance',
    legIndex: 0,
    attempt: 0,
    qty: '1.0',
  });
  console.log('registered', local.clientOrderId);

  tracker.markSubmitted(local.clientOrderId, 'ex-1');
  tracker.markUnknown(local.clientOrderId, 'timeout');

  // still not on venue
  let o = await tracker.reconcile(local.clientOrderId);
  console.log('after reconcile not found', o.status, o.note);
  console.log('allowsAutoReplace', tracker.allowsAutoReplace(o.clientOrderId));

  // venue finds fill
  port.set('binance', local.clientOrderId, {
    status: 'FILLED',
    filledQty: '1.0',
    avgPx: '100',
  });
  o = await tracker.reconcile(local.clientOrderId);
  console.log('after fill reconcile', o.status, o.filledQty, o.phase);

  // new attempt id
  console.log('next', tracker.nextAttemptId(intentId, 0, 0));
  console.log('counts', tracker.countByPhase());
  console.log('OK');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
