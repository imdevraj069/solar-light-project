'use client';

import { useEffect, useRef, useState } from 'react';
import { Truck, Copy, ExternalLink, Loader2, ShieldCheck, ShieldOff, MapPinPlus, Trash2, Pencil, X, KeyRound } from 'lucide-react';
import { toast } from 'sonner';
import { createDriverAction, changeDriverPasswordAction, toggleDriverTrackingAction, addCheckpointAction, updateCheckpointAction, deleteCheckpointAction } from './actions';

export interface DriverCheckpointRow {
  id: string;
  driver_id: string;
  trip_id?: string | null;
  name: string;
  latitude: number;
  longitude: number;
  sequence_order?: number;
  is_origin: boolean;
  is_destination: boolean;
  is_crossed: boolean;
  branch_group?: string | null;
  is_skipped?: boolean;
}

export interface DriverRow {
  driver_id: string;
  vehicle_number: string | null;
  tracking_token: string;
  is_active: boolean;
  last_latitude: number | null;
  last_longitude: number | null;
  last_updated_at: string | null;
  temp_password?: string | null;
  full_name: string;
  email: string;
  phone: string | null;
  active_trip_id?: string | null;
  active_trip_status?: string | null;
  active_consignment_number?: string | null;
  completed_trips_count?: number;
  trip_history?: Array<{
    id: string;
    vehicle_number: string | null;
    status: string;
    created_at: string;
    consignment_number: string | null;
  }>;
}

