/**
 * Watchdog — MUST run on a separate host/container.
 * Monitors core heartbeats; on loss, alert + follow reduce-only playbook.
 */
console.log('[watchdog] starting (isolated process required)');

setInterval(() => {
  // TODO: check ops.health.update freshness
  // TODO: if missing > threshold → alarm + emergency reduce plan
}, 2000);
