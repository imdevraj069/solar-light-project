'use client';

import { useState } from 'react';
import { Package, Truck, CheckCircle2, AlertTriangle, Plus, ExternalLink } from 'lucide-react';
import {
  createSupplyPackageAction,
  approveConsignmentDispatchAction,
} from './actions';
import { abortTripAndReplaceAction } from '../drivers/actions';

interface OptionItem { id: string; label: string; }
interface PackageRow {
  id: string;
  status: string;
  projects?: { name: string; code: string } | null;
  trader?: { name: string } | null;
  vendor?: { name: string } | null;
}
interface ConsignmentRow {
  id: string;
  consignment_number: string;
  driver_id?: string | null;
  vehicle_number: string | null;
  eway_bill_no: string | null;
  eway_bill_drive_id: string | null;
  loading_video_drive_id: string | null;
  status: string;
  consignment_items?: { id: string; item_name: string; requested_qty: number; loaded_qty: number; received_qty: number }[];
  trips?: { id: string; status: string; vehicle_number: string; driver_id: string }[];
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

  // Dispatch approval modal state
  const [inspectTarget, setInspectTarget] = useState<ConsignmentRow | null>(null);
  const [driverId, setDriverId] = useState(drivers[0]?.id ?? '');
  const [vehicleNo, setVehicleNo] = useState('');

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
    if (!inspectTarget || !driverId) return;
    setBusy(true);
    setMsg(null);
    const res = await approveConsignmentDispatchAction({
      consignmentId: inspectTarget.id,
      driverId,
      vehicleNumber: vehicleNo || inspectTarget.vehicle_number || 'UP70-TRUCK',
      idempotencyKey: `admin-dispatch-${inspectTarget.id}`,
    });
    setBusy(false);
    if (res.error) {
      setMsg(`Dispatch Error: ${res.error}`);
    } else {
      setMsg(`Dispatch approved! Trip ${res.tripId} created.`);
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
    <div className="space-y-6">
      {msg && (
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-800">
          {msg}
        </div>
      )}

      {/* Create Supply Package */}
      <form onSubmit={handleCreatePackage} className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
        <div className="flex items-center gap-2 font-semibold text-slate-900">
          <Plus className="h-4 w-4 text-amber-600" />
          <h2>Create Supply Package (Project + Trader + Vendor)</h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <select value={projId} onChange={(e) => setProjId(e.target.value)} className="border rounded-lg px-3 py-2 text-xs">
            {projects.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
          <select value={traderId} onChange={(e) => setTraderId(e.target.value)} className="border rounded-lg px-3 py-2 text-xs">
            {traders.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
          <select value={vendorId} onChange={(e) => setVendorId(e.target.value)} className="border rounded-lg px-3 py-2 text-xs">
            {vendors.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
          </select>
          <button disabled={busy} type="submit" className="rounded-lg bg-slate-900 text-white px-4 py-2 text-xs font-medium">
            Create Supply Package
          </button>
        </div>
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center gap-2 font-semibold text-slate-900 mb-3">
            <Package className="h-5 w-5 text-amber-600" />
            <h2>Supply Packages ({packages.length})</h2>
          </div>
          {packages.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">No supply packages created yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {packages.map((p) => (
                <div key={p.id} className="py-2.5 flex justify-between items-center gap-2">
                  <div>
                    <div className="font-semibold text-slate-900">{p.projects?.name ?? p.id.slice(0, 8)}</div>
                    <div className="text-slate-500">Trader: {p.trader?.name ?? '-'} → Vendor: {p.vendor?.name ?? '-'}</div>
                  </div>
                  <span className="capitalize text-emerald-700 font-medium">{p.status}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center gap-2 font-semibold text-slate-900 mb-3">
            <Truck className="h-5 w-5 text-indigo-600" />
            <h2>Consignments &amp; Dispatch Verification ({consignments.length})</h2>
          </div>
          {consignments.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">No consignments submitted yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {consignments.map((c) => {
                const activeTrip = c.trips?.find((t) => ['assigned', 'active'].includes(t.status));
                return (
                  <div key={c.id} className="py-3 space-y-1.5">
                    <div className="flex justify-between items-center gap-2">
                      <div>
                        <span className="font-semibold text-slate-900">{c.consignment_number}</span>
                        <span className="ml-2 text-slate-500">Vehicle: {c.vehicle_number ?? 'Pending'} · Status: <b>{c.status}</b></span>
                      </div>
                      {['submitted', 'resubmission_requested'].includes(c.status) && (
                        <button
                          onClick={() => {
                            setDriverId(c.driver_id || drivers[0]?.id || '');
                            setVehicleNo(c.vehicle_number ?? '');
                            setInspectTarget(c);
                          }}
                          className="px-3 py-1 rounded bg-emerald-600 text-white font-medium"
                        >
                          Verify &amp; Dispatch
                        </button>
                      )}
                      {activeTrip && (
                        <button
                          onClick={() => void handleAbortTrip(activeTrip.id)}
                          className="px-2.5 py-1 rounded bg-rose-600 text-white font-medium"
                        >
                          Abort / Replace Trip
                        </button>
                      )}
                    </div>
                    {(c.discrepancies?.length ?? 0) > 0 && (
                      <div className="flex items-center gap-1 text-amber-700">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        <span>{c.discrepancies?.length} discrepancy record(s) logged</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {inspectTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4">
            <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              Verify &amp; Approve Dispatch · {inspectTarget.consignment_number}
            </h3>
            <div className="text-xs text-slate-600 space-y-1">
              <div className="flex items-center gap-2">
                <span>E-Way Bill: <b>{inspectTarget.eway_bill_no || 'Missing'}</b></span>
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
              {inspectTarget.loading_video_drive_id ? (
                inspectTarget.loading_video_drive_id.startsWith('media-') ? (
                  <p className="text-rose-600 font-medium">
                    Loading video was cached locally only (Drive upload did not complete).
                  </p>
                ) : (
                  <a
                    href={`https://drive.google.com/file/d/${inspectTarget.loading_video_drive_id}/view`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-indigo-600 underline"
                  >
                    Inspect Loading Video <ExternalLink className="h-3 w-3" />
                  </a>
                )
              ) : (
                <p className="text-amber-700">Loading video: Not uploaded yet</p>
              )}
            </div>
            <div className="rounded-lg border border-slate-200 p-3 max-h-40 overflow-y-auto text-xs space-y-1">
              {(inspectTarget.consignment_items ?? []).map((it) => (
                <div key={it.id} className="flex justify-between">
                  <span className="font-medium">{it.item_name}</span>
                  <span>Req: {it.requested_qty} · Loaded: <b>{it.loaded_qty}</b></span>
                </div>
              ))}
            </div>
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
            <p className="text-[11px] text-slate-500">
              Origin, Destination, and intermediate Checkpoints are inherited from the selected Driver&apos;s route on the <b>Drivers</b> tab.
            </p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setInspectTarget(null)} className="px-4 py-2 rounded-lg border text-xs">Cancel</button>
              <button disabled={busy} onClick={() => void handleApproveDispatch()} className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-medium">
                {busy ? 'Approving...' : 'Approve & Create Trip'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
