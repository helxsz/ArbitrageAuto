/**
 * Scanner worker skeleton.
 * Reads funding snapshots, applies §13.2 filters, emits strategy.opportunity.event.
 */
import { loadConfig } from '@arb/config';
import { netHourlyRate, paybackHours, breakevenEntry } from '@arb/domain';

const config = loadConfig();
console.log('[scanner] starting', { symbols: config.symbols });

// TODO: subscribe md.funding.update, compute Opportunity, publish
void netHourlyRate;
void paybackHours;
void breakevenEntry;
