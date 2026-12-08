import { LAND_PATH } from "./land";
// Motion sections adapted from studio.motionsites.ai references (each one re-made for flight markets, nothing copied):
//   RouteMap      <- "Bird Migration"          (paths drawn between places, movers travelling along them)
//   HedgeBuilder  <- "Car Configurator" + "Sneaker Colourway Selector" + "Smoothie Slider" (live configurator, tint follows the choice)
//   SettledShelf  <- "Star Atlas Shelf"        (a shelf of objects you turn to read the back)
//   Tour          <- "Villa Tour" / "Cabin Tour" (scroll-driven walk through rooms, one stage at a time)
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { PublicKey } from "@solana/web3.js";
import { useI18n } from "./i18n";
import { FlapText, Tilt } from "./ui";
import { connection, fmtPct, fmtUsd, spendForPayout, MICRO, type FlightMarket } from "./pmamm";
import { attestPda, fetchAttestation, type Attestation } from "./attest";

const isOpen = (m: FlightMarket) => !m.resolved && m.endTs > Date.now() / 1000;

// --------------------------------------------------------------------------------------------
// number that eases from its old value to the new one
export function useCountUp(target: number, ms = 600): number {
  const [v, setV] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / ms);
      const e = 1 - Math.pow(1 - k, 3);
      const cur = a + (target - a) * e;
      setV(cur);
      if (k < 1) raf = requestAnimationFrame(step);
      else from.current = target;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}

// --------------------------------------------------------------------------------------------
// RouteMap: great-circle-ish arcs between the airports of the markets on the board
const AIRPORTS: Record<string, [number, number]> = {
  AMS: [4.76, 52.31], JFK: [-73.78, 40.64], LHR: [-0.45, 51.47], SFO: [-122.38, 37.62], BOS: [-71.01, 42.36],
  FLL: [-80.15, 26.07], LAX: [-118.41, 33.94], EWR: [-74.17, 40.69], ORD: [-87.9, 41.98], ATL: [-84.43, 33.64],
  CDG: [2.55, 49.0], FRA: [8.56, 50.04], DXB: [55.36, 25.25], SIN: [103.99, 1.36], CGK: [106.65, -6.13], HND: [139.78, 35.55],
};
// labels drawn under the dot where two airports sit close together
const BELOW = new Set(["JFK", "LAX", "LHR", "EWR"]);
const W = 1000;
const H = 440;
// equirectangular window over the North Atlantic and the US, where our markets fly
const proj = ([lon, lat]: [number, number]) => [((lon + 135) / 160) * W, ((62 - lat) / 44) * H] as const;

