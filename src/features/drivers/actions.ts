'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireAdmin } from '@/lib/auth/dal';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';

const createDriverSchema = z.object({
  name: z.string().min(2, 'Name is required'),
  email: z.string().email('Valid email is required'),
  phone: z.string().optional(),
  vehicle_number: z.string().optional(),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

export async function createDriverAction(formData: {
  name: string;
  email: string;
  phone?: string;
  vehicle_number?: string;
  password: string;
}) {
  const session = await requireAdmin();
  const parsed = createDriverSchema.safeParse(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Invalid driver data' };
  }

  let adminClient;
  try {
    adminClient = createAdminClient();
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? err.message
          : 'Service role key not configured on server',
    };
  }

  const { data: authData, error: authError } =
    await adminClient.auth.admin.createUser({
      email: parsed.data.email.trim(),
      password: parsed.data.password,
      email_confirm: true,
      user_metadata: { name: parsed.data.name.trim() },
    });

  if (authError || !authData.user) {
    return { error: authError?.message ?? 'Failed to create driver auth user' };
  }

  const userId = authData.user.id;
  const supabase = await createClient();

  const { error: profileError } = await supabase.from('profiles').upsert({
    id: userId,
    full_name: parsed.data.name.trim(),
    email: parsed.data.email.trim(),
    phone: parsed.data.phone?.trim() || null,
    role: 'driver',
    is_active: true,
    status: 'active',
  });

  if (profileError) {
    await adminClient.auth.admin.deleteUser(userId);
    return { error: profileError.message };
  }

  const { error: roleError } = await supabase.from('user_roles').upsert({
    user_id: userId,
    role: 'driver',
    status: 'active',
  });

  if (roleError) {
    await adminClient.auth.admin.deleteUser(userId);
    return { error: roleError.message };
  }

  const { error: trackError } = await supabase.from('driver_tracking').upsert({
    driver_id: userId,
    vehicle_number: parsed.data.vehicle_number?.trim() || null,
    is_active: true,
    temp_password: parsed.data.password,
  });

  if (trackError) {
    await adminClient.auth.admin.deleteUser(userId);
    return { error: trackError.message };
  }

  await supabase.from('audit_logs').insert({
    actor_id: session.userId,
    action: 'CREATE_DRIVER',
    entity_type: 'profile',
    entity_id: userId,
    metadata: {
      email: parsed.data.email.trim(),
      vehicle_number: parsed.data.vehicle_number?.trim() || null,
    },
  });

  revalidatePath('/admin/drivers');
  return { success: true };
}


export async function changeDriverPasswordAction(
  driverId: string,
  newPassword: string
) {
  const session = await requireAdmin();
  if (!newPassword || newPassword.length < 6) {
    return { error: 'Password must be at least 6 characters' };
  }
  const adminClient = createAdminClient();
  const { error } = await adminClient.auth.admin.updateUserById(driverId, {
    password: newPassword,
  });
  if (error) return { error: error.message };

  const supabase = await createClient();
  await supabase
    .from('driver_tracking')
    .update({ temp_password: newPassword })
    .eq('driver_id', driverId);

  await supabase.from('audit_logs').insert({
    actor_id: session.userId,
    action: 'CHANGE_DRIVER_PASSWORD',
    entity_type: 'profile',
    entity_id: driverId,
    metadata: {},
  });

  revalidatePath('/admin/drivers');
  return { success: true };
}

export async function toggleDriverTrackingAction(
  driverId: string,
  isActive: boolean
) {
  const session = await requireAdmin();
  const supabase = await createClient();

  const { error } = await supabase
    .from('driver_tracking')
    .update({ is_active: isActive })
    .eq('driver_id', driverId);

  if (error) return { error: error.message };

  await supabase.from('audit_logs').insert({
    actor_id: session.userId,
    action: 'TOGGLE_DRIVER_TRACKING',
    entity_type: 'driver_tracking',
    entity_id: driverId,
    metadata: { is_active: isActive },
  });

  revalidatePath('/admin/drivers');
  return { success: true };
}


export async function addCheckpointAction(formData: {
  driver_id: string;
  trip_id?: string | null;
  name: string;
  latitude: number;
  longitude: number;
  sequence_order?: number;
  is_origin: boolean;
  is_destination: boolean;
  branch_group?: string | null;
}) {
  const session = await requireAdmin();
  const supabase = await createClient();

  let targetTripId = formData.trip_id ?? null;
  if (!targetTripId) {
    // Fallback: auto-link to the driver's latest assigned or active trip
    const { data: activeTrip } = await supabase
      .from('trips')
      .select('id')
      .eq('driver_id', formData.driver_id)
      .in('status', ['active', 'assigned'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    targetTripId = activeTrip?.id ?? null;
  }

  const trimmedName = formData.name.trim();
  const branchGroup = formData.is_origin || formData.is_destination ? null : (formData.branch_group || null);

  const { error } = await supabase.from('driver_checkpoints').insert({
    driver_id: formData.driver_id,
    trip_id: targetTripId,
    name: trimmedName,
    latitude: formData.latitude,
    longitude: formData.longitude,
    sequence_order: formData.sequence_order ?? 1,
    is_origin: formData.is_origin,
    is_destination: formData.is_destination,
    branch_group: branchGroup,
  });

  if (error) return { error: error.message };

  // Keep trip origin/destination display names synced with latest route points
  if (targetTripId && (formData.is_origin || formData.is_destination)) {
    await supabase
      .from('trips')
      .update(formData.is_origin ? { origin_name: trimmedName } : { destination_name: trimmedName })
      .eq('id', targetTripId);
  }

  await supabase.from('audit_logs').insert({
    actor_id: session.userId,
    action: 'ADD_DRIVER_CHECKPOINT',
    entity_type: 'driver_checkpoints',
    entity_id: formData.driver_id,
    metadata: { name: trimmedName, trip_id: targetTripId, is_destination: formData.is_destination, branch_group: branchGroup },
  });

  revalidatePath('/admin/drivers');
  return { success: true };
}


export async function deleteCheckpointAction(checkpointId: string) {
  const session = await requireAdmin();
  const supabase = await createClient();

  const { error } = await supabase
    .from('driver_checkpoints')
    .delete()
    .eq('id', checkpointId);

  if (error) return { error: error.message };

  await supabase.from('audit_logs').insert({
    actor_id: session.userId,
    action: 'DELETE_DRIVER_CHECKPOINT',
    entity_type: 'driver_checkpoints',
    entity_id: checkpointId,
  });

  revalidatePath('/admin/drivers');
  return { success: true };
}


export async function updateCheckpointAction(formData: {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  sequence_order: number;
  is_origin: boolean;
  is_destination: boolean;
  branch_group?: string | null;
}) {
  const session = await requireAdmin();
  const supabase = await createClient();

  const trimmedName = formData.name.trim();
  const branchGroup = formData.is_origin || formData.is_destination ? null : (formData.branch_group || null);

  const { data: updated, error } = await supabase
    .from('driver_checkpoints')
    .update({
      name: trimmedName,
      latitude: formData.latitude,
      longitude: formData.longitude,
      sequence_order: formData.sequence_order,
      is_origin: formData.is_origin,
      is_destination: formData.is_destination,
      branch_group: branchGroup,
    })
    .eq('id', formData.id)
    .select('trip_id')
    .maybeSingle();

  if (error) return { error: error.message };

  if (updated?.trip_id && (formData.is_origin || formData.is_destination)) {
    await supabase
      .from('trips')
      .update(formData.is_origin ? { origin_name: trimmedName } : { destination_name: trimmedName })
      .eq('id', updated.trip_id);
  }

  await supabase.from('audit_logs').insert({
    actor_id: session.userId,
    action: 'UPDATE_DRIVER_CHECKPOINT',
    entity_type: 'driver_checkpoints',
    entity_id: formData.id,
    metadata: { name: trimmedName, sequence_order: formData.sequence_order, branch_group: branchGroup },
  });

  revalidatePath('/admin/drivers');
  return { success: true };
}


export async function abortTripAndReplaceAction(formData: {
  tripId: string;
  reason: string;
  newDriverId?: string;
  newVehicleNumber?: string;
}) {
  await requireAdmin();
  const supabase = await createClient();

  const { data: replacementTripId, error } = await supabase.rpc('abort_trip_and_replace', {
    p_trip_id: formData.tripId,
    p_reason: formData.reason.trim(),
    p_new_driver_id: formData.newDriverId ?? null,
    p_new_vehicle_number: formData.newVehicleNumber?.trim() || null,
  });

  if (error) return { error: error.message };

  revalidatePath('/admin/drivers');
  revalidatePath('/admin/consignments');
  return { replacementTripId };
}