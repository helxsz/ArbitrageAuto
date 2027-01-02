import { Dashboard } from '@/components/Dashboard';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? 'http://localhost:3001';

async function getDashboard() {
  try {
    const res = await fetch(`${API_BASE}/api/dashboard`, {
      next: { revalidate: 5 },
    });
    if (!res.ok) throw new Error(String(res.status));
    return await res.json();
  } catch (e: any) {
    return { error: e?.message ?? 'fetch failed', mode: 'unknown', counts: {} };
  }
}

async function getConfirmQueue() {
  try {
    const res = await fetch(`${API_BASE}/api/confirm-queue`, {
      next: { revalidate: 5 },
    });
    if (!res.ok) throw new Error(String(res.status));
    return await res.json();
  } catch {
    return { items: [] };
  }
}

async function getRisk() {
  try {
    const res = await fetch(`${API_BASE}/api/risk/state`, {
      next: { revalidate: 5 },
    });
    if (!res.ok) throw new Error(String(res.status));
    return await res.json();
  } catch {
    return { killswitch: { state: '?' }, venues: {} };
  }
}

export default async function Page() {
  const [dash, queue, risk] = await Promise.all([
    getDashboard(),
    getConfirmQueue(),
    getRisk(),
  ]);

  return (
    <Dashboard
      apiBase={API_BASE}
      dash={dash}
      queue={queue}
      risk={risk}
    />
  );
}
