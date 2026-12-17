'use client';

import { useEffect, useRef, useState } from 'react';
import { Truck, Radio, ExternalLink, CheckCircle2, Clock } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';

export interface CheckpointItem {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  is_destination: boolean;
  is_crossed: boolean;
  crossed_at: string | null;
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
  const [livePos, setLivePos] = useState<{
    lat: number;
    lng: number;
    timestamp: string;
  } | null>(null);
  const [checkpoints, setCheckpoints] =
    useState<CheckpointItem[]>(initialCheckpoints);
  const mapRef = useRef<HTMLDivElement | null>(null);
  const leafletMapRef = useRef<import('leaflet').Map | null>(null);

  useEffect(() => {
    // Authenticated Trip WebSocket subscriber (Redis Pub/Sub) when tripId is provided
    let ws: WebSocket | null = null;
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
              setLivePos({
                lat: msg.point.latitude,
                lng: msg.point.longitude,
                timestamp: msg.point.recordedAt ?? new Date().toISOString(),
              });
            }
          } catch {
            // ignore malformed frame
          }
        };
      } catch {
        // Fallback to HTTP recovery / Realtime
      }

      // Initial latest-position recovery
      fetch(`/api/tracking/ws?subjectType=trip&subjectId=${encodeURIComponent(tripId)}&mode=subscribe`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (d?.latestPosition?.latitude) {
            setLivePos({
              lat: d.latestPosition.latitude,
              lng: d.latestPosition.longitude,
              timestamp: d.latestPosition.recordedAt ?? new Date().toISOString(),
            });
          }
        })
        .catch(() => {});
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
          setLivePos({
            lat: p.lat,
            lng: p.lng,
            timestamp: p.timestamp ?? new Date().toISOString(),
          });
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
          const { data } = await supabase
            .from('driver_checkpoints')
            .select('*')
            .eq('driver_id', driverId)
            .order('sequence_order', { ascending: true });
          if (data) setCheckpoints(data as CheckpointItem[]);
        }
      )
      .subscribe();

    return () => {
      if (ws) ws.close();
      supabase.removeChannel(channel);
    };
  }, [token, driverId, tripId]);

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
        leafletMapRef.current.remove();
        leafletMapRef.current = null;
      }

      const center: [number, number] = livePos
        ? [livePos.lat, livePos.lng]
        : [checkpoints[0].latitude, checkpoints[0].longitude];

      const map = L.map(mapRef.current).setView(center, 13);
      leafletMapRef.current = map;

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap',
      }).addTo(map);

      checkpoints.forEach((cp) => {
        L.circleMarker([cp.latitude, cp.longitude], {
          radius: cp.is_destination ? 10 : 7,
          fillColor: cp.is_crossed ? '#10b981' : '#64748b',
          color: '#ffffff',
          weight: 2,
          fillOpacity: 0.9,
        })
          .addTo(map)
          .bindPopup(
            `${cp.name} (${cp.is_crossed ? 'Crossed' : 'Pending'})`
          );
      });

      if (livePos) {
        L.circleMarker([livePos.lat, livePos.lng], {
          radius: 11,
          fillColor: '#d97706',
          color: '#ffffff',
          weight: 3,
          fillOpacity: 1,
        })
          .addTo(map)
          .bindPopup(vehicleNumber ?? 'Live Truck')
          .openPopup();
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
  }, [livePos, checkpoints, vehicleNumber]);

  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-8">
      <div className="max-w-4xl mx-auto space-y-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
              <Truck className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900">
                Live Truck Stream {vehicleNumber ? `· ${vehicleNumber}` : ''}
              </h1>
              <p className="text-xs text-slate-500 flex items-center gap-1.5">
                <Radio className="h-3.5 w-3.5 text-emerald-600 animate-pulse" />
                {livePos
                  ? `Streaming live · ${new Date(livePos.timestamp).toLocaleTimeString()}`
                  : 'Listening for live GPS stream...'}
              </p>
            </div>
          </div>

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

        <div className="rounded-xl border border-slate-200 bg-white p-2 shadow-sm">
          <div ref={mapRef} className="h-[460px] w-full rounded-lg z-0" />
        </div>

        {checkpoints.length > 0 && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">
              Route Checkpoints ({checkpoints.filter((c) => c.is_crossed).length} / {checkpoints.length} Crossed)
            </h2>
            <div className="divide-y divide-slate-100">
              {checkpoints.map((cp) => (
                <div key={cp.id} className="py-2.5 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    {cp.is_crossed ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    ) : (
                      <Clock className="h-4 w-4 text-slate-400" />
                    )}
                    <span className="font-medium text-slate-900">
                      {cp.name} {cp.is_destination ? '(Destination)' : ''}
                    </span>
                  </div>
                  <span className="text-slate-500">
                    {cp.is_crossed && cp.crossed_at
                      ? `Crossed at ${new Date(cp.crossed_at).toLocaleTimeString()}`
                      : 'Pending'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