export function RouteMap({ markets }: { markets: FlightMarket[] }) {
  const { t } = useI18n();
  const routes = useMemo(() => {
    const seen = new Map<string, { a: string; b: string; open: boolean; flights: string[] }>();
    for (const m of markets) {
      const { origin: a, dest: b } = m.spec;
      if (!AIRPORTS[a] || !AIRPORTS[b]) continue;
      const k = `${a}-${b}`;
      const r = seen.get(k) ?? { a, b, open: false, flights: [] };
      r.open = r.open || isOpen(m);
      if (!r.flights.includes(m.spec.flight)) r.flights.push(m.spec.flight);
      seen.set(k, r);
    }
    return [...seen.values()];
  }, [markets]);
  const airports = useMemo(() => [...new Set(routes.flatMap((r) => [r.a, r.b]))], [routes]);
  const dots = useMemo(() => {
    const out: [number, number][] = [];
    for (let x = 12; x < W; x += 24) for (let y = 12; y < H; y += 24) out.push([x, y]);
    return out;
  }, []);
  if (!routes.length) return null;
  return (
    <section className="routes" aria-labelledby="routes-h">
      <header className="sec-head" data-reveal>
        <p className="kicker">{t.routes.kicker}</p>
        <h2 id="routes-h">{t.routes.title}</h2>
        <p className="demo-sub">{t.routes.sub}</p>
      </header>
      <div className="routes-map" data-reveal>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={routes.map((r) => `${r.a} to ${r.b}`).join(", ")}>
          <g className="rm-dots">
            {dots.map(([x, y], i) => (
              <circle key={i} cx={x} cy={y} r={1.1} />
            ))}
          </g>
          <path className="rm-land" d={LAND_PATH} />
          {routes.map((r, i) => {
            const [x1, y1] = proj(AIRPORTS[r.a]);
            const [x2, y2] = proj(AIRPORTS[r.b]);
            const mx = (x1 + x2) / 2;
            const my = Math.min(y1, y2) - Math.abs(x2 - x1) * 0.22 - 20;
            const d = `M${x1.toFixed(1)},${y1.toFixed(1)} Q${mx.toFixed(1)},${my.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}`;
            return (
              <g key={`${r.a}${r.b}`} className={r.open ? "rm-route open" : "rm-route"}>
                <path d={d} className="rm-arc" style={{ animationDelay: `${i * 160}ms` } as CSSProperties} pathLength={1} />
                {r.open && (
                  <g className="rm-plane">
                    <path d="M-10 -1 L8 -5 L6 -8 L0 -7 L-5 -11 L-7 -10 L-4 -6 L-9 -5 L-11 -6.5 L-12.5 -6 L-10 -2 Z" transform="translate(0 4)" />
                    <animateMotion dur={`${7 + (i % 3)}s`} repeatCount="indefinite" rotate="auto" begin={`${(i * 0.7).toFixed(1)}s`} path={d} />
                  </g>
                )}
                <title>{`${r.flights.join(", ")} · ${r.open ? t.routes.open : t.routes.settled}`}</title>
              </g>
            );
          })}
          {airports.map((code) => {
            const [x, y] = proj(AIRPORTS[code]);
            return (
              <g key={code} className="rm-ap" transform={`translate(${x.toFixed(1)},${y.toFixed(1)})`}>
                <circle r={9} className="rm-pulse" />
                <circle r={4.5} />
                <text y={BELOW.has(code) ? 24 : -14} textAnchor="middle">
                  {code}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </section>
  );
}

// --------------------------------------------------------------------------------------------
// HedgeBuilder: a boarding pass that reprices live as you pick a flight and drag the payout
export function HedgeBuilder({ markets, onOpen }: { markets: FlightMarket[]; onOpen: (m: FlightMarket) => void }) {
  const { t } = useI18n();
  const open = useMemo(() => markets.filter(isOpen), [markets]);
  const [pick, setPick] = useState<string | null>(null);
  const [payout, setPayout] = useState(100);
  const m = open.find((x) => x.pda.toBase58() === pick) ?? open[0];
  const cost = m ? spendForPayout(m, payout * MICRO, "yes") / MICRO : 0;
  const shown = useCountUp(cost, 450);
  const heat = m ? Math.min(1, m.pYes / 0.4) : 0; // tint warms with the odds of a delay
  if (!m) return <p className="muted pad">{t.builder.none}</p>;
  return (
    <section className="builder" aria-labelledby="builder-h">
      <header className="sec-head" data-reveal>
        <p className="kicker">{t.builder.kicker}</p>
        <h2 id="builder-h">{t.builder.title}</h2>
      </header>
      <div className="builder-grid" data-reveal style={{ "--heat": heat } as CSSProperties}>
        <div className="builder-controls">
          <p className="label">{t.builder.flight}</p>
          <div className="builder-chips" role="radiogroup" aria-label={t.builder.flight}>
            {open.filter((x, i, a) => a.findIndex((y) => y.spec.flight === x.spec.flight) === i).slice(0, 8).map((x) => (
              <button
                key={x.pda.toBase58()}
                type="button"
                role="radio"
                aria-checked={x === m}
                className={x === m ? "bchip on" : "bchip"}
                onClick={() => setPick(x.pda.toBase58())}
              >
                <span className="mono">{x.spec.flight}</span>
                <span className="muted small">
                  {x.spec.origin}→{x.spec.dest}
                </span>
              </button>
            ))}
          </div>
          <label className="builder-slider">
            <span className="label">
              {t.builder.payout}: <strong className="amber">${payout}</strong>
            </span>
            <input type="range" min={25} max={250} step={5} value={payout} onChange={(e) => setPayout(Number(e.target.value))} />
          </label>
          <button type="button" className="btn big" onClick={() => onOpen(m)}>
            {t.builder.cta}
          </button>
        </div>
        <Tilt max={7} className="pass-tilt">
          <div className="pass" aria-live="polite">
            <div className="pass-main">
              <p className="pass-k">{t.builder.boarding}</p>
              <div className="pass-route">
                <div>
                  <span className="label">{t.builder.from}</span>
                  <strong>{m.spec.origin}</strong>
                </div>
                <svg viewBox="0 0 60 20" width="60" height="20" aria-hidden="true" className="pass-plane">
                  <path d="M2 10h50M44 4l8 6-8 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                </svg>
                <div>
                  <span className="label">{t.builder.to}</span>
                  <strong>{m.spec.dest}</strong>
                </div>
              </div>
              <div className="pass-row">
                <div>
                  <span className="label">{t.builder.flight}</span>
                  <FlapText text={m.spec.flight} className="sm" />
                </div>
                <div>
                  <span className="label">{t.builder.odds}</span>
                  <span className="mono">{fmtPct(m.pYes)}</span>
                </div>
              </div>
              <LiveFlight flight={m.spec.flight} dest={m.spec.dest} />
            </div>
            <div className="pass-stub">
              <span className="label">{t.builder.costNow}</span>
              <strong className="pass-cost">${shown.toFixed(2)}</strong>
              <span className="label">{t.builder.payout}</span>
              <strong className="pass-pay">{fmtUsd(payout * MICRO)}</strong>
            </div>
          </div>
        </Tilt>
      </div>
    </section>
  );
}

// --------------------------------------------------------------------------------------------
// SettledShelf: one card per settled flight; the back shows the dh_attest record read from chain
export function SettledShelf({ markets, lang }: { markets: FlightMarket[]; lang: string }) {
  const { t } = useI18n();
  const settled = useMemo(() => markets.filter((m) => m.resolved && m.name.startsWith("DH|")).slice(0, 6), [markets]);
  const [records, setRecords] = useState<Record<string, Attestation | null>>({});
  const [turned, setTurned] = useState<Record<string, boolean>>({});
  useEffect(() => {
    let live = true;
    (async () => {
      for (const m of settled) {
        const k = m.pda.toBase58();
        if (k in records) continue;
        try {
          const a = await fetchAttestation(connection, new PublicKey(k));
          if (live) setRecords((r) => ({ ...r, [k]: a }));
        } catch {
          /* throttled: try on the next render */
        }
        await new Promise((r) => setTimeout(r, 250));
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled]);
  const withRecord = settled.filter((m) => records[m.pda.toBase58()]);
  if (!withRecord.length) return null;
  const time = (u: number) => new Date(u * 1000).toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC";
  return (
    <section className="shelf" aria-labelledby="shelf-h">
      <header className="sec-head" data-reveal>
        <p className="kicker">{t.shelf.kicker}</p>
        <h2 id="shelf-h">{t.shelf.title}</h2>
        <p className="demo-sub">{t.shelf.sub}</p>
      </header>
      <ul className="shelf-row" data-reveal>
        {withRecord.map((m, i) => {
          const k = m.pda.toBase58();
          const a = records[k]!;
          const late = a.outcome === 1;
          return (
            <li key={k} style={{ "--i": i } as CSSProperties}>
              <button type="button" className={turned[k] ? "flip on" : "flip"} aria-pressed={!!turned[k]} onClick={() => setTurned((s) => ({ ...s, [k]: !s[k] }))}>
                <span className="flip-in">
                  <span className="flip-front">
                    <FlapText text={m.spec.flight} className="sm" />
                    <span className="flip-route mono">
                      {m.spec.origin} → {m.spec.dest}
                    </span>
                    <span className={late ? "flip-verdict late" : "flip-verdict ontime"}>{late ? t.shelf.verdictLate : t.shelf.verdictOn}</span>
                    <span className="muted small">{t.shelf.turn}</span>
                  </span>
                  <span className="flip-back">
                    <span className="label">{t.evidence.sched}</span>
                    <span className="mono">{time(a.scheduledArrival)}</span>
                    <span className="label">{t.evidence.actual}</span>
                    <span className="mono">{a.actualArrival ? time(a.actualArrival) : t.evidence.cancelled}</span>
                    <span className="label">{t.evidence.delay}</span>
                    <span className="mono">{a.actualArrival ? t.evidence.minutes(a.delayMinutes) : "—"}</span>
                    <span className="label">{t.evidence.record}</span>
                    <span className="mono small">{attestPda(new PublicKey(k)).toBase58().slice(0, 6)}…</span>
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// --------------------------------------------------------------------------------------------
// Tour: "how it works" as a walk; the stage in view lights up and the rail fills as you scroll
export function Tour() {
  const { t } = useI18n();
  const steps = [
    [t.how.s1t, t.how.s1],
    [t.how.s2t, t.how.s2],
    [t.how.s3t, t.how.s3],
    [t.how.s4t, t.how.s4],
  ];
  const [active, setActive] = useState(0);
  const refs = useRef<(HTMLLIElement | null)[]>([]);
  useEffect(() => {
    const io = new IntersectionObserver(
      (es) => es.forEach((e) => e.isIntersecting && setActive(Number((e.target as HTMLElement).dataset.i))),
      { rootMargin: "-45% 0px -45% 0px" },
    );
    refs.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, []);
  return (
    <section className="tour" aria-labelledby="tour-h">
      <header className="sec-head" data-reveal>
        <p className="kicker">{t.how.kicker}</p>
        <h2 id="tour-h">{t.how.title}</h2>
      </header>
      <div className="tour-grid">
        <div className="tour-stage" aria-hidden="true">
          <div className="tour-num">
            <FlapText text={`0${active + 1}`} />
          </div>
          <p className="tour-stage-t">{steps[active][0]}</p>
          <div className="tour-rail">
            <span style={{ height: `${((active + 1) / steps.length) * 100}%` }} />
          </div>
        </div>
        <ol className="tour-steps">
          {steps.map(([h, p], i) => (
            <li key={i} data-i={i} ref={(el) => void (refs.current[i] = el)} className={i === active ? "on" : ""}>
              <span className="label">
                {t.tour.step} {i + 1}
              </span>
              <h3>{h}</h3>
              <p>{p}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

// LiveFlight: real ADS-B status for the selected flight, via /api/flight (adsb.lol open ADS-B)
type LiveInfo = { live: null | { altitudeM: number | null; speedMs: number | null; onGround: boolean; lat: number; lon: number; aircraft: string | null }; route: null | { airline?: string; from?: string; to?: string }; landed: null | { at: string }; checkedAt: string };
function LiveFlight({ flight, dest }: { flight: string; dest: string }) {
  const [info, setInfo] = useState<LiveInfo | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    let off = false;
    setInfo(null); setErr(false);
    const load = () =>
      fetch(`/api/flight?f=${encodeURIComponent(flight)}&dest=${encodeURIComponent(dest)}`)
        .then((r) => (r.ok ? r.json() : Promise.reject()))
        .then((j) => !off && setInfo(j))
        .catch(() => !off && setErr(true));
    load();
    const id = setInterval(load, 60000);
    return () => { off = true; clearInterval(id); };
  }, [flight, dest]);
  let text = "Checking live ADS-B…";
  if (err) text = "Live tracking unavailable right now";
  else if (info?.live && !info.live.onGround)
    text = `Airborne now · ${Math.round((info.live.altitudeM ?? 0) * 3.281).toLocaleString()} ft · ${Math.round((info.live.speedMs ?? 0) * 1.944)} kt${info.live.aircraft ? ` · ${info.live.aircraft}` : ""}`;
  else if (info?.landed)
    text = `Landed ${new Date(info.landed.at).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}`;
  else if (info?.live?.onGround) text = "On the ground, transponder on";
  else if (info?.route) text = `${info.route.airline ?? ""} ${info.route.from ?? ""}→${info.route.to ?? ""} · not transmitting now`;
  else if (info) text = "Not in the air yet";
  return (
    <p className="pass-live" aria-live="polite">
      <span className="label">Live ADS-B · adsb.lol</span>
      <span className="mono">{text}</span>
    </p>
  );
}