export function DriversClient({
  drivers,
  checkpoints,
}: {
  drivers: DriverRow[];
  checkpoints: DriverCheckpointRow[];
}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [vehicle, setVehicle] = useState('');
  const [password, setPassword] = useState('');
  const [creating, setCreating] = useState(false);

  // Route & Checkpoints Modal
  const [routeDriver, setRouteDriver] = useState<DriverRow | null>(null);
  const [historyDriver, setHistoryDriver] = useState<DriverRow | null>(null);
  const [cpType, setCpType] = useState<'origin' | 'checkpoint' | 'destination'>('origin');
  const [cpBranch, setCpBranch] = useState<'' | 'A' | 'B'>('');
  const [cpName, setCpName] = useState('');
  const [gmapUrl, setGmapUrl] = useState('');
  const [cpLat, setCpLat] = useState('');
  const [cpLng, setCpLng] = useState('');
  const [cpOrder, setCpOrder] = useState('1');
  const [editingCpId, setEditingCpId] = useState<string | null>(null);
  const [showPastCps, setShowPastCps] = useState(false);
  const [resolvingUrl, setResolvingUrl] = useState(false);
  const [savingCp, setSavingCp] = useState(false);
  const previewMapRef = useRef<HTMLDivElement | null>(null);
  const previewLeafletRef = useRef<import('leaflet').Map | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function renderPreview() {
      const lat = Number(cpLat);
      const lng = Number(cpLng);
      if (!routeDriver || !previewMapRef.current || !cpLat || !cpLng || Number.isNaN(lat) || Number.isNaN(lng)) {
        return;
      }
      const L = (await import('leaflet')).default;
      await import('leaflet/dist/leaflet.css');
      if (cancelled || !previewMapRef.current) return;
      if (previewLeafletRef.current) {
        previewLeafletRef.current.remove();
        previewLeafletRef.current = null;
      }
      const map = L.map(previewMapRef.current).setView([lat, lng], 15);
      previewLeafletRef.current = map;
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap',
      }).addTo(map);
      L.circleMarker([lat, lng], {
        radius: 9,
        fillColor: '#7c3aed',
        color: '#ffffff',
        weight: 2.5,
        fillOpacity: 1,
      }).addTo(map);
    }
    renderPreview();
    return () => {
      cancelled = true;
      if (previewLeafletRef.current) {
        previewLeafletRef.current.remove();
        previewLeafletRef.current = null;
      }
    };
  }, [routeDriver, cpLat, cpLng]);

  async function parseGmapUrl(url: string) {
    setGmapUrl(url);
    if (!url.trim().startsWith('http')) return;
    setResolvingUrl(true);
    try {
      const res = await fetch('/api/resolve-map-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: url.trim() }),
      });
      const data = await res.json();
      if (res.ok && typeof data.lat === 'number' && typeof data.lng === 'number') {
        setCpLat(String(data.lat));
        setCpLng(String(data.lng));
        toast.success(`Resolved: ${data.lat.toFixed(5)}, ${data.lng.toFixed(5)}`);
      } else if (data.error) {
        toast.error(data.error);
      }
    } catch {
      toast.error('Failed to resolve Google Maps URL');
    } finally {
      setResolvingUrl(false);
    }
  }

  async function handleAddCheckpoint(e: React.FormEvent) {
    e.preventDefault();
    if (!routeDriver) return;
    const lat = Number(cpLat);
    const lng = Number(cpLng);
    if (Number.isNaN(lat) || Number.isNaN(lng)) {
      toast.error('Enter valid Latitude & Longitude or a Google Maps URL');
      return;
    }
    setSavingCp(true);
    const res = editingCpId
      ? await updateCheckpointAction({
          id: editingCpId,
          name: cpName,
          latitude: lat,
          longitude: lng,
          sequence_order: Number(cpOrder) || 1,
          is_origin: cpType === 'origin',
          is_destination: cpType === 'destination',
          branch_group: cpType === 'checkpoint' ? (cpBranch || null) : null,
        })
      : await addCheckpointAction({
          driver_id: routeDriver.driver_id,
          trip_id: routeDriver.active_trip_id ?? null,
          name: cpName,
          latitude: lat,
          longitude: lng,
          sequence_order: Number(cpOrder) || 1,
          is_origin: cpType === 'origin',
          is_destination: cpType === 'destination',
          branch_group: cpType === 'checkpoint' ? (cpBranch || null) : null,
        });
    setSavingCp(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success(editingCpId ? 'Route point updated' : `${cpType} added for ${routeDriver.full_name}`);
    setEditingCpId(null);
    setCpBranch('');
    setCpName('');
    setGmapUrl('');
    setCpLat('');
    setCpLng('');
    setCpOrder('1');
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    const res = await createDriverAction({
      name,
      email,
      phone,
      vehicle_number: vehicle,
      password,
    });
    setCreating(false);
    if (res.error) {
      toast.error(res.error);
      return;
    }
    toast.success('Driver onboarded');
    setName('');
    setEmail('');
    setPhone('');
    setVehicle('');
    setPassword('');
  }

  function copyTrackingLink(token: string) {
    const url = `${window.location.origin}/track/${token}`;
    navigator.clipboard.writeText(url);
    toast.success('Public tracking link copied');
  }

  async function handleToggle(d: DriverRow) {
    const res = await toggleDriverTrackingAction(d.driver_id, !d.is_active);
    if (res.error) toast.error(res.error);
    else toast.success(d.is_active ? 'Tracking paused' : 'Tracking enabled');
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Truck Drivers</h1>
        <p className="text-sm text-slate-500">
          Onboard truck drivers and share public live-tracking links with traders and vendors.
        </p>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-2 font-semibold text-slate-900 mb-4">
          <Truck className="h-5 w-5 text-amber-600" />
          <h2>Onboard New Driver</h2>
        </div>

        <form onSubmit={handleCreate} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <input
            required
            placeholder="Driver Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
          />
          <input
            required
            type="email"
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
          />
          <input
            placeholder="Phone (opt)"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
          />
          <input
            placeholder="Vehicle No. (e.g. UP70AB1234)"
            value={vehicle}
            onChange={(e) => setVehicle(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
          />
          <input
            required
            type="password"
            minLength={6}
            placeholder="Temp Password (6+)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
          />
          <button
            type="submit"
            disabled={creating}
            className="sm:col-span-2 lg:col-span-5 flex items-center justify-center gap-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold py-2 text-sm"
          >
            {creating && <Loader2 className="h-4 w-4 animate-spin" />}
            Create Driver Account
          </button>
        </form>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Driver</th>
                <th className="px-4 py-3">Vehicle</th>
                <th className="px-4 py-3">Temp Password</th>
                <th className="px-4 py-3">Last Location</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Public Tracking</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {drivers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    No drivers onboarded yet.
                  </td>
                </tr>
              ) : (
                drivers.map((d) => (
                  <tr key={d.driver_id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{d.full_name}</p>
                      <p className="text-xs text-slate-500">{d.email}</p>
                      {d.phone && <p className="text-[11px] text-slate-500">{d.phone}</p>}
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        {d.active_trip_status ? (
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold capitalize ${
                              d.active_trip_status === 'active'
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                : 'bg-amber-50 border-amber-200 text-amber-800'
                            }`}
                          >
                            {d.active_trip_status}
                            {d.active_consignment_number ? ` · ${d.active_consignment_number}` : ''}
                          </span>
                        ) : (
                          <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-500">
                            Idle
                          </span>
                        )}
                        {(d.completed_trips_count ?? 0) > 0 && (
                          <button
                            type="button"
                            onClick={() => setHistoryDriver(d)}
                            className="rounded-full border border-blue-200 bg-blue-50 hover:bg-blue-100 px-2 py-0.5 text-[10px] font-semibold text-blue-700"
                          >
                            {d.completed_trips_count} completed · View History
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-700 font-mono text-xs">
                      {d.vehicle_number ?? '—'}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono rounded bg-slate-100 px-2 py-0.5 text-slate-800">
                          {d.temp_password || '—'}
                        </span>
                        {d.temp_password && (
                          <button
                            type="button"
                            title="Copy password"
                            onClick={() => {
                              navigator.clipboard.writeText(d.temp_password!);
                              toast.success('Temp password copied');
                            }}
                            className="p-1 text-slate-500 hover:text-slate-900"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          title="Change password"
                          onClick={async () => {
                            const nextPw = window.prompt(`New password for ${d.full_name} (min 6 chars):`);
                            if (!nextPw) return;
                            const res = await changeDriverPasswordAction(d.driver_id, nextPw);
                            if (res.error) toast.error(res.error);
                            else toast.success('Driver password updated');
                          }}
                          className="p-1 text-sky-600 hover:text-sky-800"
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {d.last_latitude != null && d.last_longitude != null ? (
                        <div>
                          <span className="font-mono">
                            {d.last_latitude.toFixed(5)}, {d.last_longitude.toFixed(5)}
                          </span>
                          <p className="text-[11px] text-slate-500">
                            {d.last_updated_at
                              ? new Date(d.last_updated_at).toLocaleString()
                              : ''}
                          </p>
                        </div>
                      ) : (
                        'Waiting for GPS...'
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                          d.is_active
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-red-50 text-red-700 border border-red-200'
                        }`}
                      >
                        {d.is_active ? 'Active' : 'Paused'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right space-x-2">
                      <button
                        onClick={() => setRouteDriver(d)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-100"
                      >
                        <MapPinPlus className="h-3.5 w-3.5 text-purple-600" />
                        Route
                      </button>
                      <button
                        onClick={() => copyTrackingLink(d.tracking_token)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-100"
                      >
                        <Copy className="h-3.5 w-3.5 text-amber-600" />
                        Copy Link
                      </button>
                      <a
                        href={`/track/${d.tracking_token}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-100"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Open
                      </a>
                      <button
                        onClick={() => handleToggle(d)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-100"
                      >
                        {d.is_active ? (
                          <ShieldOff className="h-3.5 w-3.5 text-red-500" />
                        ) : (
                          <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                        )}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {historyDriver && (
        <div
          onClick={() => setHistoryDriver(null)}
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/40"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md h-full bg-white shadow-xl border-l border-slate-200 p-6 flex flex-col gap-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Trip History · {historyDriver.full_name}
                </h3>
                <p className="text-xs text-slate-500">{historyDriver.email}</p>
              </div>
              <button
                onClick={() => setHistoryDriver(null)}
                className="text-slate-500 hover:text-slate-900"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 text-xs">
              {(historyDriver.trip_history ?? []).length === 0 ? (
                <p className="py-8 text-center text-slate-500">No trips recorded yet.</p>
              ) : (
                (historyDriver.trip_history ?? []).map((tr) => (
                  <div key={tr.id} className="py-3 flex items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-slate-900">
                        {tr.consignment_number ?? 'Consignment'}{' '}
                        <span className="font-normal text-slate-500">· {tr.vehicle_number ?? '-'}</span>
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {new Date(tr.created_at).toLocaleString()}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold capitalize text-slate-700">
                        {tr.status}
                      </span>
                      <a
                        href={`/track/${historyDriver.tracking_token}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-amber-700 hover:underline font-medium"
                      >
                        Track
                      </a>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {routeDriver && (
        <div
          onClick={() => setRouteDriver(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Route Points: {routeDriver.full_name}
                </h3>
                <p className="text-[11px] text-slate-500">
                  {routeDriver.active_consignment_number
                    ? `Active/Assigned Consignment: ${routeDriver.active_consignment_number}`
                    : 'No active or assigned trip yet (points saved unassigned)'}
                </p>
              </div>
              <button
                onClick={() => {
                  setRouteDriver(null);
                  setShowPastCps(false);
                  setEditingCpId(null);
                }}
                className="text-slate-500 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleAddCheckpoint} className="space-y-3">
              <select
                value={cpType}
                onChange={(e) => setCpType(e.target.value as 'origin' | 'checkpoint' | 'destination')}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              >
                <option value="origin">Origin (1 km Start Lock)</option>
                <option value="checkpoint">Checkpoint (15 km Auto-Cross)</option>
                <option value="destination">Destination (2 km Stop Lock)</option>
              </select>
              {cpType === 'checkpoint' && (
                <select
                  value={cpBranch}
                  onChange={(e) => setCpBranch(e.target.value as '' | 'A' | 'B')}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
                >
                  <option value="">Common Route (Main Highway)</option>
                  <option value="A">Route A (Alternate Branch — 5 km auto-detect)</option>
                  <option value="B">Route B (Alternate Branch — 5 km auto-detect)</option>
                </select>
              )}
              <input
                required
                placeholder="Location Name (e.g. Prayagraj Warehouse)"
                value={cpName}
                onChange={(e) => setCpName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
              <div className="flex gap-2">
                <input
                  placeholder="Paste Google Maps URL (auto-extracts coords)"
                  value={gmapUrl}
                  onChange={(e) => parseGmapUrl(e.target.value)}
                  className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!navigator.geolocation) {
                      toast.error('Geolocation not supported in this browser');
                      return;
                    }
                    navigator.geolocation.getCurrentPosition(
                      (pos) => {
                        setCpLat(pos.coords.latitude.toFixed(6));
                        setCpLng(pos.coords.longitude.toFixed(6));
                        if (!cpName.trim()) setCpName('Current Location');
                        toast.success('Current location filled');
                      },
                      (err) => toast.error(`Location error: ${err.message}`),
                      { enableHighAccuracy: true, timeout: 10000 }
                    );
                  }}
                  className="shrink-0 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 px-2.5 py-2 text-xs font-medium text-amber-800 whitespace-nowrap"
                >
                  Use My Location
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  placeholder="Latitude (auto-filled from URL)"
                  value={cpLat}
                  onChange={(e) => setCpLat(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
                <input
                  placeholder="Longitude (auto-filled from URL)"
                  value={cpLng}
                  onChange={(e) => setCpLng(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
                />
              </div>
              {resolvingUrl && (
                <p className="text-xs text-amber-600">Resolving Google Maps URL...</p>
              )}
              {cpLat && cpLng && !Number.isNaN(Number(cpLat)) && !Number.isNaN(Number(cpLng)) && (
                <div ref={previewMapRef} className="h-44 w-full rounded-lg border border-slate-200 z-0" />
              )}
              <button
                type="submit"
                disabled={savingCp}
                className="w-full rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold py-2 text-sm"
              >
                {savingCp ? 'Saving...' : 'Save Route Point'}
              </button>
            </form>

            <div className="border-t border-slate-200 pt-3 space-y-2 max-h-48 overflow-y-auto">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-slate-700">
                  {showPastCps
                    ? 'All Trip Route Points (incl. Past Trips)'
                    : 'Current Trip Route (Origin → Checkpoints → Dest)'}
                </p>
                {checkpoints.some(
                  (c) =>
                    c.driver_id === routeDriver.driver_id &&
                    routeDriver.active_trip_id != null &&
                    c.trip_id !== routeDriver.active_trip_id
                ) && (
                  <button
                    type="button"
                    onClick={() => setShowPastCps((v) => !v)}
                    className="text-[11px] font-medium text-amber-700 hover:underline shrink-0"
                  >
                    {showPastCps ? 'Current trip only' : 'Show past history'}
                  </button>
                )}
              </div>
              {(() => {
                const scopedCps = checkpoints.filter((c) => {
                  if (c.driver_id !== routeDriver.driver_id) return false;
                  if (showPastCps) return true;
                  if (routeDriver.active_trip_id) return c.trip_id === routeDriver.active_trip_id;
                  return c.trip_id == null;
                });
                if (scopedCps.length === 0) {
                  return (
                    <p className="text-xs text-slate-500">
                      No route points set for this trip yet. Add Origin, Checkpoints, and Destination above.
                    </p>
                  );
                }
                return [...scopedCps]
                  .sort((a, b) => {
                    const rank = (x: DriverCheckpointRow) =>
                      x.is_origin ? 0 : x.is_destination ? 2 : 1;
                    if (rank(a) !== rank(b)) return rank(a) - rank(b);
                    return (a.sequence_order ?? 1) - (b.sequence_order ?? 1);
                  })
                  .map((c) => {
                    const isPast =
                      routeDriver.active_trip_id != null &&
                      c.trip_id !== routeDriver.active_trip_id;
                    return (
                    <div
                      key={c.id}
                      className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs ${
                        isPast ? 'border-slate-200 bg-slate-50 opacity-75' : 'border-slate-200'
                      }`}
                    >
                      <div>
                        <p className="font-medium text-slate-900">
                          {c.name}{' '}
                          <span className="text-[10px] uppercase text-purple-700">
                            ({c.is_origin ? 'Origin' : c.is_destination ? 'Destination' : `CP #${c.sequence_order ?? 1}`})
                          </span>
                          {c.branch_group && (
                            <span className="ml-1 rounded bg-indigo-50 border border-indigo-200 px-1 py-0.5 text-[9px] font-bold text-indigo-700">
                              Route {c.branch_group}
                            </span>
                          )}
                          {isPast && (
                            <span className="ml-1 rounded bg-slate-200 px-1 py-0.5 text-[9px] font-bold text-slate-600">
                              Past Trip
                            </span>
                          )}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500">
                          {c.latitude.toFixed(5)}, {c.longitude.toFixed(5)} ·{' '}
                          {c.is_skipped ? 'Skipped' : c.is_crossed ? 'Crossed' : 'Pending'}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCpId(c.id);
                            setCpType(c.is_origin ? 'origin' : c.is_destination ? 'destination' : 'checkpoint');
                            setCpBranch((c.branch_group === 'A' || c.branch_group === 'B') ? c.branch_group : '');
                            setCpName(c.name);
                            setCpLat(String(c.latitude));
                            setCpLng(String(c.longitude));
                            setCpOrder(String(c.sequence_order ?? 1));
                          }}
                          className="text-amber-600 hover:text-amber-800 p-1"
                          title="Edit"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await deleteCheckpointAction(c.id);
                            if (res.error) toast.error(res.error);
                            else toast.success('Route point deleted');
                          }}
                          className="text-red-500 hover:text-red-700 p-1"
                          title="Delete"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                  });
              })()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
