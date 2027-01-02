'use client';

import { useState } from 'react';

export function Dashboard(props: {
  apiBase: string;
  dash: any;
  queue: any;
  risk: any;
}) {
  const { apiBase, dash, queue, risk } = props;
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  async function confirm(intentId: string, decision: 'CONFIRM' | 'REJECT') {
    setBusy(intentId + decision);
    setMsg('');
    try {
      const res = await fetch(`${apiBase}/api/intents/${intentId}/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          decision,
          operator: 'web-operator',
          note: 'phase1-shadow',
        }),
      });
      const data = await res.json();
      setMsg(JSON.stringify(data));
    } catch (e: any) {
      setMsg(e?.message ?? 'request failed');
    } finally {
      setBusy(null);
    }
  }

  const counts = dash.counts ?? {};

  return (
    <div>
      <div className="grid">
        <div className="card">
          <h3>Mode</h3>
          <div className="val">{dash.mode ?? '—'}</div>
        </div>
        <div className="card">
          <h3>Intents</h3>
          <div className="val">{counts.intents ?? 0}</div>
        </div>
        <div className="card">
          <h3>Shadow records</h3>
          <div className="val">{counts.shadow_records ?? 0}</div>
        </div>
        <div className="card">
          <h3>Approve / Reject</h3>
          <div className="val">
            {counts.verdicts_approve ?? 0} / {counts.verdicts_reject ?? 0}
          </div>
        </div>
        <div className="card">
          <h3>Kill switch</h3>
          <div className="val">{risk.killswitch?.state ?? '—'}</div>
        </div>
      </div>

      {dash.error && <p className="error">Dashboard API: {dash.error}</p>}

      <div className="card" style={{ marginBottom: 20 }}>
        <h3>Venues</h3>
        <pre className="muted" style={{ margin: 0, fontSize: 12 }}>
          {JSON.stringify(risk.venues ?? {}, null, 2)}
        </pre>
      </div>

      <div className="card">
        <h3>Confirm queue (APPROVE, no manual_confirm yet)</h3>
        <p className="muted" style={{ fontSize: 12 }}>
          Phase-1: CONFIRM only writes audit in shadow — no live order.
        </p>
        <table>
          <thead>
            <tr>
              <th>Symbol</th>
              <th>Intent</th>
              <th>Valid until</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {(queue.items ?? []).length === 0 && (
              <tr>
                <td colSpan={4} className="muted">
                  Empty
                </td>
              </tr>
            )}
            {(queue.items ?? []).map((item: any) => (
              <tr key={item.intent_id}>
                <td>{item.symbol ?? '—'}</td>
                <td>
                  <code style={{ fontSize: 11 }}>{item.intent_id}</code>
                </td>
                <td className="muted">
                  {item.valid_until
                    ? new Date(item.valid_until).toISOString()
                    : '—'}
                </td>
                <td>
                  <button
                    className="ok"
                    disabled={!!busy}
                    onClick={() => confirm(item.intent_id, 'CONFIRM')}
                  >
                    Confirm
                  </button>
                  <button
                    className="bad"
                    disabled={!!busy}
                    onClick={() => confirm(item.intent_id, 'REJECT')}
                  >
                    Reject
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {msg && (
          <pre className="muted" style={{ fontSize: 11, marginTop: 12 }}>
            {msg}
          </pre>
        )}
      </div>
    </div>
  );
}
