'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { MapPin, Layers, ArrowLeftRight, X, Check, CheckCircle2, XCircle, ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import type { Project, ProjectAgent } from '@/types/database';
import { submitSurveyReviewAction } from '@/features/surveys/actions';
import { createClusterAction } from '@/features/clusters/actions';
import { pointInPolygon, convexHull, padPolygon } from './geo-utils';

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
  heatmap_color?: string | null;
  drop_location_name?: string | null;
  drop_latitude?: number | null;
  drop_longitude?: number | null;
}

const HEATMAP_SWATCHES = ['#8b5cf6', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899', '#ef4444', '#4f46e5', '#14b8a6'];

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
  const router = useRouter();
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<import('leaflet').Map | null>(null);
  const viewRef = useRef<{ center: [number, number]; zoom: number } | null>(null);
  const lastProjectRef = useRef<string | null>(null);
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
  const [selectTool, setSelectTool] = useState<'box' | 'oval' | 'lasso'>('box');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [clusterModalOpen, setClusterModalOpen] = useState(false);
  const [clName, setClName] = useState('');
  const [clCode, setClCode] = useState('');
  const [clColor, setClColor] = useState('#8b5cf6');
  const [clDropName, setClDropName] = useState('');
  const [clDropLat, setClDropLat] = useState('');
  const [clDropLng, setClDropLng] = useState('');
  const [savingCluster, setSavingCluster] = useState(false);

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
        const c = mapInstanceRef.current.getCenter();
        viewRef.current = { center: [c.lat, c.lng], zoom: mapInstanceRef.current.getZoom() };
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }

      const projectChanged = lastProjectRef.current !== projectFilter;
      const defaultCenter: [number, number] =
        !projectChanged && viewRef.current
          ? viewRef.current.center
          : filtered.length > 0
          ? [filtered[0].latitude, filtered[0].longitude]
          : [25.4358, 81.8463];
      const defaultZoom = !projectChanged && viewRef.current ? viewRef.current.zoom : 14;

      const map = L.map(mapContainerRef.current).setView(defaultCenter, defaultZoom);
      mapInstanceRef.current = map;
      map.on('moveend zoomend', () => {
        const c = map.getCenter();
        viewRef.current = { center: [c.lat, c.lng], zoom: map.getZoom() };
      });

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
        let shape: import('leaflet').Layer | null = null;
        let lassoPts: Array<[number, number]> = [];
        map.on('mousedown', (e) => {
          startLatLng = e.latlng;
          lassoPts = [[e.latlng.lat, e.latlng.lng]];
          if (shape) map.removeLayer(shape);
          if (selectTool === 'box') {
            shape = L.rectangle(L.latLngBounds(startLatLng, startLatLng), {
              color: '#2563eb',
              weight: 2,
              dashArray: '5,5',
              fillOpacity: 0.15,
            }).addTo(map);
          } else if (selectTool === 'oval') {
            shape = L.polygon([[e.latlng.lat, e.latlng.lng]], {
              color: '#2563eb',
              weight: 2,
              dashArray: '5,5',
              fillOpacity: 0.15,
            }).addTo(map);
          } else {
            shape = L.polyline(lassoPts, {
              color: '#2563eb',
              weight: 2.5,
              dashArray: '5,5',
            }).addTo(map);
          }
        });
        map.on('mousemove', (e) => {
          if (!startLatLng || !shape) return;
          if (selectTool === 'box') {
            (shape as import('leaflet').Rectangle).setBounds(L.latLngBounds(startLatLng, e.latlng));
          } else if (selectTool === 'oval') {
            const cLat = (startLatLng.lat + e.latlng.lat) / 2;
            const cLng = (startLatLng.lng + e.latlng.lng) / 2;
            const rLat = Math.abs(e.latlng.lat - startLatLng.lat) / 2;
            const rLng = Math.abs(e.latlng.lng - startLatLng.lng) / 2;
            const pts: Array<[number, number]> = [];
            for (let k = 0; k < 36; k++) {
              const t = (k / 36) * Math.PI * 2;
              pts.push([cLat + Math.sin(t) * rLat, cLng + Math.cos(t) * rLng]);
            }
            (shape as import('leaflet').Polygon).setLatLngs(pts);
          } else {
            lassoPts.push([e.latlng.lat, e.latlng.lng]);
            (shape as import('leaflet').Polyline).setLatLngs(lassoPts);
          }
        });
        map.on('mouseup', (e) => {
          if (!startLatLng) return;
          let inside: string[] = [];
          if (selectTool === 'box') {
            const b = L.latLngBounds(startLatLng, e.latlng);
            inside = filtered.filter((s) => b.contains([s.latitude, s.longitude])).map((s) => s.id);
          } else if (selectTool === 'oval') {
            const cLat = (startLatLng.lat + e.latlng.lat) / 2;
            const cLng = (startLatLng.lng + e.latlng.lng) / 2;
            const rLat = Math.max(1e-7, Math.abs(e.latlng.lat - startLatLng.lat) / 2);
            const rLng = Math.max(1e-7, Math.abs(e.latlng.lng - startLatLng.lng) / 2);
            inside = filtered
              .filter((s) => ((s.latitude - cLat) / rLat) ** 2 + ((s.longitude - cLng) / rLng) ** 2 <= 1)
              .map((s) => s.id);
          } else {
            if (lassoPts.length >= 3) {
              inside = filtered
                .filter((s) => pointInPolygon(s.latitude, s.longitude, lassoPts))
                .map((s) => s.id);
            }
          }
          setSelectedIds(inside);
          toast.success(`Selected ${inside.length} location(s)`);
          startLatLng = null;
          lassoPts = [];
          if (shape) {
            map.removeLayer(shape);
            shape = null;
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
            const color = cl.heatmap_color || palette[ci % palette.length];
            const rawCoords: Array<[number, number]> = pts.map((p) => [p.latitude, p.longitude]);
            if (rawCoords.length >= 3) {
              const hull = padPolygon(convexHull(rawCoords), 1.2);
              const outerHull = padPolygon(convexHull(rawCoords), 1.38);
              L.polygon(outerHull, {
                stroke: false,
                fillColor: color,
                fillOpacity: 0.1,
              }).addTo(map);
              L.polygon(hull, {
                color,
                weight: 2,
                dashArray: '6, 5',
                fillColor: color,
                fillOpacity: 0.16,
              }).addTo(map);
            } else {
              const maxDistM = pts.reduce(
                (m, p) => Math.max(m, map.distance([avgLat, avgLng], [p.latitude, p.longitude])),
                0
              );
              L.circle([avgLat, avgLng], {
                radius: Math.max(180, maxDistM + 140),
                color,
                weight: 2,
                dashArray: '6, 5',
                fillColor: color,
                fillOpacity: 0.16,
              }).addTo(map);
            }
            // Per-pole soft heat spots so density truly reflects every location
            pts.forEach((p) => {
              L.circle([p.latitude, p.longitude], {
                radius: 75,
                stroke: false,
                fillColor: color,
                fillOpacity: 0.28,
              }).addTo(map);
            });
            // Clean floating cluster label pill
            L.marker([avgLat, avgLng], {
              interactive: false,
              icon: L.divIcon({
                className: '',
                html: `<div style="transform:translate(-50%,-50%);white-space:nowrap;background:rgba(255,255,255,0.95);border:1.5px solid ${color};color:#0f172a;padding:3px 9px;border-radius:9999px;font-size:11px;font-weight:700;box-shadow:0 2px 8px rgba(15,23,42,0.18);display:inline-flex;align-items:center;gap:5px;"><span style="width:8px;height:8px;border-radius:9999px;background:${color};display:inline-block;"></span>${cl.name} · ${pts.length}</div>`,
              }),
            }).addTo(map);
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

      if (bounds.length > 1 && projectChanged) {
        map.fitBounds(bounds, { padding: [40, 40] });
      }
      lastProjectRef.current = projectFilter;
    }

    initMap();

    return () => {
      cancelled = true;
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, [filtered, projectFilter, satellite, shiftingMode, suggestedCoords, selectMode, selectTool, selectedIds, showHeatmap, clusters, clusterLocations]);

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

      {(selectMode || selectedIds.length > 0) && (() => {
        const picked = filtered.filter((s) => selectedIds.includes(s.id));
        const projSet = new Set(
          picked.map(
            (s) =>
              s.project_id ??
              assignments.find((a) => a.agent_id === s.agent_id)?.project_id ??
              null
          )
        );
        const notApproved = picked.filter((s) => s.review_status !== 'approved');
        const singleProject = projSet.size === 1 && !projSet.has(null);
        const canCreate = picked.length > 0 && singleProject && notApproved.length === 0;
        return (
          <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs text-blue-900 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {selectMode && (
                <div className="inline-flex rounded-md border border-blue-300 bg-white overflow-hidden">
                  {(['box', 'oval', 'lasso'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setSelectTool(t)}
                      className={`px-2.5 py-1 text-[11px] font-semibold capitalize ${
                        selectTool === t ? 'bg-blue-600 text-white' : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              )}
              <span>
                <strong>{picked.length}</strong> selected
                {picked.length > 0 && !singleProject && (
                  <span className="ml-2 text-rose-700 font-semibold">· Mixed projects!</span>
                )}
                {picked.length > 0 && notApproved.length > 0 && (
                  <span className="ml-2 text-amber-800 font-semibold">
                    · {notApproved.length} not approved
                  </span>
                )}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {notApproved.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const approvedOnly = picked.filter((s) => s.review_status === 'approved').map((s) => s.id);
                    setSelectedIds(approvedOnly);
                    toast.success(`Kept ${approvedOnly.length} approved pin(s)`);
                  }}
                  className="rounded border border-amber-300 bg-amber-50 hover:bg-amber-100 px-2.5 py-1 text-[11px] font-semibold text-amber-800"
                >
                  Keep Approved Only
                </button>
              )}
              {picked.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    if (!singleProject) {
                      toast.error('All selected locations must belong to the same project');
                      return;
                    }
                    if (notApproved.length > 0) {
                      toast.error(`${notApproved.length} selected pin(s) are not approved yet`);
                      return;
                    }
                    setClusterModalOpen(true);
                  }}
                  className={`rounded px-3 py-1 text-[11px] font-semibold text-white ${
                    canCreate ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-slate-400 cursor-not-allowed'
                  }`}
                >
                  Create Cluster ({picked.length})
                </button>
              )}
              {picked.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="text-slate-600 hover:underline px-1"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        );
      })()}

      {clusterModalOpen && (
        <div
          onClick={() => setClusterModalOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Create Cluster ({selectedIds.length} approved pins)
              </h3>
              <button onClick={() => setClusterModalOpen(false)} className="text-slate-500 hover:text-slate-900">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <input
                placeholder="Cluster Name (required)"
                value={clName}
                onChange={(e) => setClName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
              <input
                placeholder="Cluster Code (optional)"
                value={clCode}
                onChange={(e) => setClCode(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
              <div>
                <p className="font-semibold text-slate-700 mb-1.5">Heatmap Color</p>
                <div className="flex flex-wrap items-center gap-2">
                  {HEATMAP_SWATCHES.map((sw) => (
                    <button
                      key={sw}
                      type="button"
                      onClick={() => setClColor(sw)}
                      className={`h-6 w-6 rounded-full border-2 ${clColor === sw ? 'border-slate-900 scale-110' : 'border-white shadow'}`}
                      style={{ backgroundColor: sw }}
                    />
                  ))}
                  <input
                    type="color"
                    value={clColor}
                    onChange={(e) => setClColor(e.target.value)}
                    className="h-6 w-8 rounded border border-slate-300 cursor-pointer"
                  />
                </div>
              </div>
              <div className="border-t border-slate-100 pt-3 space-y-2">
                <div className="flex items-center justify-between">
                  <p className="font-semibold text-slate-700">Drop Point Location (Optional)</p>
                  <button
                    type="button"
                    onClick={() => {
                      if (!navigator.geolocation) {
                        toast.error('Geolocation not supported');
                        return;
                      }
                      navigator.geolocation.getCurrentPosition(
                        (pos) => {
                          setClDropLat(pos.coords.latitude.toFixed(6));
                          setClDropLng(pos.coords.longitude.toFixed(6));
                          if (!clDropName.trim()) setClDropName('Current Location');
                        },
                        (err) => toast.error(err.message)
                      );
                    }}
                    className="text-[11px] font-semibold text-amber-700 hover:underline"
                  >
                    Use My Location
                  </button>
                </div>
                <input
                  placeholder="Drop location name"
                  value={clDropName}
                  onChange={(e) => setClDropName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-900"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    placeholder="Drop latitude"
                    value={clDropLat}
                    onChange={(e) => setClDropLat(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-xs text-slate-900"
                  />
                  <input
                    placeholder="Drop longitude"
                    value={clDropLng}
                    onChange={(e) => setClDropLng(e.target.value)}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-xs text-slate-900"
                  />
                </div>
              </div>
              <button
                type="button"
                disabled={savingCluster}
                onClick={async () => {
                  const first = filtered.find((s) => selectedIds.includes(s.id));
                  const projectId =
                    first?.project_id ??
                    assignments.find((a) => a.agent_id === first?.agent_id)?.project_id;
                  if (!projectId) {
                    toast.error('Could not resolve project ID');
                    return;
                  }
                  if (clName.trim().length < 2) {
                    toast.error('Cluster name is required');
                    return;
                  }
                  setSavingCluster(true);
                  const res = await createClusterAction({
                    project_id: projectId,
                    name: clName.trim(),
                    code: clCode.trim() || undefined,
                    survey_ids: selectedIds,
                    heatmap_color: clColor,
                    drop_location_name: clDropName.trim() || undefined,
                    drop_latitude: clDropLat.trim() ? Number(clDropLat.trim()) : null,
                    drop_longitude: clDropLng.trim() ? Number(clDropLng.trim()) : null,
                  });
                  setSavingCluster(false);
                  if (res.error) {
                    toast.error(res.error);
                    return;
                  }
                  toast.success(`Cluster "${clName.trim()}" created with ${selectedIds.length} poles`);
                  setClusterModalOpen(false);
                  setClName('');
                  setClCode('');
                  setClDropName('');
                  setClDropLat('');
                  setClDropLng('');
                  setSelectedIds([]);
                  setSelectMode(false);
                  setShowHeatmap(true);
                  router.refresh();
                }}
                className="w-full rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-semibold py-2 text-sm"
              >
                {savingCluster ? 'Creating...' : 'Create Cluster'}
              </button>
            </div>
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
