'use server';

import { revalidatePath } from 'next/cache';
import { requireAdmin } from '@/lib/auth/dal';
import { createClient } from '@/lib/supabase/server';

export async function createSupplyPackageAction(formData: {
  project_id: string;
  trader_org_id: string;
  vendor_org_id: string;
}) {
  const session = await requireAdmin();
  const supabase = await createClient();

  const { data, error } = await supabase
    .from('supply_packages')
    .insert({
      project_id: formData.project_id,
      trader_org_id: formData.trader_org_id,
      vendor_org_id: formData.vendor_org_id,
      status: 'active',
    })
    .select()
    .single();

  if (error) return { error: error.message };

  await supabase.from('audit_logs').insert({
    actor_id: session.userId,
    action: 'CREATE_SUPPLY_PACKAGE',
    entity_type: 'supply_packages',
    entity_id: data.id,
  });

  revalidatePath('/admin/consignments');
  return { data };
}

export async function createConsignmentAction(formData: {
  supply_package_id: string;
  consignment_number: string;
  vehicle_number?: string;
  eway_bill_no?: string;
}) {
  const session = await requireAdmin();
  const supabase = await createClient();

  const { data, error } = await supabase
    .from('consignments')
    .insert({
      supply_package_id: formData.supply_package_id,
      consignment_number: formData.consignment_number.trim(),
      vehicle_number: formData.vehicle_number?.trim() || null,
      eway_bill_no: formData.eway_bill_no?.trim() || null,
      status: 'submitted',
    })
    .select()
    .single();

  if (error) return { error: error.message };

  await supabase.from('audit_logs').insert({
    actor_id: session.userId,
    action: 'CREATE_CONSIGNMENT',
    entity_type: 'consignments',
    entity_id: data.id,
  });

  revalidatePath('/admin/consignments');
  return { data };
}

export async function updateConsignmentStatusAction(
  consignmentId: string,
  status: 'cleared' | 'in_transit' | 'received' | 'disputed'
) {
  const session = await requireAdmin();
  const supabase = await createClient();

  const { error } = await supabase
    .from('consignments')
    .update({ status })
    .eq('id', consignmentId);

  if (error) return { error: error.message };

  await supabase.from('audit_logs').insert({
    actor_id: session.userId,
    action: 'UPDATE_CONSIGNMENT_STATUS',
    entity_type: 'consignments',
    entity_id: consignmentId,
    metadata: { status },
  });

  revalidatePath('/admin/consignments');
  return { success: true };
}

export interface VerifiedChecklistItem {
  key: string;
  label: string;
  drive_file_id: string;
  image_url: string;
  uploaded_by?: string | null;
  uploaded_at?: string | null;
  admin_checked: boolean;
  admin_note?: string;
}

export async function approveConsignmentDispatchAction(formData: {
  consignmentId: string;
  driverId?: string;
  vehicleNumber?: string;
  driverOverrides?: Record<string, string>;
  originName?: string;
  originLat?: number;
  originLng?: number;
  destinationName?: string;
  destinationLat?: number;
  destinationLng?: number;
  idempotencyKey?: string;
  verifiedChecklist?: VerifiedChecklistItem[];
}) {
  const session = await requireAdmin();
  const supabase = await createClient();

  // Read project-specific checklist config dynamically (default: [] — blank & NOT mandatory)
  const { data: consMeta } = await supabase
    .from('consignments')
    .select('supply_packages(projects(dispatch_checklist_config, warehouse_name, warehouse_latitude, warehouse_longitude))')
    .eq('id', formData.consignmentId)
    .maybeSingle();

  const metaProj = (consMeta as {
    supply_packages?: {
      projects?: {
        dispatch_checklist_config?: Array<{ key: string; label: string; required?: boolean }> | null;
        warehouse_name?: string | null;
        warehouse_latitude?: number | null;
        warehouse_longitude?: number | null;
      } | null;
    } | null;
  } | null)?.supply_packages?.projects;

  const projectConfig = Array.isArray(metaProj?.dispatch_checklist_config)
    ? metaProj!.dispatch_checklist_config!
    : [];
  const requiredKeys = projectConfig.filter((i) => i.required === true).map((i) => i.key);

  const checklist = formData.verifiedChecklist ?? [];
  const missingOrUnchecked = requiredKeys.filter((k) => {
    const row = checklist.find((c) => c.key === k);
    return !row || !row.drive_file_id || row.admin_checked !== true;
  });
  if (missingOrUnchecked.length > 0) {
    return {
      error: `Mandatory project checklist photos must be uploaded by the Trader and checked by Admin before approving (${missingOrUnchecked.length} pending).`,
    };
  }

  const now = new Date().toISOString();
  const { error: clErr } = await supabase
    .from('consignments')
    .update({
      dispatch_checklist: checklist,
      admin_verified_by: session.userId,
      admin_verified_at: now,
    })
    .eq('id', formData.consignmentId);

  if (clErr) return { error: `Failed to save checklist verification: ${clErr.message}` };

  await supabase.from('audit_logs').insert({
    actor_id: session.userId,
    action: 'ADMIN_VERIFY_DISPATCH_CHECKLIST',
    entity_type: 'consignments',
    entity_id: formData.consignmentId,
    metadata: { checklist },
  });

  let autoDestName = formData.destinationName ?? null;
  let autoDestLat = formData.destinationLat ?? null;
  let autoDestLng = formData.destinationLng ?? null;

  if ((autoDestLat == null || autoDestLng == null) && metaProj?.warehouse_latitude != null && metaProj?.warehouse_longitude != null) {
    autoDestName = autoDestName ?? metaProj.warehouse_name ?? 'Project Warehouse';
    autoDestLat = metaProj.warehouse_latitude;
    autoDestLng = metaProj.warehouse_longitude;
  }

  const { data: tripId, error } = await supabase.rpc('approve_consignment_dispatch', {
    p_consignment_id: formData.consignmentId,
    p_driver_id: formData.driverId ?? null,
    p_vehicle_number: formData.vehicleNumber ?? null,
    p_origin_name: formData.originName ?? 'Dispatch Warehouse',
    p_origin_lat: formData.originLat ?? null,
    p_origin_lng: formData.originLng ?? null,
    p_dest_name: autoDestName ?? 'Project Site',
    p_dest_lat: autoDestLat,
    p_dest_lng: autoDestLng,
    p_idempotency_key: formData.idempotencyKey ?? null,
    p_driver_overrides: formData.driverOverrides ?? {},
  });

  if (error) return { error: error.message };

  revalidatePath('/admin/consignments');
  revalidatePath('/admin/drivers');
  return { tripId };
}
