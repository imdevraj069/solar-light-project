'use client';

import { useState, useMemo, useEffect } from 'react';
import { Package, Truck, CheckCircle2, AlertTriangle, Plus, ExternalLink, Search, FileText, Video, ClipboardCheck } from 'lucide-react';
import {
  createSupplyPackageAction,
  approveConsignmentDispatchAction,
  type VerifiedChecklistItem,
} from './actions';
import { abortTripAndReplaceAction } from '../drivers/actions';

import type { ProjectChecklistItem } from '@/types/database';

interface OptionItem { id: string; label: string; }
interface PackageRow {
  id: string;
  status: string;
  projects?: { name: string; code: string; dispatch_checklist_config?: ProjectChecklistItem[] | null } | null;
  trader?: { name: string } | null;
  vendor?: { name: string } | null;
}
interface TripAllocRow {
  id: string;
  consignment_item_id: string;
  allocated_qty: number;
  loaded_qty: number;
  consignment_items?: { item_name: string; unit: string } | null;
}
interface TripDetailRow {
  id: string;
  shipment_number?: number | null;
  status: string;
  vehicle_label?: string | null;
  vehicle_number: string;
  vehicle_type?: string | null;
  capacity_tons?: number | null;
  vehicle_photo_drive_id?: string | null;
  external_tracking_provider?: string | null;
  external_tracking_url?: string | null;
  driver_id: string | null;
  driver_dl_no?: string | null;
  driver_dl_expiry?: string | null;
  driver_dl_photo_drive_id?: string | null;
  driver_photo_drive_id?: string | null;
  loading_video_drive_id?: string | null;
  loading_remarks?: string | null;
  origin_name?: string | null;
  origin_lat?: number | null;
  origin_lng?: number | null;
  destination_name?: string | null;
  destination_lat?: number | null;
  destination_lng?: number | null;
  started_at?: string | null;
  tracking_token?: string | null;
  trip_item_allocations?: TripAllocRow[];
}
interface LoadingTaskDetailRow {
  id: string;
  trip_id: string | null;
  title: string;
  status: string;
  loaded_qty?: number | null;
  drive_file_id: string | null;
  remarks: string | null;
}
interface EwayDocRow {
  id: string;
  trip_id: string | null;
  document_number: string | null;
  drive_file_id: string;
  file_name: string;
}
interface ConsignmentRow {
  id: string;
  supply_package_id?: string | null;
  consignment_number: string;
  driver_id?: string | null;
  vehicle_number: string | null;
  eway_bill_no: string | null;
  eway_bill_drive_id: string | null;
  loading_video_drive_id: string | null;
  status: string;
  admin_verified_at?: string | null;
  draft_payload?: { ewayBill?: { fromState?: string; toState?: string } } | null;
  dispatch_checklist?: VerifiedChecklistItem[] | null;
  consignment_items?: { id: string; item_name: string; requested_qty: number; loaded_qty: number; received_qty: number }[];
  trips?: TripDetailRow[];
  loading_tasks?: LoadingTaskDetailRow[];
  eway_bill_documents?: EwayDocRow[];
  discrepancies?: { id: string; item_name: string; shortage_qty: number; damage_qty: number; status: string }[];
}

