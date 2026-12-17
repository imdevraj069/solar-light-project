import { createServerClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { TrackingContext } from './types';

export async function authorizeTrackingSubject(
  supabase: SupabaseClient,
  userId: string,
  subjectType: string,
  subjectId: string,
  mode: 'publish' | 'subscribe'
): Promise<{ authorized: boolean; context?: TrackingContext; reason?: string }> {
  if (subjectType !== 'trip') {
    return { authorized: false, reason: `Unsupported tracking subject: ${subjectType}` };
  }

  const { data: trip, error } = await supabase
    .from('trips')
    .select(
      'id, driver_id, status, consignment_id, consignments(supply_package_id, supply_packages(project_id, trader_org_id, vendor_org_id, projects(tracking_interval_seconds)))'
    )
    .eq('id', subjectId)
    .maybeSingle();

  if (error || !trip) {
    return { authorized: false, reason: 'Trip not found or access denied' };
  }

  if (mode === 'publish') {
    if (trip.driver_id !== userId) {
      return { authorized: false, reason: 'Forbidden: Only assigned driver may publish GPS' };
    }
    if (!['assigned', 'active'].includes(trip.status)) {
      return { authorized: false, reason: `Trip is ${trip.status}; publishing stopped` };
    }
  }

  const consignment = trip.consignments as unknown as Record<string, unknown> | null;
  const pkg = (consignment?.supply_packages as Record<string, unknown> | null) ?? null;
  const proj = (pkg?.projects as Record<string, unknown> | null) ?? null;
  const intervalSeconds = Number(proj?.tracking_interval_seconds ?? 50);

  return {
    authorized: true,
    context: {
      appId: 'solar_street_management',
      projectId: (pkg?.project_id as string) ?? null,
      subjectType: 'trip',
      subjectId: trip.id as string,
      assignedUserId: trip.driver_id as string,
      status: trip.status as TrackingContext['status'],
      policy: {
        intervalSeconds: intervalSeconds > 0 ? intervalSeconds : 50,
        retentionDays: 30,
      },
    },
  };
}

export function createBearerSupabaseClient(bearerToken: string) {
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: { getAll: () => [], setAll: () => {} },
      global: {
        headers: {
          Authorization: `Bearer ${bearerToken}`,
        },
      },
    }
  );
}
