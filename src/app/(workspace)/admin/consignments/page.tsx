import { createClient } from '@/lib/supabase/server';
import { Package } from 'lucide-react';

export default async function ConsignmentsPage() {
  const supabase = await createClient();
  const [{ data: packages }, { data: consignments }] = await Promise.all([
    supabase.from('supply_packages').select('*').order('created_at', { ascending: false }),
    supabase.from('consignments').select('*').order('created_at', { ascending: false }),
  ]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Procurement & Consignments
        </h1>
        <p className="text-sm text-slate-500">
          Supply packages and dispatch consignments across Trader and Vendor organizations.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center gap-2 font-semibold text-slate-900 mb-3">
            <Package className="h-5 w-5 text-amber-600" />
            <h2>Supply Packages ({packages?.length ?? 0})</h2>
          </div>
          {!packages || packages.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              No supply packages created yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {packages.map((p) => (
                <div key={p.id} className="py-2.5 flex justify-between">
                  <span className="font-mono text-slate-700">{p.id.slice(0, 8)}</span>
                  <span className="capitalize text-emerald-700 font-medium">{p.status}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="font-semibold text-slate-900 mb-3">
            Consignments ({consignments?.length ?? 0})
          </h2>
          {!consignments || consignments.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              No consignments dispatched yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {consignments.map((c) => (
                <div key={c.id} className="py-2.5 flex justify-between">
                  <span className="font-medium text-slate-900">{c.consignment_number}</span>
                  <span className="capitalize text-slate-600">{c.status}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
