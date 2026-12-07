// A DelayHedge market is a plain pm-AMM binary market whose on-chain name
// carries the flight it is about:  DH|<FLIGHT>|<YYYYMMDD>|<ORIG>-<DEST>|<MIN>
//   e.g. DH|UA1234|20261208|EWR-SFO|120
// YES = the flight arrives at least <MIN> minutes after its scheduled arrival,
//       or is cancelled.  NO = it arrives earlier than that.
// The market's end_ts is scheduled arrival + <MIN> minutes: the exact moment
// the answer becomes known. That is why the dynamic pm-AMM fits: its
// liquidity L_eff = L0 * sqrt(T - t) shrinks to zero exactly at that moment.

export const NAME_PREFIX = "DH|";

export interface FlightSpec {
  flight: string; // IATA flight number, e.g. UA1234
  date: string; // YYYYMMDD (scheduled departure date, local)
  origin: string; // IATA airport, e.g. EWR
  dest: string; // IATA airport, e.g. SFO
  thresholdMin: number; // delay threshold in minutes
}

export function encodeName(f: FlightSpec): string {
  const s = `${NAME_PREFIX}${f.flight}|${f.date}|${f.origin}-${f.dest}|${f.thresholdMin}`;
  if (new TextEncoder().encode(s).length > 64) throw new Error("market name over 64 bytes");
  return s;
}

export function decodeName(name: string): FlightSpec | null {
  if (!name.startsWith(NAME_PREFIX)) return null;
  const parts = name.slice(NAME_PREFIX.length).split("|");
  if (parts.length !== 4) return null;
  const [flight, date, route, min] = parts;
  const [origin, dest] = route.split("-");
  const thresholdMin = Number(min);
  if (!/^[A-Z0-9]{2}\d{1,4}[A-Z]?$/.test(flight)) return null;
  if (!/^\d{8}$/.test(date) || !origin || !dest || !Number.isFinite(thresholdMin)) return null;
  return { flight, date, origin, dest, thresholdMin };
}

export function normalizeFlight(raw: string): string {
  return raw.toUpperCase().replace(/\s+/g, "");
}

export function isValidFlight(raw: string): boolean {
  return /^[A-Z0-9]{2}\d{1,4}[A-Z]?$/.test(normalizeFlight(raw));
}

export function prettyDate(yyyymmdd: string): string {
  const d = new Date(`${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6, 8)}T12:00:00Z`);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** Public, open ADS-B / flight-history pages a resolver (or anyone) can check. */
export function evidenceLinks(f: FlightSpec): { label: string; url: string }[] {
  return [
    { label: "Route (adsbdb)", url: `https://api.adsbdb.com/v0/callsign/${encodeURIComponent(f.flight)}` },
    { label: "Open ADS-B map", url: "https://adsb.lol/" },
    { label: "OpenSky Network", url: "https://opensky-network.org/" },
    { label: "US BTS on-time data", url: "https://www.transtats.bts.gov/ONTIME/" },
  ];
}

/**
 * Route lookup from the free, keyless adsbdb.com API (callsign → route).
 * IATA "UA1234" maps to ICAO callsign "UAL1234" for common carriers; adsbdb
 * accepts both forms. Returns null when unknown — the user types the route.
 */
export async function lookupRoute(flight: string): Promise<{ origin: string; dest: string; airline?: string } | null> {
  try {
    const r = await fetch(`https://api.adsbdb.com/v0/callsign/${encodeURIComponent(flight)}`);
    if (!r.ok) return null;
    const j = await r.json();
    const fr = j?.response?.flightroute;
    if (!fr?.origin?.iata_code || !fr?.destination?.iata_code) return null;
    return { origin: fr.origin.iata_code, dest: fr.destination.iata_code, airline: fr.airline?.name };
  } catch {
    return null;
  }
}
