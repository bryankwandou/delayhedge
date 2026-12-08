// Live flight status from open ADS-B data (adsb.lol, no key) plus route info from adsbdb.
// GET /api/flight?f=BA286 -> airline, route, and live altitude/speed/position when the aircraft is transmitting.
const AIRLINE = { BA: "BAW", KL: "KLM", DL: "DAL", UA: "UAL", B6: "JBU", AA: "AAL", AF: "AFR", LH: "DLH", WN: "SWA", AS: "ASA", VS: "VIR", EK: "UAE", SQ: "SIA", NH: "ANA", GA: "GIA" };
const ICAO = { AMS: "EHAM", JFK: "KJFK", LHR: "EGLL", SFO: "KSFO", BOS: "KBOS", FLL: "KFLL", LAX: "KLAX", EWR: "KEWR", ORD: "KORD", ATL: "KATL", CDG: "LFPG", FRA: "EDDF", DXB: "OMDB", SIN: "WSSS", CGK: "WIII", HND: "RJTT" };

export default async function handler(req, res) {
  // the static GitHub Pages copy of the app calls this route cross-origin
  res.setHeader("access-control-allow-origin", "*");
  const f = String(req.query.f || "").toUpperCase().replace(/\s/g, "");
  const dest = String(req.query.dest || "").toUpperCase();
  const m = f.match(/^([A-Z0-9]{2})(\d{1,4})$/);
  if (!m || !AIRLINE[m[1]]) return res.status(400).json({ error: "unknown flight" });
  const callsign = AIRLINE[m[1]] + m[2];
  const out = { flight: f, callsign, source: "adsb.lol (open ADS-B) + adsbdb routes", checkedAt: new Date().toISOString(), live: null, route: null, landed: null };
  try {
    const get = (u) => fetch(u, { signal: AbortSignal.timeout(12000), headers: { "user-agent": "DelayHedge/1.0" } }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const [live, route] = await Promise.all([get(`https://api.adsb.lol/v2/callsign/${callsign}`), get(`https://api.adsbdb.com/v0/callsign/${callsign}`)]);
    const a = live?.ac?.[0];
    if (a) {
      const ground = a.alt_baro === "ground";
      out.live = { lat: a.lat, lon: a.lon, track: a.track ?? null, altitudeM: ground ? 0 : Math.round((a.alt_baro ?? a.alt_geom ?? 0) / 3.281), speedMs: a.gs != null ? a.gs / 1.944 : null, onGround: ground, aircraft: a.t || null, reg: a.r || null };
    }
    const fr = route?.response?.flightroute;
    if (fr) out.route = { airline: fr.airline?.name, from: fr.origin?.iata_code, to: fr.destination?.iata_code };
    res.setHeader("cache-control", "s-maxage=30, stale-while-revalidate=60");
    return res.status(200).json(out);
  } catch {
    return res.status(502).json({ ...out, error: "upstream unavailable" });
  }
}
