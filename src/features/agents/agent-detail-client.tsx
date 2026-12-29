"use client";

import "leaflet/dist/leaflet.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { LocateFixed, MapPin, Navigation, RefreshCw } from "lucide-react";

interface Point {
  lat: number;
  lng: number;
  accuracy_m: number | null;
  speed_mps: number | null;
  recorded_at: string;
}

interface ProjectStat {
  project_id: string;
  name: string;
  code: string;
  total: number;
  approved: number;
  pending: number;
  rejected: number;
}

interface SurveyRow {
  id: string;
  project_id: string;
  village_name: string | null;
  pole_id: string | null;
  review_status: string;
  rejection_reason: string | null;
  admin_note: string | null;
  required_action: string | null;
  created_at: string;
}

interface AgentPayload {
  agent: { id: string; full_name: string | null; email: string; phone: string | null; status: string };
  selectedDate: string;
  availableDates: string[];
  dayDistanceKm: number;
  dayShifts: Array<{ id: string; status: string; started_at: string; ended_at: string | null; total_distance_km: number }>;
  points: Point[];
  projects: ProjectStat[];
  surveys: SurveyRow[];
}

export function AgentDetailClient({ agentId }: { agentId: string }) {
  const [data, setData] = useState<AgentPayload | null>(null);
  const [date, setDate] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [projectFilter, setProjectFilter] = useState<string>("all");

  const mapRef = useRef<HTMLDivElement | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const LRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const leafletMapRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const polylineRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const startMarkerRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const liveMarkerRef = useRef<any>(null);
  const hasFittedRef = useRef(false);
  const inFlightRef = useRef(false);

  const load = useCallback(
    async (targetDate?: string, silent = false) => {
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      if (!silent) setLoading(true);
      try {
        const qs = targetDate ? `?date=${encodeURIComponent(targetDate)}` : "";
        const res = await fetch(`/api/admin/agents/${agentId}${qs}`, { cache: "no-store" });
        if (!res.ok) return;
        const json = (await res.json()) as AgentPayload;
        setData(json);
        if (!targetDate) setDate(json.selectedDate);
      } finally {
        inFlightRef.current = false;
        if (!silent) setLoading(false);
      }
    },
    [agentId]
  );

  useEffect(() => {
    void load();
  }, [load]);

  // Silent 5s live polling (matching Driver tracking feel without reloading the page/map)
  useEffect(() => {
    if (!date) return;
    const timer = window.setInterval(() => {
      void load(date, true);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [date, load]);

  const hasData = Boolean(data);

  // Initialize Leaflet ONCE after the map container mounts
  useEffect(() => {
    if (!hasData || !mapRef.current || leafletMapRef.current) return;
    let cancelled = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (cancelled || !mapRef.current || leafletMapRef.current) return;
      LRef.current = L;
      const map = L.map(mapRef.current).setView([26.8467, 80.9462], 6);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap",
      }).addTo(map);
      leafletMapRef.current = map;
    })();
    return () => {
      cancelled = true;
      if (leafletMapRef.current) {
        leafletMapRef.current.remove();
        leafletMapRef.current = null;
        polylineRef.current = null;
        startMarkerRef.current = null;
        liveMarkerRef.current = null;
      }
    };
  }, [hasData]);

  // Smooth in-place polyline & marker updates
  useEffect(() => {
    const map = leafletMapRef.current;
    const L = LRef.current;
    if (!map || !L || !data) return;

    const pts = data.points;
    if (pts.length === 0) {
      if (polylineRef.current) { polylineRef.current.remove(); polylineRef.current = null; }
      if (startMarkerRef.current) { startMarkerRef.current.remove(); startMarkerRef.current = null; }
      if (liveMarkerRef.current) { liveMarkerRef.current.remove(); liveMarkerRef.current = null; }
      return;
    }

    const latlngs: [number, number][] = pts.map((p) => [p.lat, p.lng]);
    const latest = pts[pts.length - 1];

    if (polylineRef.current) {
      polylineRef.current.setLatLngs(latlngs);
    } else {
      polylineRef.current = L.polyline(latlngs, { color: "#16a34a", weight: 4, opacity: 0.9 }).addTo(map);
    }

    if (startMarkerRef.current) {
      startMarkerRef.current.setLatLng(latlngs[0]);
    } else {
      startMarkerRef.current = L.circleMarker(latlngs[0], {
        radius: 6,
        color: "#15803d",
        fillColor: "#22c55e",
        fillOpacity: 1,
      })
        .bindPopup("Shift Start")
        .addTo(map);
    }

    const liveIcon = L.divIcon({
      className: "agent-live-marker",
      html: `<div style="width:18px;height:18px;border-radius:9999px;background:#07355E;border:3px solid #F3BC1C;box-shadow:0 0 0 6px rgba(243,188,28,0.28);"></div>`,
      iconSize: [18, 18],
      iconAnchor: [9, 9],
    });

    if (liveMarkerRef.current) {
      liveMarkerRef.current.setLatLng(latlngs[latlngs.length - 1]);
    } else {
      liveMarkerRef.current = L.marker(latlngs[latlngs.length - 1], { icon: liveIcon })
        .bindPopup(`Latest Point · ${new Date(latest.recorded_at).toLocaleTimeString("en-IN")}`)
        .addTo(map);
    }

    if (!hasFittedRef.current && polylineRef.current) {
      map.fitBounds(polylineRef.current.getBounds(), { padding: [36, 36] });
      hasFittedRef.current = true;
    }
  }, [data]);

  const handleFitRoute = () => {
    const map = leafletMapRef.current;
    if (map && polylineRef.current) {
      map.fitBounds(polylineRef.current.getBounds(), { padding: [36, 36] });
    }
  };

  if (loading && !data) return <div className="p-6 text-sm text-zinc-500">Loading agent details...</div>;
  if (!data) return <div className="p-6 text-sm text-red-600">Agent not found or unauthorized.</div>;

  const filteredSurveys =
    projectFilter === "all" ? data.surveys : data.surveys.filter((s) => s.project_id === projectFilter);
  const latestPt = data.points[data.points.length - 1];
  const ageSec = latestPt ? Math.max(0, Math.round((Date.now() - new Date(latestPt.recorded_at).getTime()) / 1000)) : null;
  const isOnline = ageSec !== null && ageSec <= 60;
  const activeShift = data.dayShifts.find((s) => s.status === "active");

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-white p-5 shadow-sm">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold text-zinc-900">{data.agent.full_name || "Field Agent"}</h1>
            {activeShift && (
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  isOnline ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-800"
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${isOnline ? "animate-pulse bg-green-600" : "bg-amber-500"}`} />
                {isOnline ? "Live Now" : "Shift Active · Offline"}
              </span>
            )}
          </div>
          <p className="text-sm text-zinc-600">
            {data.agent.email} {data.agent.phone ? `· ${data.agent.phone}` : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="date"
            value={date}
            onChange={(e) => {
              hasFittedRef.current = false;
              setDate(e.target.value);
              void load(e.target.value);
            }}
            className="rounded-lg border px-3 py-1.5 text-sm"
          />
          <button
            onClick={handleFitRoute}
            className="inline-flex items-center gap-1.5 rounded-lg border bg-zinc-50 px-3 py-1.5 text-sm font-medium hover:bg-zinc-100"
          >
            <LocateFixed className="h-3.5 w-3.5" /> Fit Route
          </button>
          <button
            onClick={() => void load(date)}
            className="inline-flex items-center gap-1.5 rounded-lg border bg-zinc-50 px-3 py-1.5 text-sm font-medium hover:bg-zinc-100"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>
      </div>

      {/* Day Journey Map */}
      <div className="rounded-xl border bg-white p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Navigation className="h-4 w-4 text-green-600" />
            <h2 className="font-semibold text-zinc-900">Journey Map — {data.selectedDate}</h2>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-600">
            <span>Distance: <strong className="text-green-700">{data.dayDistanceKm} km</strong></span>
            <span>GPS Points: <strong>{data.points.length}</strong></span>
            <span>Shifts: <strong>{data.dayShifts.length}</strong></span>
            {latestPt && (
              <span>
                Last Ping: <strong>{new Date(latestPt.recorded_at).toLocaleTimeString("en-IN")}</strong>
                {latestPt.speed_mps != null ? ` · ${(latestPt.speed_mps * 3.6).toFixed(1)} km/h` : ""}
              </span>
            )}
          </div>
        </div>
        <div ref={mapRef} className="h-[420px] w-full overflow-hidden rounded-lg border bg-zinc-100" />
        {data.points.length === 0 && (
          <p className="mt-2 text-xs text-zinc-500">No GPS points recorded for {data.selectedDate}.</p>
        )}
      </div>

      {/* Project-wise Surveys */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 font-semibold text-zinc-900">
            <MapPin className="h-4 w-4 text-zinc-600" /> Surveys by Project
          </h2>
          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="rounded-lg border px-2.5 py-1 text-xs"
          >
            <option value="all">All Projects ({data.surveys.length})</option>
            {data.projects.map((p) => (
              <option key={p.project_id} value={p.project_id}>
                {p.name} ({p.total})
              </option>
            ))}
          </select>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {data.projects.map((p) => (
            <button
              key={p.project_id}
              onClick={() => setProjectFilter(p.project_id)}
              className={`rounded-xl border p-4 text-left transition hover:border-green-500 ${
                projectFilter === p.project_id ? "border-green-600 bg-green-50/40" : "bg-white"
              }`}
            >
              <div className="text-sm font-semibold text-zinc-900">{p.name}</div>
              <div className="text-xs text-zinc-500">{p.code}</div>
              <div className="mt-2 flex gap-3 text-xs">
                <span>Total: <b>{p.total}</b></span>
                <span className="text-green-700">OK: <b>{p.approved}</b></span>
                <span className="text-amber-700">Pend: <b>{p.pending}</b></span>
                <span className="text-red-700">Rej: <b>{p.rejected}</b></span>
              </div>
            </button>
          ))}
        </div>

        <div className="overflow-x-auto rounded-xl border bg-white shadow-sm">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-zinc-50 text-xs text-zinc-600">
              <tr>
                <th className="px-4 py-2.5">Pole ID</th>
                <th className="px-4 py-2.5">Village</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Notes / Required Action</th>
                <th className="px-4 py-2.5">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filteredSurveys.slice(0, 100).map((s) => (
                <tr key={s.id} className="hover:bg-zinc-50">
                  <td className="px-4 py-2 font-mono text-xs">{s.pole_id || "—"}</td>
                  <td className="px-4 py-2 text-xs">{s.village_name || "—"}</td>
                  <td className="px-4 py-2 text-xs">
                    <span
                      className={`rounded-full px-2 py-0.5 font-medium ${
                        s.review_status === "approved"
                          ? "bg-green-100 text-green-800"
                          : s.review_status === "rejected"
                          ? "bg-red-100 text-red-800"
                          : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {s.review_status}
                    </span>
                  </td>
                  <td className="px-4 py-2 text-xs text-zinc-600">
                    {s.required_action || s.admin_note || s.rejection_reason || "—"}
                  </td>
                  <td className="px-4 py-2 text-xs text-zinc-500">{s.created_at.slice(0, 10)}</td>
                </tr>
              ))}
              {filteredSurveys.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-xs text-zinc-500">
                    No surveys found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
