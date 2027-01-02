import { AdapterError } from './base';

export async function httpJson<T>(
  url: string,
  init?: RequestInit & { timeoutMs?: number },
): Promise<T> {
  const { timeoutMs = 8_000, ...rest } = init ?? {};
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      ...rest,
      signal: ctrl.signal,
      headers: {
        Accept: 'application/json',
        ...(rest.headers ?? {}),
      },
    });

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      const kind =
        res.status >= 500 || res.status === 429 ? 'retryable' : 'fatal';
      throw new AdapterError(
        `HTTP ${res.status} ${url}: ${body.slice(0, 200)}`,
        kind,
      );
    }

    return (await res.json()) as T;
  } catch (err: any) {
    if (err instanceof AdapterError) throw err;
    if (err?.name === 'AbortError') {
      throw new AdapterError(`timeout ${url}`, 'unknown', err);
    }
    throw new AdapterError(String(err?.message ?? err), 'retryable', err);
  } finally {
    clearTimeout(timer);
  }
}
