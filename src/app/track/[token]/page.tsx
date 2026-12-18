import { notFound } from 'next/navigation';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  PublicTrackMap,
  type CheckpointItem,
} from '@/features/drivers/public-track-map';

export const dynamic = 'force-dynamic';

export default async function PublicTrackPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const admin = createAdminClient();

  const { data } = await admin
    .from('driver_tracking')
    .select('driver_id, vehicle_number, is_active')
    .eq('tracking_token', token)
    .maybeSingle();

  if (!data || !data.is_active) {
    notFound();
  }

  const [{ data: checkpoints }, { data: activeTrip }] = await Promise.all([
    admin
      .from('driver_checkpoints')
      .select('id, name, latitude, longitude, is_origin, is_destination, is_crossed, crossed_at')
      .eq('driver_id', data.driver_id)
      .order('sequence_order', { ascending: true }),
    admin
      .from('trips')
      .select('id, vehicle_number')
      .eq('driver_id', data.driver_id)
      .in('status', ['active', 'assigned', 'completed'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  return (
    <PublicTrackMap
      token={token}
      driverId={data.driver_id}
      vehicleNumber={activeTrip?.vehicle_number ?? data.vehicle_number}
      initialCheckpoints={(checkpoints as CheckpointItem[]) ?? []}
      tripId={activeTrip?.id}
    />
  );
}
