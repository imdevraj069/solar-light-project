import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import {
  PublicTrackMap,
  type CheckpointItem,
} from '@/features/drivers/public-track-map';

export default async function PublicTrackPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const supabase = await createClient();

  const { data } = await supabase
    .from('driver_tracking')
    .select('driver_id, vehicle_number, is_active')
    .eq('tracking_token', token)
    .maybeSingle();

  if (!data || !data.is_active) {
    notFound();
  }

  const { data: checkpoints } = await supabase
    .from('driver_checkpoints')
    .select('id, name, latitude, longitude, is_destination, is_crossed, crossed_at')
    .eq('driver_id', data.driver_id)
    .order('sequence_order', { ascending: true });

  return (
    <PublicTrackMap
      token={token}
      driverId={data.driver_id}
      vehicleNumber={data.vehicle_number}
      initialCheckpoints={(checkpoints as CheckpointItem[]) ?? []}
    />
  );
}
