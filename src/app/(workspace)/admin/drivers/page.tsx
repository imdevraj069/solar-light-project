import { createClient } from '@/lib/supabase/server';
import { DriversClient, type DriverRow, type DriverCheckpointRow } from '@/features/drivers/drivers-client';

export const dynamic = 'force-dynamic';

export default async function DriversPage() {
  const supabase = await createClient();

  const [{ data: tracking }, { data: profiles }, { data: checkpoints }, { data: trips }] = await Promise.all([
    supabase.from('driver_tracking').select('*').order('created_at', { ascending: false }),
    supabase.from('profiles').select('id, full_name, email, phone').eq('role', 'driver'),
    supabase.from('driver_checkpoints').select('*').order('created_at', { ascending: true }),
    supabase
      .from('trips')
      .select('id, driver_id, vehicle_number, vehicle_label, status, created_at, consignments(consignment_number)')
      .order('created_at', { ascending: false }),
  ]);

  const allTrips = (trips ?? []) as Array<{
    id: string;
    driver_id: string | null;
    vehicle_number: string | null;
    vehicle_label: string | null;
    status: string;
    created_at: string;
    consignments?: { consignment_number: string } | Array<{ consignment_number: string }> | null;
  }>;

  const rows: DriverRow[] = (tracking ?? []).map((t) => {
    const prof = profiles?.find((p) => p.id === t.driver_id);
    const dTrips = allTrips.filter((tr) => tr.driver_id === t.driver_id);
    const active = dTrips.find((tr) => tr.status === 'active' || tr.status === 'assigned') ?? null;
    const activeCons = active?.consignments;
    const consNum = Array.isArray(activeCons)
      ? activeCons[0]?.consignment_number ?? null
      : activeCons?.consignment_number ?? null;
    const completedCount = dTrips.filter((tr) => tr.status === 'completed').length;
    const tripHistory = dTrips.map((tr) => ({
      id: tr.id,
      vehicle_number: tr.vehicle_number,
      status: tr.status,
      created_at: tr.created_at,
      consignment_number: Array.isArray(tr.consignments)
        ? tr.consignments[0]?.consignment_number ?? null
        : tr.consignments?.consignment_number ?? null,
    }));
    return {
      driver_id: t.driver_id,
      vehicle_number: t.vehicle_number,
      tracking_token: t.tracking_token,
      is_active: t.is_active,
      last_latitude: t.last_latitude,
      last_longitude: t.last_longitude,
      last_updated_at: t.last_updated_at,
      temp_password: (t as { temp_password?: string | null }).temp_password ?? null,
      full_name: prof?.full_name ?? 'Driver',
      email: prof?.email ?? '—',
      phone: prof?.phone ?? null,
      active_trip_id: active?.id ?? null,
      active_trip_status: active?.status ?? null,
      active_consignment_number: consNum,
      completed_trips_count: completedCount,
      trip_history: tripHistory,
    };
  });

  return (
    <DriversClient
      drivers={rows}
      checkpoints={(checkpoints as DriverCheckpointRow[]) ?? []}
    />
  );
}
