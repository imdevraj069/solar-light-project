'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { MapPin, Layers, ArrowLeftRight, X, Check, CheckCircle2, XCircle, ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import type { Project, ProjectAgent } from '@/types/database';
import { submitSurveyReviewAction } from '@/features/surveys/actions';

export interface MapSurveyItem {
  id: string;
  pole_id: string;
  site_name: string | null;
  latitude: number;
  longitude: number;
  suggested_latitude?: number | null;
  suggested_longitude?: number | null;
  review_status: string;
  project_id: string | null;
  agent_id: string;
  survey_media?: { drive_file_id: string | null }[];
}

interface MapClusterItem {
  id: string;
  name: string;
  drop_location_name?: string | null;
  drop_latitude?: number | null;
  drop_longitude?: number | null;
}

interface LocationsMapClientProps {
  surveys: MapSurveyItem[];
  projects: Pick<Project, 'id' | 'name'>[];
  assignments: ProjectAgent[];
  clusters?: MapClusterItem[];
  clusterLocations?: Array<{ cluster_id: string; survey_id: string }>;
}

const STATUS_COLORS: Record<string, string> = {
  approved: '#10b981',
  submitted: '#f59e0b',
  under_review: '#3b82f6',
  shifting_requested: '#a855f7',
  rejected: '#ef4444',
};

