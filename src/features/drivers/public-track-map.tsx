'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Truck, Radio, ExternalLink, CheckCircle2, Clock, Trash2, MapPin } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';

export interface CheckpointItem {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  is_origin?: boolean;
  is_destination: boolean;
  is_crossed: boolean;
  crossed_at: string | null;
  branch_group?: string | null;
  is_skipped?: boolean;
}

interface TrackPoint {
  lat: number;
  lng: number;
  timestamp: string;
  source: string;
  speedMps?: number | null;
  accuracyMeters?: number | null;
}

function calcDistanceKm(points: TrackPoint[]): number {
  if (points.length < 2) return 0;
  const toRad = (d: number) => (d * Math.PI) / 180;
  let totalM = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const dLat = toRad(b.lat - a.lat);
    const dLon = toRad(b.lng - a.lng);
    const h =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
    totalM += 2 * 6371000 * Math.asin(Math.sqrt(h));
  }
  return totalM / 1000;
}

interface PublicTrackMapProps {
  token: string;
  driverId: string;
  vehicleNumber: string | null;
  initialCheckpoints: CheckpointItem[];
  tripId?: string;
}

export function PublicTrackMap({
  token,
  driverId,
  vehicleNumber,
  initialCheckpoints,
  tripId,
}: PublicTrackMapProps) {
  const storageKey = `track_history_${token}`;
  const [history, setHistory] = useState<TrackPoint[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage.getItem(storageKey);
      return raw ? (JSON.parse(raw) as TrackPoint[]) : [];
    } catch {
      return [];
    }
  });
  const [livePos, setLivePos] = useState<TrackPoint | null>(() =>
    history.length > 0 ? history[history.length - 1] : null
  );
  const [checkpoints, setCheckpoints] =
    useState<CheckpointItem[]>(initialCheckpoints);
  const [tripStatus, setTripStatus] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [lastPingAt, setLastPingAt] = useState<number | null>(null);
  const seededServerRef = useRef(false);
  const isCompleted = tripStatus === 'completed';
  const mapRef = useRef<HTMLDivElement | null>(null);
  const leafletMapRef = useRef<import('leaflet').Map | null>(null);
  const viewRef = useRef<{ center: [number, number]; zoom: number } | null>(null);
  const didInitialFitRef = useRef(false);
  const osrmCacheRef = useRef<Map<string, [number, number][]>>(new Map());

  useEffect(() => {
    if (isCompleted) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, [isCompleted]);

  const pushPoint = useCallback(
    (lat: number, lng: number, timestamp: string, source: string) => {
      const pt: TrackPoint = { lat, lng, timestamp, source };
      setLivePos(pt);
      setLastPingAt(Date.now());
      setHistory((prev) => {
        const last = prev[prev.length - 1];
        if (
          last &&
          last.lat === pt.lat &&
          last.lng === pt.lng &&
          last.timestamp === pt.timestamp
        ) {
          return prev;
        }
        const next = [...prev, pt].slice(-200);
        try {
          window.localStorage.setItem(storageKey, JSON.stringify(next));
        } catch {
          // ignore storage quota
        }
        return next;
      });
    },
    [storageKey]
  );

  useEffect(() => {
    let ws: WebSocket | null = null;
    let pollTimer: number | null = null;

    const fetchCheckpoints = () => {
      fetch(`/api/track/${encodeURIComponent(token)}`, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (typeof d?.tripStatus === 'string') {
            setTripStatus(d.tripStatus);
          }
          if (Array.isArray(d?.checkpoints)) {
            setCheckpoints(d.checkpoints as CheckpointItem[]);
          }
          if (!seededServerRef.current && Array.isArray(d?.recentPoints) && d.recentPoints.length > 0) {
            seededServerRef.current = true;
            const serverPts: TrackPoint[] = (
              d.recentPoints as Array<{
                latitude: number;
                longitude: number;
                speed_mps?: number | null;
                accuracy_meters?: number | null;
                recorded_at: string;
              }>
            ).map((p) => ({
              lat: p.latitude,
              lng: p.longitude,
              timestamp: p.recorded_at,
              source: 'Server DB',
              speedMps: p.speed_mps ?? null,
              accuracyMeters: p.accuracy_meters ?? null,
            }));
            setHistory((prev) => (prev.length === 0 ? serverPts.slice(-1000) : prev));
            setLivePos((prev) => prev ?? serverPts[serverPts.length - 1]);
          }
        })
        .catch(() => {});
    };

    // Always do one initial fetch so we pick up tripStatus & server trail immediately.
    fetchCheckpoints();

    if (isCompleted) {
      return;
    }

    const fetchLatest = () => {
      fetchCheckpoints();
      if (!tripId) return;
      fetch(
        `/api/tracking/ws?subjectType=trip&subjectId=${encodeURIComponent(tripId)}&mode=subscribe`
      )
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.latestPosition?.latitude) {
            pushPoint(
              d.latestPosition.latitude,
              d.latestPosition.longitude,
              d.latestPosition.recordedAt ?? new Date().toISOString(),
              'Redis/HTTP'
            );
          }
        })
        .catch(() => {});
    };

    if (tripId && typeof window !== 'undefined') {
      const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${wsProto}//${window.location.host}/api/tracking/ws?subjectType=trip&subjectId=${encodeURIComponent(tripId)}&mode=subscribe`;
      try {
        ws = new WebSocket(wsUrl);
        ws.onmessage = (ev) => {
          try {
            const msg = JSON.parse(String(ev.data)) as {
              point?: { latitude: number; longitude: number; recordedAt?: string };
            };
            if (msg.point && typeof msg.point.latitude === 'number') {
              pushPoint(
                msg.point.latitude,
                msg.point.longitude,
                msg.point.recordedAt ?? new Date().toISOString(),
                'WebSocket'
              );
            }
          } catch {
            // ignore malformed frame
          }
        };
      } catch {
        // Fallback to polling
      }
      fetchLatest();
      pollTimer = window.setInterval(fetchLatest, 15000);
    }

    const supabase = createClient();

    const channel = supabase
      .channel(`driver-stream:${token}`)
      .on('broadcast', { event: 'location' }, (payload) => {
        const p = payload.payload as {
          lat?: number;
          lng?: number;
          timestamp?: string;
        };
        if (typeof p.lat === 'number' && typeof p.lng === 'number') {
          pushPoint(
            p.lat,
            p.lng,
            p.timestamp ?? new Date().toISOString(),
            'Realtime'
          );
        }
      })
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'driver_checkpoints',
          filter: `driver_id=eq.${driverId}`,
        },
        async () => {
          fetchCheckpoints();
        }
      )
      .subscribe();

    return () => {
      if (ws) ws.close();
      if (pollTimer) window.clearInterval(pollTimer);
      supabase.removeChannel(channel);
    };
  }, [token, driverId, tripId, isCompleted, pushPoint]);

  useEffect(() => {
    let cancelled = false;
    async function renderMap() {
      if (!mapRef.current) return;
      const hasAny = livePos != null || checkpoints.length > 0;
      if (!hasAny) return;

      const L = (await import('leaflet')).default;
      await import('leaflet/dist/leaflet.css');
      if (cancelled || !mapRef.current) return;

      if (leafletMapRef.current) {
        const c = leafletMapRef.current.getCenter();
        viewRef.current = { center: [c.lat, c.lng], zoom: leafletMapRef.current.getZoom() };
        leafletMapRef.current.remove();
        leafletMapRef.current = null;
      }

      const center: [number, number] = viewRef.current
        ? viewRef.current.center
        : livePos
        ? [livePos.lat, livePos.lng]
        : [checkpoints[0].latitude, checkpoints[0].longitude];
      const zoom = viewRef.current ? viewRef.current.zoom : 13;

      const map = L.map(mapRef.current).setView(center, zoom);
      leafletMapRef.current = map;
      map.on('moveend zoomend', () => {
        const c = map.getCenter();
        viewRef.current = { center: [c.lat, c.lng], zoom: map.getZoom() };
      });

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap',
      }).addTo(map);

      const boundsPoints: [number, number][] = [];

      const curZoom = map.getZoom();
      const iconPx = curZoom < 8 ? 24 : curZoom <= 12 ? 32 : 40;

      // Color-coded route polylines: Green (covered), Blue (to-cover / chosen), Yellow (undecided branch), Grey (skipped)
      const commonCps = checkpoints.filter((c) => !c.branch_group);
      const branchGroups = Array.from(
        new Set(checkpoints.map((c) => c.branch_group).filter(Boolean))
      ) as string[];
      const decidedBranch = checkpoints.find((c) => c.branch_group && c.is_crossed)?.branch_group ?? null;
      const forkCp = commonCps.filter((c) => !c.is_destination).slice(-1)[0] ?? null;
      const destCp = commonCps.find((c) => c.is_destination) ?? null;

      const drawRoadPolyline = (
        coords: [number, number][],
        opts: import('leaflet').PolylineOptions
      ) => {
        if (coords.length < 2) return;
        const key = coords.map(([la, ln]) => `${la.toFixed(4)},${ln.toFixed(4)}`).join(';');
        const cached = osrmCacheRef.current.get(key);
        if (cached) {
          L.polyline(cached, opts).addTo(map);
          return;
        }
        // Draw immediately as placeholder, then snap to real road via OSRM
        const line = L.polyline(coords, opts).addTo(map);
        const query = coords.map(([la, ln]) => `${ln},${la}`).join(';');
        fetch(`https://router.project-osrm.org/route/v1/driving/${query}?overview=full&geometries=geojson`)
          .then((r) => (r.ok ? r.json() : null))
          .then((data: { routes?: Array<{ geometry?: { coordinates?: [number, number][] } }> } | null) => {
            const road = data?.routes?.[0]?.geometry?.coordinates?.map(
              ([ln, la]) => [la, ln] as [number, number]
            );
            if (road && road.length > 1) {
              osrmCacheRef.current.set(key, road);
              if (!cancelled && leafletMapRef.current === map) {
                line.setLatLngs(road);
              }
            }
          })
          .catch(() => {});
      };

      // Common leg segments (covered = green, remaining = blue)
      const commonNoDest = commonCps.filter((c) => !c.is_destination);
      for (let i = 0; i < commonNoDest.length - 1; i++) {
        const a = commonNoDest[i];
        const b = commonNoDest[i + 1];
        const covered = a.is_crossed && b.is_crossed;
        drawRoadPolyline(
          [
            [a.latitude, a.longitude],
            [b.latitude, b.longitude],
          ],
          {
            color: covered ? '#10b981' : '#2563eb',
            weight: covered ? 4 : 3.5,
            opacity: 0.9,
          }
        );
      }

      // Branch legs (Route A, Route B, ...)
      branchGroups.forEach((bg) => {
        const bPts = checkpoints.filter((c) => c.branch_group === bg);
        if (bPts.length === 0) return;
        const isSkipped = bPts.every((c) => c.is_skipped);
        const isChosen = decidedBranch === bg;
        const color = isSkipped ? '#94a3b8' : isChosen ? '#2563eb' : '#eab308';
        const dash = isChosen ? undefined : '8, 7';
        const coords: [number, number][] = [
          ...(forkCp ? ([[forkCp.latitude, forkCp.longitude]] as [number, number][]) : []),
          ...bPts.map((c) => [c.latitude, c.longitude] as [number, number]),
          ...(destCp ? ([[destCp.latitude, destCp.longitude]] as [number, number][]) : []),
        ];
        drawRoadPolyline(coords, {
          color,
          weight: isChosen ? 4 : 3,
          dashArray: dash,
          opacity: isSkipped ? 0.5 : 0.9,
        });
      });

      // If no branch groups exist, connect last common checkpoint directly to destination
      if (branchGroups.length === 0 && forkCp && destCp) {
        drawRoadPolyline(
          [
            [forkCp.latitude, forkCp.longitude],
            [destCp.latitude, destCp.longitude],
          ],
          { color: destCp.is_crossed ? '#10b981' : '#2563eb', weight: 3.5, opacity: 0.9 }
        );
      }

      checkpoints.forEach((cp, idx) => {
        const isOrigin = cp.is_origin ?? idx === 0;
        const isDest = cp.is_destination;
        boundsPoints.push([cp.latitude, cp.longitude]);

        if (isDest) {
          const whIcon = L.divIcon({
            className: '',
            html: `<div style="width:${iconPx}px;height:${iconPx}px;display:flex;align-items:center;justify-content:center;background:#0f172a;color:#ffffff;border:2px solid #ffffff;border-radius:8px;box-shadow:0 3px 8px rgba(15,23,42,0.4);">
              <svg width="${Math.round(iconPx * 0.62)}" height="${Math.round(iconPx * 0.62)}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 8.35V20a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8.35A2 2 0 0 1 3.26 6.5l8-3.2a2 2 0 0 1 1.48 0l8 3.2A2 2 0 0 1 22 8.35Z"/><path d="M6 18h12"/><path d="M6 14h12"/></svg>
            </div>`,
            iconSize: [iconPx, iconPx],
            iconAnchor: [iconPx / 2, iconPx / 2],
          });
          L.marker([cp.latitude, cp.longitude], { icon: whIcon })
            .addTo(map)
            .bindPopup(`${cp.name} (Warehouse / Destination)`);
          return;
        }

        const fillColor = cp.is_skipped
          ? '#94a3b8'
          : isOrigin
          ? '#ef4444'
          : cp.is_crossed
          ? '#10b981'
          : cp.branch_group
          ? '#eab308'
          : '#2563eb';

        L.circleMarker([cp.latitude, cp.longitude], {
          radius: isOrigin ? 9 : 6.5,
          fillColor,
          color: '#ffffff',
          weight: 2,
          fillOpacity: cp.is_skipped ? 0.55 : 0.95,
        })
          .addTo(map)
          .bindPopup(
            `${cp.name} (${
              cp.is_skipped
                ? 'Skipped'
                : isOrigin
                ? 'Origin'
                : cp.is_crossed
                ? 'Crossed'
                : cp.branch_group
                ? `Route ${cp.branch_group}`
                : 'Checkpoint'
            })`
          );
      });

      if (history.length > 1) {
        const path = history.map((h) => [h.lat, h.lng] as [number, number]);
        L.polyline(path, { color: '#10b981', weight: 4, opacity: 0.95 }).addTo(map);
      }

      if (livePos) {
        boundsPoints.push([livePos.lat, livePos.lng]);
        const truckIcon = L.divIcon({
          className: '',
          html: `<div style="position:relative;width:${iconPx}px;height:${iconPx}px;display:flex;align-items:center;justify-content:center;">
            <span class="animate-ping" style="position:absolute;inset:-3px;border-radius:9999px;background:#10b981;opacity:0.45;"></span>
            <div style="position:relative;width:${iconPx}px;height:${iconPx}px;display:flex;align-items:center;justify-content:center;background:#f59e0b;color:#0f172a;border:2px solid #ffffff;border-radius:9999px;box-shadow:0 3px 8px rgba(15,23,42,0.45);">
              <svg width="${Math.round(iconPx * 0.62)}" height="${Math.round(iconPx * 0.62)}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/></svg>
            </div>
          </div>`,
          iconSize: [iconPx, iconPx],
          iconAnchor: [iconPx / 2, iconPx / 2],
        });
        L.marker([livePos.lat, livePos.lng], { icon: truckIcon })
          .addTo(map)
          .bindPopup(
            `${vehicleNumber ?? 'Live Truck'} · ${livePos.lat.toFixed(5)}, ${livePos.lng.toFixed(5)}`
          );
      }

      if (boundsPoints.length > 1 && !didInitialFitRef.current) {
        map.fitBounds(boundsPoints, { padding: [40, 40], maxZoom: 15 });
        didInitialFitRef.current = true;
      }
    }
    renderMap();
    return () => {
      cancelled = true;
      if (leafletMapRef.current) {
        leafletMapRef.current.remove();
        leafletMapRef.current = null;
      }
    };
  }, [livePos, history, checkpoints, vehicleNumber]);

  const clearStoredHistory = () => {
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      // ignore
    }
    setHistory([]);
  };

  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-6">
      <div className="max-w-7xl mx-auto space-y-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
              <Truck className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-bold text-slate-900">
                  {isCompleted ? 'Trip Completed' : 'Live Truck Stream'} {vehicleNumber ? `· ${vehicleNumber}` : ''}
                </h1>
                {(() => {
                  if (isCompleted) {
                    return (
                      <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold uppercase text-emerald-800">
                        ✓ Trip Ended
                      </span>
                    );
                  }
                  const refMs = lastPingAt ?? (livePos ? new Date(livePos.timestamp).getTime() : null);
                  const ageSec = refMs !== null ? Math.max(0, Math.round((nowMs - refMs) / 1000)) : null;
                  const speedKmh = livePos?.speedMps != null ? livePos.speedMps * 3.6 : 0;
                  const isMoving = speedKmh > 2;
                  return (
                    <>
                      {ageSec === null ? (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-600">
                          Waiting
                        </span>
                      ) : ageSec < 30 ? (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-800">
                          ● Tracking Live ({ageSec}s ago)
                        </span>
                      ) : ageSec <= 120 ? (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-800">
                          ● Delayed ({ageSec}s ago)
                        </span>
                      ) : (
                        <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold uppercase text-rose-800">
                          ● Offline ({Math.round(ageSec / 60)}m ago)
                        </span>
                      )}
                      {ageSec !== null && ageSec <= 120 && (
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                            isMoving
                              ? 'bg-blue-100 text-blue-800'
                              : 'bg-amber-50 text-amber-800 border border-amber-200'
                          }`}
                        >
                          {isMoving ? `Moving (${speedKmh.toFixed(1)} km/h)` : 'Halted'}
                        </span>
                      )}
                    </>
                  );
                })()}
              </div>
              <p className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5">
                {isCompleted ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Radio className="h-3.5 w-3.5 text-amber-500 animate-pulse" />
                )}
                {livePos
                  ? `${livePos.lat.toFixed(5)}, ${livePos.lng.toFixed(5)} · Speed: ${
                      livePos.speedMps != null ? (livePos.speedMps * 3.6).toFixed(1) : '0.0'
                    } km/h · Accuracy: ±${
                      livePos.accuracyMeters != null ? Math.round(livePos.accuracyMeters) : '—'
                    }m · Distance: ${calcDistanceKm(history).toFixed(2)} km`
                  : isCompleted
                  ? 'Trip has ended. No live GPS stream.'
                  : 'Listening for live GPS stream...'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-red-500" /> Origin</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-slate-500" /> Checkpoint</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Destination</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-yellow-400 animate-pulse" /> Live GPS</span>
            {livePos && (
              <a
                href={`https://www.google.com/maps?q=${livePos.lat},${livePos.lng}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold px-3 py-2 text-xs"
              >
                Open in Google Maps
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 space-y-4">
            <div className="rounded-xl border border-slate-200 bg-white p-2 shadow-sm">
              <div ref={mapRef} className="h-[460px] w-full rounded-lg z-0" />
            </div>

            {checkpoints.length > 0 && (
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
                <h2 className="text-sm font-semibold text-slate-900">
                  Route Checkpoints ({checkpoints.filter((c) => !c.is_skipped && c.is_crossed).length} / {checkpoints.filter((c) => !c.is_skipped).length} Crossed)
                </h2>
                <div className="divide-y divide-slate-100">
                  {checkpoints.map((cp, idx) => (
                    <div
                      key={cp.id}
                      className={`py-2.5 flex items-center justify-between text-xs ${
                        cp.is_skipped ? 'opacity-50' : ''
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        {cp.is_crossed ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                        ) : (
                          <Clock className="h-4 w-4 text-slate-400" />
                        )}
                        <span className={`font-medium ${cp.is_skipped ? 'line-through text-slate-500' : 'text-slate-900'}`}>
                          {cp.name}{' '}
                          {(cp.is_origin ?? idx === 0)
                            ? '(Origin)'
                            : cp.is_destination
                            ? '(Destination)'
                            : ''}
                        </span>
                        {cp.branch_group && (
                          <span className="rounded bg-indigo-50 border border-indigo-200 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                            Route {cp.branch_group}
                          </span>
                        )}
                      </div>
                      <span className="text-slate-500">
                        {cp.is_skipped
                          ? 'Skipped'
                          : cp.is_crossed && cp.crossed_at
                          ? `Crossed at ${new Date(cp.crossed_at).toLocaleTimeString()}`
                          : 'Pending'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Browser-Stored Coordinate History Sidebar */}
          <aside className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col max-h-[600px]">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-amber-500" />
                <h2 className="text-sm font-semibold text-slate-900">
                  Stored Coordinates ({history.length})
                </h2>
              </div>
              {history.length > 0 && (
                <button
                  type="button"
                  onClick={clearStoredHistory}
                  className="inline-flex items-center gap-1 text-[11px] text-rose-600 hover:underline"
                >
                  <Trash2 className="h-3 w-3" /> Clear
                </button>
              )}
            </div>
            <div className="mt-3 flex-1 overflow-y-auto divide-y divide-slate-100 text-xs">
              {history.length === 0 ? (
                <p className="text-slate-500 py-6 text-center">
                  No coordinates received in this browser yet.
                </p>
              ) : (
                [...history].reverse().map((pt, idx) => (
                  <div key={`${pt.timestamp}-${idx}`} className="py-2 space-y-0.5">
                    <div className="flex items-center justify-between font-mono text-slate-900 font-semibold">
                      <span>
                        {pt.lat.toFixed(6)}, {pt.lng.toFixed(6)}
                      </span>
                      <span className="text-[10px] font-sans rounded bg-amber-50 text-amber-800 px-1.5 py-0.5">
                        {pt.source}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {new Date(pt.timestamp).toLocaleString()}
                    </div>
                  </div>
                ))
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
