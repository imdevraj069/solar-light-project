import { createClient } from '@/lib/supabase/server';
import { ConsignmentsClient } from '@/features/consignments/consignments-client';

export default async function ConsignmentsPage() {
  const supabase = await createClient();
  const [
    { data: packages },
    { data: consignments },
    { data: projects },
    { data: orgs },
    { data: driverRoles },
  ] = await Promise.all([
    supabase
      .from('supply_packages')
      .select('id, status, projects(name, code), trader:organizations!supply_packages_trader_org_id_fkey(name), vendor:organizations!supply_packages_vendor_org_id_fkey(name)')
      .order('created_at', { ascending: false }),
    supabase
      .from('consignments')
      .select('*, consignment_items(*), trips(*, trip_item_allocations(*, consignment_items(item_name, unit))), loading_tasks(*), eway_bill_documents(*), discrepancies(*)')
      .order('created_at', { ascending: false }),
    supabase.from('projects').select('id, name, code').order('name'),
    supabase.from('organizations').select('id, name, type').eq('status', 'active').order('name'),
    supabase.from('user_roles').select('user_id, profiles(full_name, email)').eq('role', 'driver').eq('status', 'active'),
  ]);

  const projectOpts = (projects ?? []).map((p) => ({ id: p.id, label: `${p.name} (${p.code ?? ''})` }));
  const traderOpts = (orgs ?? []).filter((o) => o.type === 'trader').map((o) => ({ id: o.id, label: o.name }));
  const vendorOpts = (orgs ?? []).filter((o) => o.type === 'vendor').map((o) => ({ id: o.id, label: o.name }));
  const driverOpts = (driverRoles ?? []).map((d) => {
    const prof = d.profiles as unknown as { full_name: string | null; email: string | null } | null;
    return { id: d.user_id, label: prof?.full_name || prof?.email || d.user_id };
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Procurement &amp; Consignments
        </h1>
        <p className="text-sm text-slate-500">
          Supply packages, item-wise dispatch verification, and trip oversight.
        </p>
      </div>
      <ConsignmentsClient
        packages={(packages ?? []) as unknown as Parameters<typeof ConsignmentsClient>[0]['packages']}
        consignments={(consignments ?? []) as unknown as Parameters<typeof ConsignmentsClient>[0]['consignments']}
        projects={projectOpts}
        traders={traderOpts}
        vendors={vendorOpts}
        drivers={driverOpts}
      />
    </div>
  );
}
