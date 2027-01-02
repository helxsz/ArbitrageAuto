export type AlertLevel = 'info' | 'warn' | 'critical';

export interface Alert {
  level: AlertLevel;
  service: string;
  message: string;
  dedupeKey?: string;
  ts?: number;
}

/**
 * Notifier skeleton — critical alerts must not depend solely on the bus.
 * Hook webhook / Telegram / stdout here.
 */
export class Notifier {
  private recent = new Map<string, number>();
  private readonly dedupeMs: number;

  constructor(opts: { dedupeMs?: number } = {}) {
    this.dedupeMs = opts.dedupeMs ?? 60_000;
  }

  async send(alert: Alert): Promise<boolean> {
    const key = alert.dedupeKey ?? `${alert.level}:${alert.service}:${alert.message}`;
    const now = Date.now();
    const last = this.recent.get(key);
    if (last && now - last < this.dedupeMs && alert.level !== 'critical') {
      return false;
    }
    this.recent.set(key, now);

    const line = `[${alert.level}] ${alert.service}: ${alert.message}`;
    if (alert.level === 'critical') console.error(line);
    else if (alert.level === 'warn') console.warn(line);
    else console.log(line);

    // TODO: webhook / ops channel (critical path should bypass Redis Streams)
    return true;
  }
}