export function ConsignmentsClient({
  packages,
  consignments,
  projects,
  traders,
  vendors,
  drivers,
}: {
  packages: PackageRow[];
  consignments: ConsignmentRow[];
  projects: OptionItem[];
  traders: OptionItem[];
  vendors: OptionItem[];
  drivers: OptionItem[];
}) {
  const [projId, setProjId] = useState(projects[0]?.id ?? '');
  const [traderId, setTraderId] = useState(traders[0]?.id ?? '');
  const [vendorId, setVendorId] = useState(vendors[0]?.id ?? '');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showCreatePkg, setShowCreatePkg] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  // Dispatch approval modal state
  const [inspectTarget, setInspectTarget] = useState<ConsignmentRow | null>(null);
  const [driverId, setDriverId] = useState(drivers[0]?.id ?? '');
  const [vehicleNo, setVehicleNo] = useState('');
  const [driverOverrides, setDriverOverrides] = useState<Record<string, string>>({});
  const [adminChecks, setAdminChecks] = useState<Record<string, { checked: boolean; note: string }>>({});

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setInspectTarget(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const kpis = useMemo(() => {
    const pending = consignments.filter((c) => ['submitted', 'resubmission_requested'].includes(c.status)).length;
    const inTransit = consignments.filter((c) => (c.trips ?? []).some((t) => ['assigned', 'active'].includes(t.status))).length;
    const cleared = consignments.filter((c) => ['cleared', 'dispatched', 'delivered'].includes(c.status)).length;
    const discrepancies = consignments.reduce((acc, c) => acc + (c.discrepancies?.length ?? 0), 0);
    return { total: consignments.length, pending, inTransit, cleared, discrepancies };
  }, [consignments]);

  const filteredConsignments = useMemo(() => {
    return consignments.filter((c) => {
      if (statusFilter === 'pending' && !['submitted', 'resubmission_requested'].includes(c.status)) return false;
      if (statusFilter === 'in_transit' && !(c.trips ?? []).some((t) => ['assigned', 'active'].includes(t.status))) return false;
      if (statusFilter === 'cleared' && !['cleared', 'dispatched', 'delivered'].includes(c.status)) return false;
      if (statusFilter === 'discrepancy' && (c.discrepancies?.length ?? 0) === 0) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const hit =
          c.consignment_number.toLowerCase().includes(q) ||
          (c.vehicle_number ?? '').toLowerCase().includes(q) ||
          (c.eway_bill_no ?? '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [consignments, statusFilter, search]);

  function getProjectChecklistConfig(target: ConsignmentRow | null): ProjectChecklistItem[] {
    if (!target?.supply_package_id) return [];
    const pkg = packages.find((p) => p.id === target.supply_package_id);
    return Array.isArray(pkg?.projects?.dispatch_checklist_config)
      ? pkg!.projects!.dispatch_checklist_config!
      : [];
  }

  function buildVerifiedChecklistPayload(target: ConsignmentRow | null): Array<VerifiedChecklistItem & { required: boolean }> {
    const config = getProjectChecklistConfig(target);
    const saved = Array.isArray(target?.dispatch_checklist) ? target!.dispatch_checklist! : [];
    const keysSeen = new Set<string>();
    const rows: Array<VerifiedChecklistItem & { required: boolean }> = config.map((item) => {
      keysSeen.add(item.key);
      const existing = saved.find((s) => s.key === item.key);
      const local = adminChecks[item.key];
      return {
        key: item.key,
        label: item.label,
        required: item.required === true,
        drive_file_id: existing?.drive_file_id ?? '',
        image_url: existing?.image_url ?? (existing?.drive_file_id ? `https://drive.google.com/file/d/${existing.drive_file_id}/view` : ''),
        uploaded_by: existing?.uploaded_by ?? null,
        uploaded_at: existing?.uploaded_at ?? null,
        admin_checked: local ? local.checked : Boolean(existing?.admin_checked),
        admin_note: local ? local.note : (existing?.admin_note ?? ''),
      };
    });
    // Preserve any historical uploaded checklist items not in current project config (optional/read-only)
    for (const s of saved) {
      if (keysSeen.has(s.key) || !s.drive_file_id) continue;
      const local = adminChecks[s.key];
      rows.push({
        key: s.key,
        label: s.label || s.key,
        required: false,
        drive_file_id: s.drive_file_id,
        image_url: s.image_url ?? `https://drive.google.com/file/d/${s.drive_file_id}/view`,
        uploaded_by: s.uploaded_by ?? null,
        uploaded_at: s.uploaded_at ?? null,
        admin_checked: local ? local.checked : Boolean(s.admin_checked),
        admin_note: local ? local.note : (s.admin_note ?? ''),
      });
    }
    return rows;
  }

  async function handleCreatePackage(e: React.FormEvent) {
    e.preventDefault();
    if (!projId || !traderId || !vendorId) return;
    setBusy(true);
    setMsg(null);
    const res = await createSupplyPackageAction({
      project_id: projId,
      trader_org_id: traderId,
      vendor_org_id: vendorId,
    });
    setBusy(false);
    setMsg(res.error ? `Error: ${res.error}` : 'Supply package created.');
  }

  async function handleApproveDispatch() {
    if (!inspectTarget) return;
    const plannedTrips = (inspectTarget.trips ?? []).filter((t) => ['planned', 'assigned'].includes(t.status));
    if (plannedTrips.length === 0 && !driverId) return;
    const verifiedChecklist = buildVerifiedChecklistPayload(inspectTarget);
    const pendingRequired = verifiedChecklist.filter((c) => c.required && (!c.drive_file_id || !c.admin_checked));
    if (pendingRequired.length > 0) {
      setMsg(`Complete all mandatory checklist items before approving (${pendingRequired.length} pending).`);
      return;
    }
    setBusy(true);
    setMsg(null);
    const res = await approveConsignmentDispatchAction({
      consignmentId: inspectTarget.id,
      driverId: plannedTrips.length > 0 ? undefined : driverId,
      vehicleNumber: plannedTrips.length > 0 ? undefined : (vehicleNo || inspectTarget.vehicle_number || 'UP70-TRUCK'),
      driverOverrides,
      idempotencyKey: `admin-dispatch-${inspectTarget.id}`,
      verifiedChecklist,
    });
    setBusy(false);
    if (res.error) {
      setMsg(`Dispatch Error: ${res.error}`);
    } else {
      setMsg(
        plannedTrips.length > 0
          ? `Dispatch approved! ${plannedTrips.length} shipment trip(s) activated.`
          : `Dispatch approved! Trip ${res.tripId} created.`
      );
      setInspectTarget(null);
    }
  }

  async function handleAbortTrip(tripId: string) {
    const reason = window.prompt('Enter breakdown / abort reason:');
    if (!reason) return;
    setBusy(true);
    const res = await abortTripAndReplaceAction({
      tripId,
      reason,
      newDriverId: drivers[0]?.id,
    });
    setBusy(false);
    setMsg(res.error ? `Abort Error: ${res.error}` : `Trip aborted. Replacement trip: ${res.replacementTripId ?? 'none'}`);
  }

  return (
    <div className="space-y-5">
      {msg && (
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-800 flex items-center justify-between">
          <span>{msg}</span>
          <button onClick={() => setMsg(null)} className="text-xs text-slate-500 hover:text-slate-900">Dismiss</button>
        </div>
      )}

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {[
          { key: 'all', label: 'Total Consignments', val: kpis.total, tone: 'border-slate-200 bg-white text-slate-900' },
          { key: 'pending', label: 'Awaiting Verification', val: kpis.pending, tone: 'border-amber-200 bg-amber-50/70 text-amber-900' },
          { key: 'in_transit', label: 'Active Shipments', val: kpis.inTransit, tone: 'border-blue-200 bg-blue-50/70 text-blue-900' },
          { key: 'cleared', label: 'Cleared / Delivered', val: kpis.cleared, tone: 'border-emerald-200 bg-emerald-50/70 text-emerald-900' },
          { key: 'discrepancy', label: 'Open Discrepancies', val: kpis.discrepancies, tone: 'border-rose-200 bg-rose-50/70 text-rose-900' },
        ].map((card) => (
          <button
            key={card.key}
            type="button"
            onClick={() => setStatusFilter(card.key)}
            className={`text-left rounded-xl border p-3.5 shadow-xs transition hover:shadow-sm ${card.tone} ${
              statusFilter === card.key ? 'ring-2 ring-amber-400' : ''
            }`}
          >
            <p className="text-[11px] font-medium opacity-75">{card.label}</p>
            <p className="text-2xl font-bold mt-1">{card.val}</p>
          </button>
        ))}
      </div>

      {/* Filter & Action Bar */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            placeholder="Search consignment #, vehicle #, or E-Way bill..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-amber-500 focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
        >
          <option value="all">All Statuses</option>
          <option value="pending">Awaiting Verification</option>
          <option value="in_transit">Active Shipments</option>
          <option value="cleared">Cleared / Delivered</option>
          <option value="discrepancy">Has Discrepancies</option>
        </select>
        <button
          type="button"
          onClick={() => setShowCreatePkg((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white px-3.5 py-2 text-sm font-medium"
        >
          <Plus className="h-4 w-4" />
          {showCreatePkg ? 'Hide Package Form' : 'New Supply Package'}
        </button>
      </div>

      {/* Collapsible Create Supply Package */}
      {showCreatePkg && (
        <form onSubmit={handleCreatePackage} className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
          <div className="flex items-center gap-2 font-semibold text-slate-900 text-sm">
            <Plus className="h-4 w-4 text-amber-600" />
            <h2>Create Supply Package (Project + Trader + Vendor)</h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <select value={projId} onChange={(e) => setProjId(e.target.value)} className="border border-slate-300 rounded-lg px-3 py-2 text-xs text-slate-900">
              {projects.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
            <select value={traderId} onChange={(e) => setTraderId(e.target.value)} className="border border-slate-300 rounded-lg px-3 py-2 text-xs text-slate-900">
              {traders.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
            <select value={vendorId} onChange={(e) => setVendorId(e.target.value)} className="border border-slate-300 rounded-lg px-3 py-2 text-xs text-slate-900">
              {vendors.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
            </select>
            <button disabled={busy} type="submit" className="rounded-lg bg-amber-500 hover:bg-amber-600 text-white px-4 py-2 text-xs font-semibold">
              {busy ? 'Creating...' : 'Create Supply Package'}
            </button>
          </div>
        </form>
      )}

      {/* Modern Consignment Cards */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 font-semibold text-slate-900">
            <Truck className="h-5 w-5 text-indigo-600" />
            <h2>Consignments ({filteredConsignments.length})</h2>
          </div>
        </div>
        {filteredConsignments.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-12 text-center text-sm text-slate-500">
            No consignments match the current filter.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3">
            {filteredConsignments.map((c) => {
              const activeTrips = (c.trips ?? []).filter((t) => ['assigned', 'active'].includes(t.status));
              const hasEway = Boolean(c.eway_bill_no || (c.eway_bill_documents?.length ?? 0) > 0);
              const hasVideo = Boolean(c.loading_video_drive_id || (c.trips ?? []).some((t) => t.loading_video_drive_id));
              const projChecklistCfg = getProjectChecklistConfig(c);
              const checklistTotal = projChecklistCfg.length;
              const checklistDone = Array.isArray(c.dispatch_checklist)
                ? c.dispatch_checklist.filter((x) => x.drive_file_id).length
                : 0;
              const reqTotal = (c.consignment_items ?? []).reduce((a, b) => a + (b.requested_qty ?? 0), 0);
              const loadTotal = (c.consignment_items ?? []).reduce((a, b) => a + (b.loaded_qty ?? 0), 0);
              const pct = reqTotal > 0 ? Math.min(100, Math.round((loadTotal / reqTotal) * 100)) : 0;
              const isPending = ['submitted', 'resubmission_requested'].includes(c.status);
              const statusBadge =
                c.status === 'delivered' || c.status === 'cleared'
                  ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                  : isPending
                  ? 'bg-amber-100 text-amber-800 border-amber-200'
                  : c.status === 'draft'
                  ? 'bg-slate-100 text-slate-700 border-slate-200'
                  : 'bg-blue-100 text-blue-800 border-blue-200';
              return (
                <div key={c.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs hover:shadow-sm transition space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-bold text-slate-900">{c.consignment_number}</span>
                        <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold capitalize ${statusBadge}`}>
                          {c.status.replace('_', ' ')}
                        </span>
                        {(c.discrepancies?.length ?? 0) > 0 && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 border border-rose-200 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                            <AlertTriangle className="h-3 w-3" />
                            {c.discrepancies?.length} issue(s)
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500">
                        Vehicle: <b className="text-slate-700">{c.vehicle_number ?? 'Pending'}</b> · Shipments: <b className="text-slate-700">{c.trips?.length ?? 0}</b>
                        {reqTotal > 0 ? ` · Loaded: ${loadTotal}/${reqTotal} units` : ''}
                      </p>
                    </div>
                    <button
                      onClick={() => {
                        setDriverId(c.driver_id || drivers[0]?.id || '');
                        setVehicleNo(c.vehicle_number ?? '');
                        const ov: Record<string, string> = {};
                        for (const tr of c.trips ?? []) {
                          ov[tr.id] = tr.driver_id || drivers[0]?.id || '';
                        }
                        setDriverOverrides(ov);
                        setInspectTarget(c);
                      }}
                      className={
                        isPending
                          ? 'px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs'
                          : 'px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-semibold text-xs'
                      }
                    >
                      {isPending ? 'Verify & Dispatch' : 'View Details'}
                    </button>
                  </div>

                  {/* Readiness badges + load progress */}
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-medium ${hasEway ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-slate-50 border-slate-200 text-slate-500'}`}>
                      <FileText className="h-3 w-3" /> E-Way Bill: {hasEway ? '✓' : 'Missing'}
                    </span>
                    <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-medium ${
                      checklistTotal === 0
                        ? 'bg-slate-50 border-slate-200 text-slate-500'
                        : checklistDone >= checklistTotal
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                        : 'bg-amber-50 border-amber-200 text-amber-800'
                    }`}>
                      <ClipboardCheck className="h-3 w-3" />{' '}
                      {checklistTotal === 0 ? 'Checklist: None' : `Checklist: ${checklistDone}/${checklistTotal}`}
                    </span>
                    <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-medium ${hasVideo ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-slate-50 border-slate-200 text-slate-500'}`}>
                      <Video className="h-3 w-3" /> Video: {hasVideo ? '✓' : 'Missing'}
                    </span>
                    {reqTotal > 0 && (
                      <div className="flex items-center gap-2 ml-auto min-w-[140px]">
                        <div className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                          <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${pct}%` }} />
                        </div>
                        <span className="text-[11px] font-medium text-slate-600">{pct}%</span>
                      </div>
                    )}
                  </div>

                  {activeTrips.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1 border-t border-slate-100">
                      {activeTrips.map((tr) => (
                        <button
                          key={tr.id}
                          onClick={() => void handleAbortTrip(tr.id)}
                          className="px-2 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-medium hover:bg-rose-100"
                        >
                          Abort / Replace Shipment #{tr.shipment_number ?? 1} ({tr.vehicle_number})
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Supply Packages Compact Section */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex items-center gap-2 font-semibold text-slate-900 mb-3">
          <Package className="h-5 w-5 text-amber-600" />
          <h2>Supply Packages ({packages.length})</h2>
        </div>
        {packages.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">No supply packages created yet.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
            {packages.map((p) => (
              <div key={p.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3 flex justify-between items-center gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900 truncate">{p.projects?.name ?? p.id.slice(0, 8)}</div>
                  <div className="text-slate-500 truncate">Trader: {p.trader?.name ?? '-'} → Vendor: {p.vendor?.name ?? '-'}</div>
                </div>
                <span className="capitalize text-emerald-700 font-medium shrink-0">{p.status}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {inspectTarget && (
        <div
          onClick={() => setInspectTarget(null)}
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4"
          >
            <div className="sticky top-0 z-10 -mx-6 -mt-6 px-6 pt-5 pb-3 bg-white border-b border-slate-100 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                  Verify &amp; Approve Dispatch · {inspectTarget.consignment_number}
                </h3>
                <button
                  type="button"
                  onClick={() => setInspectTarget(null)}
                  className="text-xs font-medium text-slate-500 hover:text-slate-900 px-2 py-1 rounded hover:bg-slate-100"
                >
                  Close
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => document.getElementById('modal-sec-eway')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                  className="rounded-full bg-slate-100 hover:bg-amber-100 text-slate-700 hover:text-amber-800 px-3 py-1 transition"
                >
                  1. E-Way &amp; Docs
                </button>
                <button
                  type="button"
                  onClick={() => document.getElementById('modal-sec-eway')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                  className="rounded-full bg-slate-100 hover:bg-amber-100 text-slate-700 hover:text-amber-800 px-3 py-1 transition"
                >
                  2. 4-Item Checklist
                </button>
                <button
                  type="button"
                  onClick={() => document.getElementById('modal-sec-eway')?.parentElement?.scrollTo({ top: 9999, behavior: 'smooth' })}
                  className="rounded-full bg-slate-100 hover:bg-amber-100 text-slate-700 hover:text-amber-800 px-3 py-1 transition"
                >
                  3. Shipments &amp; Approve
                </button>
              </div>
            </div>

            {/* Loading Tasks & Remarks */}
            {(inspectTarget.loading_tasks ?? []).length > 0 && (
              <div className="text-xs space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="font-semibold text-slate-800">Loading Tasks &amp; Remarks</p>
                {inspectTarget.loading_tasks!.map((lt) => (
                  <div key={lt.id} className="rounded-lg border border-slate-200 bg-white p-2.5 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">{lt.title}</span>
                      <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold capitalize text-emerald-700">
                        {lt.status}{lt.loaded_qty != null ? ` · ${lt.loaded_qty} units` : ''}
                      </span>
                    </div>
                    {lt.remarks && (
                      <p className="text-slate-700 leading-relaxed">{lt.remarks}</p>
                    )}
                    {lt.drive_file_id && (
                      <a
                        href={`https://drive.google.com/file/d/${lt.drive_file_id}/view`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-indigo-600 underline font-medium"
                      >
                        View Loading Video / Proof <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Vehicle, Driver DL, Media & Route Details */}
            {(inspectTarget.trips ?? []).length > 0 && (
              <div className="text-xs space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="font-semibold text-slate-800">Vehicle, Driver, Media &amp; Route</p>
                {inspectTarget.trips!.map((tr) => (
                  <div key={tr.id} className="rounded-lg border border-slate-200 bg-white p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        {tr.vehicle_label || `Shipment #${tr.shipment_number ?? 1}`} · {tr.vehicle_number}
                      </span>
                      <span className="text-[11px] text-slate-600">
                        {tr.vehicle_type || 'Truck'}{tr.capacity_tons ? ` · ${tr.capacity_tons}t` : ''}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] text-slate-600">
                      <div>DL No: <b className="text-slate-800">{tr.driver_dl_no || '—'}</b></div>
                      <div>DL Expiry: <b className="text-slate-800">{tr.driver_dl_expiry || '—'}</b></div>
                      <div>Origin: <b className="text-slate-800">{tr.origin_name || '—'}</b></div>
                      <div>Destination: <b className="text-slate-800">{tr.destination_name || '—'}</b></div>
                    </div>
                    <div className="flex flex-wrap gap-2 pt-1">
                      {tr.vehicle_photo_drive_id && (
                        <a
                          href={`https://drive.google.com/file/d/${tr.vehicle_photo_drive_id}/view`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                        >
                          Vehicle / Number Plate Photo <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                      {tr.driver_dl_photo_drive_id && (
                        <a
                          href={`https://drive.google.com/file/d/${tr.driver_dl_photo_drive_id}/view`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-800 hover:bg-blue-100"
                        >
                          Driver DL Photo <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                      {tr.driver_photo_drive_id && (
                        <a
                          href={`https://drive.google.com/file/d/${tr.driver_photo_drive_id}/view`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-800 hover:bg-slate-100"
                        >
                          Driver Portrait <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                      {tr.tracking_token && (
                        <a
                          href={`/track/${tr.tracking_token}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                        >
                          Open Live Tracking <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* E-Way Bill Documents */}
            <div id="modal-sec-eway" className="text-xs text-slate-600 space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span>E-Way Bill: <b>{inspectTarget.eway_bill_no || (inspectTarget.eway_bill_documents?.[0]?.document_number) || 'Missing'}</b></span>
                {(inspectTarget.draft_payload?.ewayBill?.fromState || inspectTarget.draft_payload?.ewayBill?.toState) && (
                  <span className="rounded bg-white border border-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                    {inspectTarget.draft_payload?.ewayBill?.fromState || '—'} → {inspectTarget.draft_payload?.ewayBill?.toState || '—'}
                  </span>
                )}
                {inspectTarget.admin_verified_at && (
                  <span className="text-[11px] text-emerald-700 font-medium">
                    Verified: {new Date(inspectTarget.admin_verified_at).toLocaleString()}
                  </span>
                )}
                {inspectTarget.eway_bill_drive_id && !inspectTarget.eway_bill_drive_id.startsWith('media-') && (
                  <a
                    href={`https://drive.google.com/file/d/${inspectTarget.eway_bill_drive_id}/view`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-indigo-600 underline"
                  >
                    View E-Way Doc <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
              {(inspectTarget.eway_bill_documents ?? []).length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {inspectTarget.eway_bill_documents!.map((doc) => (
                    <a
                      key={doc.id}
                      href={`https://drive.google.com/file/d/${doc.drive_file_id}/view`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded bg-white border border-slate-200 px-2 py-0.5 text-indigo-600 underline"
                    >
                      {doc.document_number || doc.file_name} <ExternalLink className="h-3 w-3" />
                    </a>
                  ))}
                </div>
              )}
            </div>

            {/* Consignment Item Totals */}
            <div className="rounded-lg border border-slate-200 p-3 max-h-36 overflow-y-auto text-xs space-y-1">
              <p className="font-semibold text-slate-700 mb-1">Consignment Totals (Requested vs Loaded)</p>
              {(inspectTarget.consignment_items ?? []).map((it) => (
                <div key={it.id} className="flex justify-between">
                  <span className="font-medium">{it.item_name}</span>
                  <span>Req: {it.requested_qty} · Loaded: <b>{it.loaded_qty}</b></span>
                </div>
              ))}
            </div>

            {/* Planned Shipments Breakdown */}
            {(inspectTarget.trips ?? []).filter((t) => ['planned', 'assigned'].includes(t.status)).length > 0 ? (
              <div className="space-y-3">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Shipments ({(inspectTarget.trips ?? []).filter((t) => ['planned', 'assigned'].includes(t.status)).length})
                </p>
                {[...(inspectTarget.trips ?? [])]
                  .filter((t) => ['planned', 'assigned'].includes(t.status))
                  .sort((a, b) => (a.shipment_number ?? 1) - (b.shipment_number ?? 1))
                  .map((tr) => {
                    const taskVid = inspectTarget.loading_tasks?.find(
                      (lt) => lt.trip_id === tr.id && lt.drive_file_id
                    )?.drive_file_id;
                    const vidId = tr.loading_video_drive_id || taskVid || inspectTarget.loading_video_drive_id;
                    return (
                      <div key={tr.id} className="rounded-xl border border-slate-200 p-3.5 text-xs space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span className="font-bold text-slate-900">
                              {tr.vehicle_label || `Shipment #${tr.shipment_number ?? 1}`}
                            </span>
                            <span className="ml-2 font-mono bg-slate-100 px-1.5 py-0.5 rounded">
                              {tr.vehicle_number}
                            </span>
                            {tr.vehicle_type && <span className="ml-1.5 text-slate-500">· {tr.vehicle_type}</span>}
                          </div>
                          <div className="flex gap-2">
                            {tr.vehicle_photo_drive_id && (
                              <a
                                href={`https://drive.google.com/file/d/${tr.vehicle_photo_drive_id}/view`}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-indigo-600 underline"
                              >
                                Vehicle Photo <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                            {vidId && !vidId.startsWith('media-') ? (
                              <a
                                href={`https://drive.google.com/file/d/${vidId}/view`}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-emerald-700 font-semibold underline"
                              >
                                Loading Video <ExternalLink className="h-3 w-3" />
                              </a>
                            ) : (
                              <span className="text-amber-700">No video</span>
                            )}
                          </div>
                        </div>

                        {(tr.trip_item_allocations ?? []).length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {tr.trip_item_allocations!.map((al) => (
                              <span key={al.id} className="rounded bg-slate-50 border border-slate-200 px-2 py-0.5 text-[11px]">
                                {al.consignment_items?.item_name || 'Item'}: <b>{al.loaded_qty}</b> / {al.allocated_qty} {al.consignment_items?.unit || 'Nos'}
                              </span>
                            ))}
                          </div>
                        )}

                        <label className="block space-y-1">
                          <span className="text-slate-600">
                            Assigned Driver {tr.driver_id ? '(Pre-selected by Trader)' : ''}
                          </span>
                          <select
                            value={driverOverrides[tr.id] ?? tr.driver_id ?? ''}
                            onChange={(e) =>
                              setDriverOverrides((prev) => ({ ...prev, [tr.id]: e.target.value }))
                            }
                            className="w-full border rounded px-2 py-1.5 bg-white"
                          >
                            {drivers.map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.label}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                    );
                  })}
              </div>
            ) : (
              <div className="space-y-2">
                {inspectTarget.loading_video_drive_id && !inspectTarget.loading_video_drive_id.startsWith('media-') && (
                  <a
                    href={`https://drive.google.com/file/d/${inspectTarget.loading_video_drive_id}/view`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-indigo-600 underline"
                  >
                    Inspect Loading Video <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <label className="space-y-1">
                    <span>
                      Assign Driver {inspectTarget.driver_id ? '(Auto-Allocated)' : ''}
                    </span>
                    <select value={driverId} onChange={(e) => setDriverId(e.target.value)} className="w-full border rounded px-2 py-1.5">
                      {drivers.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span>Vehicle Number</span>
                    <input value={vehicleNo} onChange={(e) => setVehicleNo(e.target.value)} className="w-full border rounded px-2 py-1.5" />
                  </label>
                </div>
              </div>
            )}

            {/* Pre-Dispatch Verification Checklist (Project-Specific, Default Blank & Optional) */}
            {(() => {
              const items = buildVerifiedChecklistPayload(inspectTarget);
              const requiredItems = items.filter((it) => it.required);
              const verifiedRequired = requiredItems.filter((it) => Boolean(it.drive_file_id) && it.admin_checked).length;
              const verifiedAny = items.filter((it) => Boolean(it.drive_file_id) && it.admin_checked).length;
              const allReady = verifiedRequired === requiredItems.length;
              return (
                <>
                  <div className={`rounded-lg border p-3 space-y-2.5 ${items.length === 0 ? 'border-slate-200 bg-slate-50/70' : 'border-amber-200 bg-amber-50/40'}`}>
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h4 className="text-xs font-bold text-slate-900">
                          Pre-Dispatch Verification Checklist {requiredItems.length > 0 ? '(Project Configured)' : '(Optional)'}
                        </h4>
                        <p className="text-[11px] text-slate-600">
                          {items.length === 0
                            ? 'No pre-dispatch checklist configured for this project. Photos are optional and do not block dispatch.'
                            : 'Configured per project under Admin → Projects. Only items marked Mandatory block dispatch.'}
                        </p>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold shrink-0 ${
                          allReady ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {items.length === 0
                          ? 'Not Required'
                          : requiredItems.length > 0
                          ? `${verifiedRequired} / ${requiredItems.length} Mandatory`
                          : `${verifiedAny} / ${items.length} Optional`}
                      </span>
                    </div>

                    {items.length > 0 && (
                    <div className="space-y-2">
                      {items.map((item, idx) => {
                        const hasPhoto = Boolean(item.drive_file_id);
                        return (
                          <div
                            key={item.key}
                            className={`rounded-lg border bg-white p-2.5 text-xs space-y-1.5 ${
                              hasPhoto && item.admin_checked ? 'border-emerald-300' : 'border-slate-200'
                            }`}
                          >
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <label className="flex items-start gap-2 cursor-pointer flex-1 min-w-[200px]">
                                <input
                                  type="checkbox"
                                  disabled={!hasPhoto}
                                  checked={hasPhoto && item.admin_checked}
                                  onChange={(e) =>
                                    setAdminChecks((prev) => ({
                                      ...prev,
                                      [item.key]: {
                                        checked: e.target.checked,
                                        note: prev[item.key]?.note ?? item.admin_note ?? '',
                                      },
                                    }))
                                  }
                                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600"
                                />
                                <span className="font-medium text-slate-900">
                                  {idx + 1}. {item.label}{' '}
                                  <span className={`ml-1 rounded px-1 py-0.5 text-[9px] font-bold uppercase ${item.required ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-slate-600'}`}>
                                    {item.required ? 'Mandatory' : 'Optional'}
                                  </span>
                                </span>
                              </label>

                              {hasPhoto ? (
                                <a
                                  href={item.image_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 rounded bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-700 hover:bg-sky-100"
                                >
                                  <ExternalLink className="h-3 w-3" /> View Photo
                                </a>
                              ) : (
                                <span className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold ${item.required ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-slate-500'}`}>
                                  {item.required && <AlertTriangle className="h-3 w-3" />}
                                  {item.required ? 'Trader Photo Missing' : 'No Photo (Optional)'}
                                </span>
                              )}
                            </div>

                            <input
                              type="text"
                              placeholder="Optional verification note..."
                              value={adminChecks[item.key]?.note ?? item.admin_note ?? ''}
                              onChange={(e) =>
                                setAdminChecks((prev) => ({
                                  ...prev,
                                  [item.key]: {
                                    checked: prev[item.key]?.checked ?? item.admin_checked,
                                    note: e.target.value,
                                  },
                                }))
                              }
                              className="w-full rounded border border-slate-200 px-2 py-1 text-[11px]"
                            />
                          </div>
                        );
                      })}
                    </div>
                    )}
                  </div>

                  <p className="text-[11px] text-slate-500">
                    Origin, Destination, and intermediate Checkpoints are inherited from each Driver&apos;s route on the <b>Drivers</b> tab.
                  </p>
                  <div className="flex justify-end gap-2">
                    <button onClick={() => setInspectTarget(null)} className="px-4 py-2 rounded-lg border text-xs">Cancel</button>
                    <button
                      disabled={busy || !allReady}
                      onClick={() => void handleApproveDispatch()}
                      className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium disabled:opacity-50"
                    >
                      {busy ? 'Approving...' : 'Approve & Dispatch All Shipments'}
                    </button>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
}
