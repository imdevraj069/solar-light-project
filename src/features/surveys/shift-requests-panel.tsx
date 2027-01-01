'use client';

import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, MapPin, XCircle } from 'lucide-react';
import { toast } from 'sonner';

interface ShiftRequestRow {
  id: string;
  survey_id: string;
  old_lat: number | null;
  old_lng: number | null;
  new_lat: number;
  new_lng: number;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  admin_note: string | null;
  created_at: string;
  surveys?: { pole_id?: string | null; village_name?: string | null } | null;
  profiles?: { full_name?: string | null; email?: string | null } | null;
  projects?: { name?: string | null; code?: string | null } | null;
}

export function ShiftRequestsPanel() {
  const [rows, setRows] = useState<ShiftRequestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/shift-requests', { cache: 'no-store' });
      if (!res.ok) return;
      const json = (await res.json()) as { requests?: ShiftRequestRow[] };
      setRows(json.requests ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function decide(id: string, status: 'approved' | 'rejected') {
    setBusyId(id);
    try {
      const res = await fetch('/api/admin/shift-requests', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, status, admin_note: notes[id] || null }),
      });
      if (!res.ok) {
        toast.error('Failed to update shift request');
        return;
      }
      toast.success(`Shift request ${status}`);
      await load();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="mt-8 rounded-xl border bg-white p-5 shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-base font-semibold text-zinc-900">
          <MapPin className="h-4 w-4 text-emerald-600" />
          Pole Shift Requests ({rows.length})
        </h2>
        <button
          onClick={() => void load()}
          className="rounded-lg border px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
        >
          Refresh
        </button>
      </div>

      {loading ? (
        <p className="text-xs text-zinc-500">Loading shift requests...</p>
      ) : rows.length === 0 ? (
        <p className="text-xs text-zinc-500">No pole shifting requests yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b bg-zinc-50 text-zinc-600">
              <tr>
                <th className="px-3 py-2">Pole / Village</th>
                <th className="px-3 py-2">Agent</th>
                <th className="px-3 py-2">New Coordinates</th>
                <th className="px-3 py-2">Reason</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Admin Note &amp; Action</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="px-3 py-2 font-medium">
                    {r.surveys?.pole_id || '—'} · {r.surveys?.village_name || '—'}
                  </td>
                  <td className="px-3 py-2 text-zinc-600">{r.profiles?.full_name || r.profiles?.email || '—'}</td>
                  <td className="px-3 py-2 font-mono">{r.new_lat.toFixed(5)}, {r.new_lng.toFixed(5)}</td>
                  <td className="px-3 py-2 text-zinc-700">{r.reason}</td>
                  <td className="px-3 py-2">
                    <span className={`rounded-full px-2 py-0.5 font-medium ${
                      r.status === 'approved' ? 'bg-green-100 text-green-800' :
                      r.status === 'rejected' ? 'bg-red-100 text-red-800' :
                      'bg-amber-100 text-amber-800'
                    }`}>
                      {r.status}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    {r.status === 'pending' ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <input
                          type="text"
                          placeholder="Admin note..."
                          value={notes[r.id] || ''}
                          onChange={(e) => setNotes((prev) => ({ ...prev, [r.id]: e.target.value }))}
                          className="w-36 rounded border px-2 py-1 text-xs"
                        />
                        <button
                          disabled={busyId === r.id}
                          onClick={() => void decide(r.id, 'approved')}
                          className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2 py-1 font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                        </button>
                        <button
                          disabled={busyId === r.id}
                          onClick={() => void decide(r.id, 'rejected')}
                          className="inline-flex items-center gap-1 rounded bg-red-600 px-2 py-1 font-medium text-white hover:bg-red-700 disabled:opacity-50"
                        >
                          <XCircle className="h-3.5 w-3.5" /> Reject
                        </button>
                      </div>
                    ) : (
                      <span className="text-zinc-500">{r.admin_note || '—'}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
