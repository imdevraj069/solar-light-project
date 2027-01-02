import { createClient } from '@/lib/supabase/server';
import { ShieldAlert } from 'lucide-react';
import type { AuditLog } from '@/types/database';

export const dynamic = 'force-dynamic';

export default async function SettingsAuditPage() {
  const supabase = await createClient();

  const { data: logs } = await supabase
    .from('audit_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(50);

  const auditLogs = (logs as AuditLog[]) ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Settings & Audit Logs</h1>
        <p className="text-sm text-slate-500">
          Administrative activity trail and system configuration.
        </p>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex items-center gap-2 text-slate-900 font-semibold mb-4">
          <ShieldAlert className="h-5 w-5 text-amber-400" />
          <h2>Recent Audit Events ({auditLogs.length})</h2>
        </div>

        {auditLogs.length === 0 ? (
          <p className="text-sm text-slate-500 py-6 text-center">
            No audit events recorded yet.
          </p>
        ) : (
          <div className="divide-y divide-slate-200">
            {auditLogs.map((log) => (
              <div
                key={log.id}
                className="py-3 flex items-center justify-between text-xs"
              >
                <div>
                  <span className="font-mono font-semibold text-amber-400">
                    {log.action}
                  </span>{' '}
                  <span className="text-slate-500">
                    on {log.entity_type} ({log.entity_id ?? '—'})
                  </span>
                </div>
                <span className="text-slate-500">
                  {new Date(log.created_at).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
