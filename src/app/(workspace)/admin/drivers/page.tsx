import { createClient } from '@/lib/supabase/server';
import { DriversClient, type DriverRow, type DriverCheckpointRow } from '@/features/drivers/drivers-client';

export default async function DriversPage() {
  const supabase = await createClient();

  const [{ data: tracking }, { data: profiles }, { data: checkpoints }] = await Promise.all([
    supabase.from('driver_tracking').select('*').order('created_at', { ascending: false }),
    supabase.from('profiles').select('id, full_name, email, phone').eq('role', 'driver'),
    supabase.from('driver_checkpoints').select('*').order('created_at', { ascending: true }),
  ]);

  const rows: DriverRow[] = (tracking ?? []).map((t) => {
    const prof = profiles?.find((p) => p.id === t.driver_id);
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
    };
  });

  return (
    <DriversClient
      drivers={rows}
      checkpoints={(checkpoints as DriverCheckpointRow[]) ?? []}
    />
  );
}