export function LocationsMapClient({
  surveys,
  projects,
  assignments,
  clusters = [],
  clusterLocations = [],
}: LocationsMapClientProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<import('leaflet').Map | null>(null);
  const [projectFilter, setProjectFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [satellite, setSatellite] = useState(false);

  const [selectedSurvey, setSelectedSurvey] = useState<MapSurveyItem | null>(null);
  const [shiftingMode, setShiftingMode] = useState(false);
  const [suggestedCoords, setSuggestedCoords] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const [shiftReason, setShiftReason] = useState('');
  const [savingShift, setSavingShift] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showHeatmap, setShowHeatmap] = useState(false);

  const filtered = useMemo(() => {
    return surveys.filter((s) => {
      const effectiveProjectId =
        s.project_id ??
        assignments.find((a) => a.agent_id === s.agent_id)?.project_id ??
        null;
      if (projectFilter !== 'all' && effectiveProjectId !== projectFilter) {
        return false;
      }
      if (statusFilter !== 'all' && s.review_status !== statusFilter) {
        return false;
      }
      return Number.isFinite(s.latitude) && Number.isFinite(s.longitude);
    });
  }, [surveys, assignments, projectFilter, statusFilter]);

  useEffect(() => {
    let cancelled = false;

    async function initMap() {
      if (!mapContainerRef.current) return;
      const L = (await import('leaflet')).default;
      await import('leaflet/dist/leaflet.css');

      if (cancelled || !mapContainerRef.current) return;

      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }

      const defaultCenter: [number, number] =
        filtered.length > 0
          ? [filtered[0].latitude, filtered[0].longitude]
          : [25.4358, 81.8463];

      const map = L.map(mapContainerRef.current).setView(defaultCenter, 14);
      mapInstanceRef.current = map;

      setTimeout(() => map.invalidateSize(), 100);

      const tileUrl = satellite
        ? 'https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}'
        : 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';

      L.tileLayer(tileUrl, {
        maxZoom: 19,
        attribution: satellite ? 'Google Satellite' : '&copy; OpenStreetMap',
      }).addTo(map);

      const bounds: [number, number][] = [];

      filtered.forEach((s) => {
        const color = STATUS_COLORS[s.review_status] ?? '#f59e0b';
        const isPicked = selectedIds.includes(s.id);
        const pinIcon = L.divIcon({
          className: '',
          html: `<svg width="26" height="34" viewBox="0 0 26 34" fill="none" xmlns="http://www.w3.org/2000/svg" style="filter:drop-shadow(0 2px 3px rgba(0,0,0,0.35))${isPicked ? ' drop-shadow(0 0 6px #2563eb)' : ''}">
            <path d="M13 0C5.82 0 0 5.82 0 13C0 22.75 13 34 13 34C13 34 26 22.75 26 13C26 5.82 20.18 0 13 0Z" fill="${isPicked ? '#2563eb' : color}" stroke="#ffffff" stroke-width="2"/>
            <circle cx="13" cy="13" r="4.5" fill="#ffffff"/>
          </svg>`,
          iconSize: [26, 34],
          iconAnchor: [13, 34],
        });
        const marker = L.marker([s.latitude, s.longitude], { icon: pinIcon }).addTo(map);

        marker.on('click', () => {
          setSelectedSurvey(s);
          setShiftingMode(false);
          setSuggestedCoords(null);
        });

        if (
          s.review_status === 'shifting_requested' &&
          s.suggested_latitude != null &&
          s.suggested_longitude != null
        ) {
          L.polyline(
            [
              [s.latitude, s.longitude],
              [s.suggested_latitude, s.suggested_longitude],
            ],
            {
              color: '#7c3aed',
              weight: 2.5,
              dashArray: '6, 6',
            }
          ).addTo(map);

          L.circleMarker([s.suggested_latitude, s.suggested_longitude], {
            radius: 8,
            fillColor: '#7c3aed',
            color: '#ffffff',
            weight: 2,
            opacity: 1,
            fillOpacity: 0.9,
          })
            .addTo(map)
            .bindPopup(`Suggested Relocation for ${s.pole_id}`);
        }

        bounds.push([s.latitude, s.longitude]);
      });

      if (suggestedCoords) {
        L.circleMarker([suggestedCoords.lat, suggestedCoords.lng], {
          radius: 10,
          fillColor: '#7c3aed',
          color: '#ffffff',
          weight: 3,
          opacity: 1,
          fillOpacity: 1,
        })
          .addTo(map)
          .bindPopup('Suggested Shifting Location')
          .openPopup();
      }

      if (shiftingMode) {
        map.on('click', (e: import('leaflet').LeafletMouseEvent) => {
          setSuggestedCoords({ lat: e.latlng.lat, lng: e.latlng.lng });
        });
      }

      if (selectMode) {
        map.dragging.disable();
        let startLatLng: import('leaflet').LatLng | null = null;
        let box: import('leaflet').Rectangle | null = null;
        map.on('mousedown', (e) => {
          startLatLng = e.latlng;
          if (box) map.removeLayer(box);
          box = L.rectangle(L.latLngBounds(startLatLng, startLatLng), {
            color: '#2563eb',
            weight: 2,
            dashArray: '5,5',
            fillOpacity: 0.15,
          }).addTo(map);
        });
        map.on('mousemove', (e) => {
          if (startLatLng && box) {
            box.setBounds(L.latLngBounds(startLatLng, e.latlng));
          }
        });
        map.on('mouseup', (e) => {
          if (!startLatLng) return;
          const b = L.latLngBounds(startLatLng, e.latlng);
          const inside = filtered
            .filter((s) => b.contains([s.latitude, s.longitude]))
            .map((s) => s.id);
          setSelectedIds(inside);
          toast.success(`Selected ${inside.length} location(s)`);
          startLatLng = null;
          if (box) {
            map.removeLayer(box);
            box = null;
          }
        });
      }

      if (showHeatmap && clusters.length > 0) {
        const palette = ['#8b5cf6', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899', '#ef4444'];
        clusters.forEach((cl, ci) => {
          const memberIds = new Set(
            clusterLocations.filter((l) => l.cluster_id === cl.id).map((l) => l.survey_id)
          );
          const pts = filtered.filter((s) => memberIds.has(s.id));
          if (pts.length > 0) {
            const avgLat = pts.reduce((a, p) => a + p.latitude, 0) / pts.length;
            const avgLng = pts.reduce((a, p) => a + p.longitude, 0) / pts.length;
            const color = palette[ci % palette.length];
            const radiusM = Math.max(250, Math.min(2000, pts.length * 45));
            L.circle([avgLat, avgLng], {
              radius: radiusM,
              color,
              weight: 1.5,
              fillColor: color,
              fillOpacity: 0.22,
            })
              .addTo(map)
              .bindTooltip(`${cl.name} · ${pts.length} pole(s)`);
          }
          if (cl.drop_latitude != null && cl.drop_longitude != null) {
            L.circleMarker([cl.drop_latitude, cl.drop_longitude], {
              radius: 9,
              fillColor: '#4f46e5',
              color: '#ffffff',
              weight: 2.5,
              fillOpacity: 0.95,
            })
              .addTo(map)
              .bindPopup(`Drop Location: ${cl.drop_location_name || cl.name}`);
          }
        });
      }

      if (bounds.length > 1 && !selectMode) {
        map.fitBounds(bounds, { padding: [40, 40] });
      }
    }

    initMap();

    return () => {
      cancelled = true;
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, [filtered, satellite, shiftingMode, suggestedCoords, selectMode, selectedIds, showHeatmap, clusters, clusterLocations]);

  async function handleSaveShifting() {
    if (!selectedSurvey || !suggestedCoords) {
      toast.error('Click on the map to mark the suggested shifting location');
      return;
    }
    setSavingShift(true);
    const res = await submitSurveyReviewAction({
      survey_id: selectedSurvey.id,
      decision: 'shifting_requested',
      reason: shiftReason || 'Shifting requested via map',
      suggested_latitude: suggestedCoords.lat,
      suggested_longitude: suggestedCoords.lng,
    });
    setSavingShift(false);

    if (res.error) {
      toast.error(res.error);
      return;
    }

    toast.success('Shifting location saved');
    setShiftingMode(false);
    setSuggestedCoords(null);
    setShiftReason('');
    setSelectedSurvey(null);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Locations Map</h1>
          <p className="text-sm text-slate-500">
            Interactive Leaflet map showing {filtered.length} surveyed poles.
            Click any pin to inspect or request shifting.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800"
          >
            <option value="all">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800"
          >
            <option value="all">All Statuses</option>
            <option value="submitted">Submitted</option>
            <option value="under_review">Under Review</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
            <option value="shifting_requested">Shifting Requested</option>
          </select>

          <button
            onClick={() => setSatellite((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Layers className="h-3.5 w-3.5 text-amber-600" />
            {satellite ? 'Street View' : 'Satellite View'}
          </button>

          <button
            onClick={() => setSelectMode((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition ${
              selectMode
                ? 'border-blue-600 bg-blue-600 text-white'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {selectMode ? 'Exit Select Mode' : 'Drag to Select'}
          </button>

          <button
            onClick={() => setShowHeatmap((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition ${
              showHeatmap
                ? 'border-purple-600 bg-purple-600 text-white'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {showHeatmap ? 'Hide Heatmap' : 'Cluster Heatmap'}
          </button>
        </div>
      </div>

      {(selectMode || selectedIds.length > 0) && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs text-blue-900 flex flex-wrap items-center justify-between gap-2">
          <span>
            {selectMode ? (
              <><strong>Drag-to-Select Active:</strong> Drag a box on the map to select pins.</>
            ) : (
              <><strong>{selectedIds.length}</strong> location(s) selected.</>
            )}
            {selectMode && selectedIds.length > 0 && ` (${selectedIds.length} selected)`}
          </span>
          <div className="flex items-center gap-3">
            {selectedIds.length > 0 && (
              <a
                href="/admin/clusters"
                className="font-semibold text-blue-700 hover:underline"
              >
                Open Clusters →
              </a>
            )}
            {selectedIds.length > 0 && (
              <button
                onClick={() => setSelectedIds([])}
                className="text-slate-600 hover:underline"
              >
                Clear
              </button>
            )}
          </div>
        </div>
      )}

      {shiftingMode && (
        <div className="rounded-lg border border-purple-300 bg-purple-50 px-4 py-2.5 text-xs text-purple-900 flex items-center justify-between">
          <span>
            <strong>Shifting Mode Active:</strong> Click anywhere on the map to
            mark the suggested new location for{' '}
            <strong>{selectedSurvey?.pole_id}</strong>.
          </span>
          <button
            onClick={() => {
              setShiftingMode(false);
              setSuggestedCoords(null);
            }}
            className="text-purple-700 hover:underline font-medium"
          >
            Cancel
          </button>
        </div>
      )}

      <div className="rounded-xl border border-slate-200 bg-white p-2 shadow-sm">
        <div
          ref={mapContainerRef}
          className="h-[520px] w-full rounded-lg z-0"
        />
      </div>

      {selectedSurvey && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              {selectedSurvey.survey_media?.[0]?.drive_file_id ? (
                <a
                  href={`https://drive.google.com/file/d/${selectedSurvey.survey_media[0].drive_file_id}/view`}
                  target="_blank"
                  rel="noreferrer"
                  className="shrink-0 block rounded-lg overflow-hidden border border-slate-200 bg-slate-100 w-24 h-20"
                  title="Open full image in Google Drive"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`https://drive.google.com/thumbnail?id=${selectedSurvey.survey_media[0].drive_file_id}&sz=w400`}
                    alt={selectedSurvey.pole_id}
                    className="w-full h-full object-cover"
                  />
                </a>
              ) : (
                <div className="shrink-0 rounded-lg border border-slate-200 bg-slate-50 w-24 h-20 flex items-center justify-center text-[10px] text-slate-400">
                  No photo
                </div>
              )}
              <div>
                <h3 className="font-semibold text-slate-900">
                  {selectedSurvey.pole_id}{' '}
                  <span className="text-xs font-normal text-slate-500 capitalize">
                    ({selectedSurvey.review_status.replace('_', ' ')})
                  </span>
                </h3>
                {selectedSurvey.site_name && (
                  <p className="text-xs text-slate-600">{selectedSurvey.site_name}</p>
                )}
                <p className="text-xs font-mono text-slate-500">
                  Current: {selectedSurvey.latitude.toFixed(6)},{' '}
                  {selectedSurvey.longitude.toFixed(6)}
                </p>
                {selectedSurvey.survey_media?.[0]?.drive_file_id && (
                  <a
                    href={`https://drive.google.com/file/d/${selectedSurvey.survey_media[0].drive_file_id}/view`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] text-amber-700 hover:underline mt-1"
                  >
                    View full photo <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!shiftingMode && (
                <>
                  <button
                    disabled={savingShift}
                    onClick={async () => {
                      setSavingShift(true);
                      const res = await submitSurveyReviewAction({
                        survey_id: selectedSurvey.id,
                        decision: 'approved',
                        reason: shiftReason || 'Approved from Locations Map',
                      });
                      setSavingShift(false);
                      if (res.error) toast.error(res.error);
                      else {
                        toast.success(`Approved ${selectedSurvey.pole_id}`);
                        setSelectedSurvey({ ...selectedSurvey, review_status: 'approved' });
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white px-3 py-1.5 text-xs font-medium"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Approve
                  </button>
                  <button
                    disabled={savingShift}
                    onClick={async () => {
                      setSavingShift(true);
                      const res = await submitSurveyReviewAction({
                        survey_id: selectedSurvey.id,
                        decision: 'rejected',
                        reason: shiftReason || 'Rejected from Locations Map',
                      });
                      setSavingShift(false);
                      if (res.error) toast.error(res.error);
                      else {
                        toast.success(`Rejected ${selectedSurvey.pole_id}`);
                        setSelectedSurvey({ ...selectedSurvey, review_status: 'rejected' });
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-red-50 hover:bg-red-100 border border-red-200 disabled:opacity-50 text-red-700 px-3 py-1.5 text-xs font-medium"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    Reject
                  </button>
                  <button
                    onClick={() => setShiftingMode(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white px-3 py-1.5 text-xs font-medium"
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5" />
                    Request Shifting (Mark on Map)
                  </button>
                </>
              )}
              <button
                onClick={() => {
                  setSelectedSurvey(null);
                  setShiftingMode(false);
                  setSuggestedCoords(null);
                }}
                className="text-slate-500 hover:text-slate-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {shiftingMode && (
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
              <span className="text-xs font-mono text-purple-700">
                {suggestedCoords
                  ? `Suggested: ${suggestedCoords.lat.toFixed(6)}, ${suggestedCoords.lng.toFixed(6)}`
                  : 'Click map to set coordinates...'}
              </span>
              <input
                placeholder="Reason for shifting..."
                value={shiftReason}
                onChange={(e) => setShiftReason(e.target.value)}
                className="flex-1 min-w-[200px] rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-900"
              />
              <button
                disabled={savingShift || !suggestedCoords}
                onClick={handleSaveShifting}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white px-3 py-1.5 text-xs font-medium"
              >
                <Check className="h-3.5 w-3.5" />
                {savingShift ? 'Saving...' : 'Confirm Shifting'}
              </button>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <MapPin className="h-3.5 w-3.5 text-emerald-500" /> Approved
        </span>
        <span className="inline-flex items-center gap-1.5">
          <MapPin className="h-3.5 w-3.5 text-amber-500" /> Submitted
        </span>
        <span className="inline-flex items-center gap-1.5">
          <MapPin className="h-3.5 w-3.5 text-purple-500" /> Shifting Requested
        </span>
        <span className="inline-flex items-center gap-1.5">
          <MapPin className="h-3.5 w-3.5 text-red-500" /> Rejected
        </span>
      </div>

      {/* Fetched Locations List */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
        <h2 className="text-sm font-semibold text-slate-900">
          Fetched Locations ({filtered.length})
        </h2>
        {filtered.length === 0 ? (
          <p className="text-xs text-slate-500">
            No locations fetched for the current filter.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {filtered.map((s) => {
              const color = STATUS_COLORS[s.review_status] ?? '#f59e0b';
              return (
                <button
                  key={s.id}
                  onClick={() => {
                    setSelectedSurvey(s);
                    mapInstanceRef.current?.setView(
                      [s.latitude, s.longitude],
                      16
                    );
                  }}
                  className="text-left rounded-lg border border-slate-200 hover:border-amber-400 p-3 flex items-center gap-3 transition"
                >
                  <span
                    className="h-3 w-3 rounded-full shrink-0"
                    style={{ backgroundColor: color }}
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 truncate">
                      {s.pole_id}
                    </p>
                    <p className="text-[11px] font-mono text-slate-500">
                      {s.latitude.toFixed(6)}, {s.longitude.toFixed(6)}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
