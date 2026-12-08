// LiveMap: a real slippy map (Leaflet + Esri Canvas tiles, no API key) with the routes of
// every market on the board and live aircraft positions from /api/flight (open ADS-B, adsb.lol).
import { useEffect, useRef } from "react";
import L from "leaflet";
import { API_BASE } from "./config";
import "leaflet/dist/leaflet.css";

export type MapRoute = { a: string; b: string; open: boolean; flights: string[] };
type Live = { flight: string; lat: number; lon: number; altFt: number; kt: number; type: string | null; track: number };

const TILES = {
  dark: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",
  light: "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}",
};
const ATTR = 'Tiles &copy; <a href="https://www.esri.com">Esri</a>, HERE, Garmin, &copy; OpenStreetMap contributors · aircraft: <a href="https://adsb.lol">adsb.lol</a>';

// curved great-circle approximation between two airports
function arc(a: [number, number], b: [number, number], n = 48): [number, number][] {
  const [lat1, lon1] = a, [lat2, lon2] = b;
  const lift = Math.min(18, Math.hypot(lat2 - lat1, lon2 - lon1) * 0.18);
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    return [lat1 + (lat2 - lat1) * t + Math.sin(Math.PI * t) * lift, lon1 + (lon2 - lon1) * t] as [number, number];
  });
}
const theme = () => (document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark");

export default function LiveMap({ routes, airports, coords, label }: { routes: MapRoute[]; airports: string[]; coords: Record<string, [number, number]>; label: string }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const planes = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!el.current || map.current) return;
    const m = L.map(el.current, { minZoom: 2, scrollWheelZoom: false, worldCopyJump: true, zoomControl: true, attributionControl: true });
    map.current = m;
    let tiles = L.tileLayer(TILES[theme()], { attribution: ATTR, maxZoom: 12 }).addTo(m);
    const obs = new MutationObserver(() => {
      m.removeLayer(tiles);
      tiles = L.tileLayer(TILES[theme()], { attribution: ATTR, maxZoom: 12 }).addTo(m);
      tiles.bringToBack();
    });
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    planes.current = L.layerGroup().addTo(m);
    return () => { obs.disconnect(); m.remove(); map.current = null; };
  }, []);

  // routes + airports
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const g = L.layerGroup().addTo(m);
    const pts: L.LatLngExpression[] = [];
    for (const r of routes) {
      const A = coords[r.a], B = coords[r.b];
      const line = arc([A[1], A[0]], [B[1], B[0]]);
      L.polyline(line, { color: r.open ? "#ffb547" : "#8a94a8", weight: r.open ? 2.5 : 1.5, opacity: r.open ? 0.95 : 0.6, dashArray: r.open ? undefined : "4 6" })
        .bindTooltip(`${r.flights.join(", ")} · ${r.a}→${r.b} · ${r.open ? "trading open" : "settled"}`, { sticky: true })
        .addTo(g);
    }
    for (const code of airports) {
      const [lon, lat] = coords[code];
      pts.push([lat, lon]);
      L.circleMarker([lat, lon], { radius: 5, color: "#ffb547", fillColor: "#ffb547", fillOpacity: 1, weight: 6, opacity: 0.25 })
        .bindTooltip(code, { permanent: true, direction: "top", className: "lm-ap", offset: [0, -6] })
        .addTo(g);
    }
    if (pts.length) m.fitBounds(L.latLngBounds(pts), { padding: [40, 40] });
    return () => { g.remove(); };
  }, [routes, airports, coords]);

  // live aircraft, refreshed every minute
  useEffect(() => {
    const flights = [...new Set(routes.filter((r) => r.open).flatMap((r) => r.flights))];
    let off = false;
    const load = async () => {
      const got = await Promise.all(
        flights.map((f) =>
          fetch(`${API_BASE}/api/flight?f=${encodeURIComponent(f)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        ),
      );
      if (off || !planes.current) return;
      planes.current.clearLayers();
      const live: Live[] = got
        .filter((j) => j?.live && !j.live.onGround && j.live.lat != null)
        .map((j) => ({ flight: j.flight, lat: j.live.lat, lon: j.live.lon, altFt: Math.round((j.live.altitudeM ?? 0) * 3.281), kt: Math.round((j.live.speedMs ?? 0) * 1.944), type: j.live.aircraft, track: j.live.track ?? 0 }));
      for (const p of live) {
        const icon = L.divIcon({ className: "lm-plane", html: `<span style="transform:rotate(${p.track - 45}deg)">✈</span>`, iconSize: [24, 24] });
        L.marker([p.lat, p.lon], { icon })
          .bindTooltip(`${p.flight} · ${p.altFt.toLocaleString()} ft · ${p.kt} kt${p.type ? ` · ${p.type}` : ""} (live ADS-B)`, { direction: "top" })
          .addTo(planes.current);
      }
    };
    load();
    const id = setInterval(load, 60000);
    return () => { off = true; clearInterval(id); };
  }, [routes]);

  return <div ref={el} className="lm" role="region" aria-label={label} />;
}
