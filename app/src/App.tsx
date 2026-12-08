import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useAnchorWallet, useWallet } from "@solana/wallet-adapter-react";
import { AnchorProvider } from "@anchor-lang/core";
import { PublicKey } from "@solana/web3.js";
import {
  connection,
  fetchFlightMarkets,
  fetchWalletState,
  fmtPct,
  fmtUsd,
  explorerTx,
  explorerAcct,
  MICRO,
  quoteBuy,
  signingClient,
  spendForPayout,
  type FlightMarket,
  type Position,
} from "./pmamm";
import { encodeName, evidenceLinks, isValidFlight, lookupRoute, normalizeFlight } from "./flight";
import { API_BASE, DEFAULT_THRESHOLD_MIN, PM_AMM_PROGRAM_ID } from "./config";
import { claimDusdc, receiptPda } from "./dispenser";
import { attestPda, fetchAttestation, type Attestation } from "./attest";
import { DICTS, I18nCtx, initialLang, loadDict, localeOf, persistLang, useI18n, type Dict, type Lang } from "./i18n";
import { LangPicker } from "./LangPicker";
import { ThemeToggle } from "./ThemeToggle";
import { WalletButton } from "./WalletConnect";
import { FlapText, GlobeArcs, Logo, Tilt, useReveal } from "./ui";
import { HedgeBuilder, RouteMap, SettledShelf, Tour } from "./motion";

type Route = "home" | "board" | "hedge" | "mine" | "how";
type Toast = { kind: "ok" | "err"; text: string; sig?: string } | null;
const ROUTES: Route[] = ["home", "board", "hedge", "mine", "how"];

function readRoute(): Route {
  const h = window.location.hash.replace(/^#\/?/, "");
  return (ROUTES as string[]).includes(h) ? (h as Route) : "home";
}
const href = (r: Route) => (r === "home" ? "#/" : `#/${r}`);

function timeLeft(endTs: number, t: Dict): string {
  const s = endTs - Math.floor(Date.now() / 1000);
  if (s <= 0) return t.board.closed;
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

function fmtTime(unix: number, lang: Lang): string {
  return new Date(unix * 1000).toLocaleString(localeOf(lang), {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
  });
}

function prettyDate(ymd: string, lang: Lang): string {
  const d = new Date(`${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}T12:00:00Z`);
  return d.toLocaleDateString(localeOf(lang), { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

function errText(e: unknown, t: Dict): string {
  const s = e instanceof Error ? e.message : String(e);
  if (/User rejected/i.test(s)) return t.wallet.cancelled;
  if (/insufficient lamports|0x1\b|no record of a prior credit/i.test(s)) return t.wallet.needSol;
  return s.split("\n")[0].slice(0, 220);
}

const isOpen = (m: FlightMarket) => !m.resolved && m.endTs > Date.now() / 1000;

export default function App() {
  const [lang, setLangState] = useState<Lang>(initialLang);
  const [t, setT] = useState<Dict>(() => DICTS[lang] ?? DICTS.en);
  const [loading, setLoading] = useState<Lang | null>(null);
  const setLang = useCallback((l: Lang) => {
    if (DICTS[l]) {
      setLangState(l);
      setT(DICTS[l]);
      persistLang(l);
      return;
    }
    setLoading(l);
    loadDict(l)
      .then((d) => {
        setLangState(l);
        setT(d);
        persistLang(l);
      })
      .catch(() => {
        /* missing file: stay on the current language */
      })
      .finally(() => setLoading(null));
  }, []);
  // a machine language saved from an earlier visit loads after first paint
  useEffect(() => {
    if (!DICTS[lang]) setLang(lang);
    else persistLang(lang);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <I18nCtx.Provider value={{ lang, t, setLang, loading }}>
      <Shell />
    </I18nCtx.Provider>
  );
}

function Shell() {
  const { t, lang } = useI18n();
  const wallet = useWallet();
  const anchorWallet = useAnchorWallet();
  const [route, setRoute] = useState<Route>(readRoute);
  const [markets, setMarkets] = useState<FlightMarket[]>([]);
  const [loading, setLoading] = useState(true);
  const [positions, setPositions] = useState<Position[]>([]);
  const [dusdc, setDusdc] = useState<number | null>(null);
  const [sol, setSol] = useState<number | null>(null);
  const [claimed, setClaimed] = useState<boolean>(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast>(null);
  const [selected, setSelected] = useState<FlightMarket | null>(null);
  const [, setTick] = useState(0);
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);

  useEffect(() => {
    const on = () => {
      setRoute(readRoute());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);

  const go = (r: Route) => {
    if (readRoute() === r) window.scrollTo({ top: 0, behavior: "smooth" });
    window.location.hash = href(r);
  };

  const provider = useMemo(
    () => (anchorWallet ? new AnchorProvider(connection, anchorWallet, { commitment: "confirmed" }) : null),
    [anchorWallet],
  );

  const failures = useRef(0);
  const marketsRef = useRef<FlightMarket[]>([]);
  const refresh = useCallback(async () => {
    try {
      const ms = await fetchFlightMarkets();
      marketsRef.current = ms;
      setMarkets(ms);
      setSelected((cur) => (cur ? ms.find((m) => m.pda.equals(cur.pda)) ?? cur : cur));
      if (wallet.publicKey) {
        const st = await fetchWalletState(wallet.publicKey, ms, receiptPda(wallet.publicKey));
        setPositions(st.positions);
        setDusdc(st.dusdc);
        setSol(st.sol);
        setClaimed(st.claimed);
      } else {
        setPositions([]);
        setDusdc(null);
        setSol(null);
      }
      if (failures.current > 0) setToast((cur) => (cur?.kind === "err" && cur.text === tRef.current.wallet.busy ? null : cur));
      failures.current = 0;
    } catch (e) {
      // Public devnet RPC throttles bursts. Keep what is on screen and try again shortly;
      // only say something when there is nothing to show yet.
      console.warn("refresh failed", e);
      failures.current += 1;
      if (!marketsRef.current.length || failures.current >= 3) setToast({ kind: "err", text: tRef.current.wallet.busy });
      setTimeout(() => refreshRef.current(), Math.min(15000, 2500 * failures.current));
    } finally {
      setLoading(false);
    }
  }, [wallet.publicKey]);
  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  useEffect(() => {
    refresh();
    const id = setInterval(() => {
      setTick((n) => n + 1);
      if (!document.hidden) refresh();
    }, 30000);
    return () => clearInterval(id);
  }, [refresh]);

  useReveal([route, lang, loading]);

  const run = async (label: string, fn: () => Promise<string>, okText: string) => {
    setBusy(label);
    setToast(null);
    try {
      const sig = await fn();
      setToast({ kind: "ok", text: okText, sig });
      await new Promise((r) => setTimeout(r, 1200));
      await refresh();
    } catch (e) {
      setToast({ kind: "err", text: errText(e, tRef.current) });
    } finally {
      setBusy(null);
    }
  };

  const onClaim = () => provider && run("claim", () => claimDusdc(provider), t.wallet.claimed);

  const openMarket = (m: FlightMarket) => {
    setSelected(m);
    go("hedge");
  };
  const newHedge = () => {
    setSelected(null);
    go("hedge");
  };

  const navItems: [Route, string][] = [
    ["board", t.nav.board],
    ["hedge", t.nav.hedge],
    ["mine", t.nav.mine],
    ["how", t.nav.how],
  ];

  return (
    <>
      <a className="skip" href="#main">
        {t.nav.skip}
      </a>
      <header className="top">
        <div className="top-in">
          <a className="brand" href={href("home")} aria-label="DelayHedge">
            <Logo size={32} />
            <span className="brand-word">
              Delay<b>Hedge</b>
            </span>
          </a>
          <nav aria-label={t.nav.menu} className="mainnav">
            {navItems.map(([r, label]) => (
              <a key={r} href={href(r)} className={route === r ? "nav on" : "nav"} aria-current={route === r ? "page" : undefined}>
                {label}
              </a>
            ))}
          </nav>
          <div className="wallet-area">
            <LangPicker />
            <ThemeToggle />
            {wallet.publicKey && (
              <div className="bal">
                <strong>{dusdc === null ? "…" : fmtUsd(dusdc)}</strong> dUSDC
                {sol !== null && <span className="muted"> · {sol.toFixed(3)} SOL</span>}
              </div>
            )}
            {wallet.publicKey && !claimed && (
              <button className="btn small" disabled={!!busy} onClick={onClaim}>
                {busy === "claim" ? t.wallet.claiming : t.wallet.claim}
              </button>
            )}
            <WalletButton />
          </div>
        </div>
      </header>
      <nav aria-label={t.nav.menu} className="tabbar">
        {navItems.map(([r, label]) => (
          <a key={r} href={href(r)} className={route === r ? "tab on" : "tab"} aria-current={route === r ? "page" : undefined}>
            {label}
          </a>
        ))}
      </nav>

      <div className="toast-wrap" aria-live="polite">
        {toast && (
          <div className={`toast ${toast.kind}${toast.sig ? " pass-toast" : ""}`} role={toast.kind === "err" ? "alert" : "status"}>
            {toast.sig && (
              <span className="toast-stub" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="18" height="18">
                  <path d="M2 16l20-6-2-3-7 2-6-5-2 1 4 5-5 1.5-2-2-1.5.5z" fill="currentColor" />
                </svg>
              </span>
            )}
            <span>
              {toast.text}{" "}
              {toast.sig && (
                <a href={explorerTx(toast.sig)} target="_blank" rel="noreferrer">
                  {t.wallet.viewTx}
                </a>
              )}
            </span>
            <button className="toast-x" onClick={() => setToast(null)} aria-label={t.wallet.dismiss}>
              ×
            </button>
          </div>
        )}
      </div>

      <main id="main" tabIndex={-1}>
        {route === "home" && (
          <Landing markets={markets} loading={loading} refresh={refresh} openMarket={openMarket} newHedge={newHedge} go={go} />
        )}
        {route === "board" && (
          <div className="page">
            <Board markets={markets} loading={loading} refresh={refresh} openMarket={openMarket} full />
          </div>
        )}
        {route === "hedge" && (
          <div className="page">
            <HedgePanel
              key={selected?.pda.toBase58() ?? "new"}
              selected={selected}
              markets={markets}
              provider={provider}
              walletPk={wallet.publicKey}
              dusdc={dusdc}
              busy={busy}
              run={run}
              onPick={(m) => setSelected(m)}
            />
          </div>
        )}
        {route === "mine" && (
          <div className="page">
            <Mine positions={positions} connected={!!wallet.publicKey} busy={busy} provider={provider} run={run} openMarket={openMarket} />
          </div>
        )}
        {route === "how" && (
          <div className="page">
            <HowSteps />
            <WhyPm />
          </div>
        )}
      </main>

      <Footer go={go} />
    </>
  );
}

// ---------------------------------------------------------------------------
// Landing

function Landing(props: {
  markets: FlightMarket[];
  loading: boolean;
  refresh: () => void;
  openMarket: (m: FlightMarket) => void;
  newHedge: () => void;
  go: (r: Route) => void;
}) {
  const { t, lang } = useI18n();
  const { markets, loading, refresh, openMarket, newHedge } = props;
  // depth parallax: layers drift against the pointer ("Particle Self" reference, re-made for the board)
  const parallax = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType !== "mouse") return;
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--mx", ((e.clientX - r.left) / r.width - 0.5).toFixed(3));
    e.currentTarget.style.setProperty("--my", ((e.clientY - r.top) / r.height - 0.5).toFixed(3));
  };
  return (
    <>
      <section className="hero" onPointerMove={parallax}>
        <div className="hero-grid page">
          <div className="hero-copy">
            <p className="kicker">{t.hero.kicker}</p>
            <h1>
              <span className="h1-line">
                <span>{t.hero.title1}</span>
              </span>
              <span className="h1-line h1-accent">
                <span>{t.hero.title2}</span>
              </span>
            </h1>
            <p className="hero-sub">{t.hero.sub}</p>
            <div className="hero-cta">
              <button className="btn big" onClick={newHedge}>
                {t.hero.ctaHedge}
                <Arrow />
              </button>
              <button
                className="btn ghost big"
                onClick={() => document.getElementById("departures")?.scrollIntoView({ behavior: "smooth", block: "start" })}
              >
                {t.hero.ctaBoard}
              </button>
            </div>
            <p className="fineprint">{t.hero.fine}</p>
          </div>
          <HeroBoard markets={markets} onOpen={openMarket} />
        </div>
      </section>

      <div className="page" id="departures">
        <Board markets={markets} loading={loading} refresh={refresh} openMarket={openMarket} />
        <HedgeBuilder markets={markets} onOpen={openMarket} />
        <RouteMap markets={markets} />
        <DemoVideo />
      </div>

      <Problem />
      <div className="page">
        <Tour />
        <SettledShelf markets={markets} lang={lang} />
        <WhyPm />
        <Faq />
        <section className="cta-band" data-reveal>
          <div className="cta-flap" aria-hidden="true">
            <BoardingFlap />
          </div>
          <h2>{t.cta.title}</h2>
          <button className="btn big" onClick={newHedge}>
            {t.cta.button}
            <Arrow />
          </button>
        </section>
      </div>
    </>
  );
}

function Arrow() {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" className="arrow">
      <path d="M4 10h11M11 5l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Tilted 3D departure board in the hero, rotating through live markets. */
function HeroBoard({ markets, onOpen }: { markets: FlightMarket[]; onOpen: (m: FlightMarket) => void }) {
  const { t } = useI18n();
  const live = markets.filter(isOpen);
  const pool = live.length ? live : markets;
  const [page, setPage] = useState(0);
  const ROWS = 5;
  useEffect(() => {
    if (pool.length <= ROWS) return;
    const id = setInterval(() => setPage((p) => p + 1), 6000);
    return () => clearInterval(id);
  }, [pool.length]);
  const rows: (FlightMarket | null)[] = Array.from({ length: ROWS }, (_, i) =>
    pool.length ? pool[(page * ROWS + i) % pool.length] ?? null : null,
  );
  const now = new Date();
  const clock = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  return (
    <div className="hero-visual">
      <GlobeArcs />
      <div className="stage">
        <div className="board3d">
          <div className="b3-head">
            <span className="b3-title">
              <FlapText text="DEPARTURES" stagger={40} />
            </span>
            <span className="b3-clock">
              <FlapText text={clock} />
            </span>
          </div>
          <div className="b3-cols" aria-hidden="true">
            <span>{t.board.flight}</span>
            <span>{t.board.route}</span>
            <span className="r">P(LATE)</span>
          </div>
          <ul className="b3-rows">
            {rows.map((m, i) => (
              <li key={i}>
                {m ? (
                  <button className="b3-row" onClick={() => onOpen(m)} aria-label={`${m.spec.flight} ${m.spec.origin}-${m.spec.dest} ${fmtPct(m.pYes)}`}>
                    <FlapText text={m.spec.flight} pad={6} />
                    <FlapText text={`${m.spec.origin}-${m.spec.dest}`} pad={7} />
                    <FlapText text={m.resolved ? "--" : fmtPct(m.pYes)} pad={5} className="b3-odds" />
                  </button>
                ) : (
                  <div className="b3-row ph" aria-hidden="true">
                    <FlapText text="" pad={6} />
                    <FlapText text="" pad={7} />
                    <FlapText text="" pad={5} />
                  </div>
                )}
              </li>
            ))}
          </ul>
          <div className="b3-foot">{pool.length ? t.hero.boardTitle : t.hero.boardEmpty}</div>
        </div>
      </div>
    </div>
  );
}

function Board(props: {
  markets: FlightMarket[];
  loading: boolean;
  refresh: () => void;
  openMarket: (m: FlightMarket) => void;
  full?: boolean;
}) {
  const { t, lang } = useI18n();
  const { markets, loading, refresh, openMarket, full } = props;
  return (
    <section className="board" aria-labelledby="board-h" data-reveal>
      <div className="board-head">
        <div>
          <h2 id="board-h">
            <span className="board-ico" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="22" height="22">
                <path d="M2 16l20-6-2-3-7 2-6-5-2 1 4 5-5 1.5-2-2-1.5.5z" fill="currentColor" />
                <path d="M2 20h20" stroke="currentColor" strokeWidth="1.6" />
              </svg>
            </span>
            {t.board.title}
          </h2>
          <p className="muted small">{t.board.sub}</p>
        </div>
        <div className="board-tools">
          {!loading && <span className="count">{t.board.markets(markets.length)}</span>}
          <button className="btn ghost small" onClick={refresh}>
            {t.board.refresh}
          </button>
        </div>
      </div>
      {loading ? (
        <div className="skeleton" aria-busy="true">
          <span className="sr-only">{t.board.loading}</span>
          {Array.from({ length: full ? 6 : 4 }, (_, i) => (
            <div key={i} className="sk-row" />
          ))}
        </div>
      ) : markets.length === 0 ? (
        <p className="muted pad">{t.board.empty}</p>
      ) : (
        <div className="table-wrap">
          <table className="fids">
            <thead>
              <tr>
                <th scope="col">{t.board.flight}</th>
                <th scope="col">{t.board.route}</th>
                <th scope="col">{t.board.date}</th>
                <th scope="col">{t.board.arrival}</th>
                <th scope="col" className="r">
                  {t.board.odds}
                </th>
                <th scope="col" className="r">
                  {t.board.cost}
                </th>
                <th scope="col">{t.board.status}</th>
                <th scope="col">
                  <span className="sr-only">{t.board.open}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {markets.map((m, i) => {
                const cost = isOpen(m) ? spendForPayout(m, 100 * MICRO, "yes") : null;
                return (
                  <tr key={m.pda.toBase58()} onClick={() => openMarket(m)} style={{ "--i": i } as CSSProperties}>
                    <td data-label={t.board.flight}>
                      <FlapText text={m.spec.flight} className="sm" />
                    </td>
                    <td data-label={t.board.route} className="mono">
                      {m.spec.origin} <span className="muted">→</span> {m.spec.dest}
                    </td>
                    <td data-label={t.board.date}>{prettyDate(m.spec.date, lang)}</td>
                    <td data-label={t.board.arrival}>{fmtTime(m.scheduledArrival, lang)}</td>
                    <td data-label={t.board.odds} className="r">
                      {m.resolved ? (
                        <span className="muted">—</span>
                      ) : (
                        // remounts when the price changes, so the cell flashes on every live update
                        <span className="odds-flash" key={fmtPct(m.pYes)}>
                          <FlapText text={fmtPct(m.pYes)} className="sm odds" />
                        </span>
                      )}
                    </td>
                    <td data-label={t.board.cost} className="r mono">
                      {cost === null ? "—" : fmtUsd(cost)}
                    </td>
                    <td data-label={t.board.status}>
                      {m.resolved ? (
                        <span className={m.winningSide === 1 ? "st late" : "st ontime"}>
                          {m.winningSide === 1 ? t.board.late(m.spec.thresholdMin / 60) : t.board.ontime}
                        </span>
                      ) : m.endTs <= Date.now() / 1000 ? (
                        <span className="st wait">{t.board.awaiting}</span>
                      ) : (
                        <span className="st open">{t.board.closesIn(timeLeft(m.endTs, t))}</span>
                      )}
                    </td>
                    <td className="r">
                      <button
                        className={m.resolved ? "btn ghost small" : "btn small"}
                        onClick={(e) => {
                          e.stopPropagation();
                          openMarket(m);
                        }}
                        aria-label={`${m.resolved ? t.board.view : t.board.open} ${m.spec.flight}`}
                      >
                        {m.resolved ? t.board.view : t.board.open}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Problem() {
  const { t } = useI18n();
  const facts = [
    { big: t.problem.f1Big, text: t.problem.f1, src: t.problem.f1Src, url: "https://www.aljazeera.com/economy/2025/11/14/trump-admin-to-end-plan-requiring-airlines-to-pay-passengers-for-delays" },
    { big: t.problem.f2Big, text: t.problem.f2, src: t.problem.f2Src, url: "https://www.govinfo.gov/content/pkg/FR-2025-11-17/html/2025-20042.htm" },
    { big: t.problem.f3Big, text: t.problem.f3, src: t.problem.f3Src, url: "https://engineering.berkeley.edu/news/2010/11/flight-delays-cost-more-than-just-time/" },
    { big: t.problem.f4Big, text: t.problem.f4, src: t.problem.f4Src, url: "https://nltimes.nl/node/93521" },
  ];
  return (
    <section className="problem" aria-labelledby="prob-h">
      <div className="page">
        <header className="sec-head" data-reveal>
          <p className="kicker">{t.problem.kicker}</p>
          <h2 id="prob-h">{t.problem.title}</h2>
        </header>
        <div className="facts">
          {facts.map((f, i) => (
            <Tilt key={i} className="fact-wrap">
              <article className="fact" data-reveal style={{ transitionDelay: `${i * 70}ms` }}>
                <span className="fact-n">0{i + 1}</span>
                <p className="fact-big">{f.big}</p>
                <p>{f.text}</p>
                <a href={f.url} target="_blank" rel="noreferrer" className="src">
                  {f.src} ↗
                </a>
              </article>
            </Tilt>
          ))}
        </div>
        <div className="before" data-reveal>
          <h3>{t.problem.beforeTitle}</h3>
          <div className="before-grid">
            <p>
              {t.problem.b1}{" "}
              <a href="https://www.postonline.co.uk/personal/4461796/axa-stops-selling-blockchain-flight-delay-product" target="_blank" rel="noreferrer" className="src">
                {t.problem.b1Src} ↗
              </a>
            </p>
            <p>
              {t.problem.b2}{" "}
              <a href="https://fortune.com/2026/07/27/kalshi-tiptoes-back-into-canceled-flight-markets-with-jfk-airport-wager/" target="_blank" rel="noreferrer" className="src">
                Fortune ↗
              </a>{" "}
              <a href="https://techcrunch.com/2026/08/11/flightaware-sues-kalshi-over-flight-cancellation-prediction-markets/" target="_blank" rel="noreferrer" className="src">
                {t.problem.b2Src} ↗
              </a>
            </p>
            <p className="before-us">{t.problem.b3}</p>
          </div>
        </div>
      </div>
    </section>
  );
}

/** The recorded walkthrough: every transaction in it is real and on devnet. */
function DemoVideo() {
  const { t } = useI18n();
  return (
    <section className="demo" aria-labelledby="demo-h">
      <header className="sec-head" data-reveal>
        <p className="kicker">{t.demo.kicker}</p>
        <h2 id="demo-h">{t.demo.title}</h2>
        <p className="demo-sub">{t.demo.sub}</p>
      </header>
      <div className="laptop" data-reveal>
        <div className="laptop-lid">
          <div className="demo-frame">
            <video controls preload="none" playsInline poster="./demo-poster.jpg" aria-label={t.demo.title}>
              <source src="./demo.mp4" type="video/mp4" />
            </video>
          </div>
        </div>
        <div className="laptop-base" aria-hidden="true" />
      </div>
      <p className="muted small demo-note">{t.demo.note}</p>
    </section>
  );
}

function HowSteps() {
  const { t } = useI18n();
  const steps = [
    [t.how.s1t, t.how.s1],
    [t.how.s2t, t.how.s2],
    [t.how.s3t, t.how.s3],
    [t.how.s4t, t.how.s4],
  ];
  return (
    <section className="how" aria-labelledby="how-h">
      <header className="sec-head" data-reveal>
        <p className="kicker">{t.how.kicker}</p>
        <h2 id="how-h">{t.how.title}</h2>
      </header>
      <ol className="steps">
        {steps.map(([h, p], i) => (
          <li key={i} data-reveal style={{ transitionDelay: `${i * 80}ms` }}>
            <span className="step-n" aria-hidden="true">
              <FlapText text={`0${i + 1}`} />
            </span>
            <h3>{h}</h3>
            <p>{p}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

function WhyPm() {
  const { t } = useI18n();
  const rows: [string, string, boolean][] = [
    [t.why.cpmm, t.why.cpmmV, false],
    [t.why.book, t.why.bookV, false],
    [t.why.lmsr, t.why.lmsrV, false],
    [t.why.pari, t.why.pariV, false],
    [t.why.pm, t.why.pmV, true],
  ];
  return (
    <section className="why" aria-labelledby="why-h">
      <header className="sec-head" data-reveal>
        <p className="kicker">{t.why.kicker}</p>
        <h2 id="why-h">{t.why.title}</h2>
      </header>
      <div className="why-grid">
        <div className="why-left" data-reveal>
          <p className="lead">{t.why.lead}</p>
          <figure className="formula">
            <LiquidityCurve />
            <figcaption>
              <code>
                L<sub>eff</sub> = L<sub>0</sub> · √(T − t)
              </code>
              <span>{t.why.formula}</span>
              <a href="https://www.paradigm.xyz/2024/11/pm-amm" target="_blank" rel="noreferrer" className="src">
                {t.why.formulaNote} ↗
              </a>
            </figcaption>
          </figure>
        </div>
        <div className="cmp" data-reveal role="table" aria-label={t.why.kicker}>
          <div className="cmp-row cmp-head" role="row">
            <span role="columnheader">{t.why.colModel}</span>
            <span role="columnheader">{t.why.colVerdict}</span>
          </div>
          {rows.map(([m, v, good]) => (
            <div key={m} className={good ? "cmp-row good" : "cmp-row"} role="row">
              <span role="rowheader" className="cmp-m">
                <span className={good ? "mark ok" : "mark no"} aria-hidden="true">
                  {good ? "✓" : "×"}
                </span>
                {m}
              </span>
              <span role="cell">{v}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="solana" data-reveal>
        <div>
          <h3>{t.why.solTitle}</h3>
          <p>{t.why.sol}</p>
        </div>
        <a className="btn ghost" href="https://www.paradigm.xyz/2024/11/pm-amm" target="_blank" rel="noreferrer">
          {t.why.paper} ↗
        </a>
      </div>
    </section>
  );
}

/** L·√(T−t) drawn as the pool's depth shrinking to the arrival deadline. */
function LiquidityCurve() {
  const pts = Array.from({ length: 41 }, (_, i) => {
    const x = i / 40;
    const y = Math.sqrt(1 - x);
    return `${(20 + x * 300).toFixed(1)},${(150 - y * 120).toFixed(1)}`;
  }).join(" ");
  return (
    <svg viewBox="0 0 340 180" className="curve" aria-hidden="true">
      <line x1="20" y1="150" x2="325" y2="150" className="ax" />
      <line x1="20" y1="20" x2="20" y2="150" className="ax" />
      <polygon points={`20,150 ${pts} 320,150`} className="curve-fill" />
      <polyline points={pts} className="curve-line" />
      <line x1="320" y1="20" x2="320" y2="150" className="deadline" />
      <text x="316" y="172" textAnchor="end" className="lbl">
        T = sched + 2h
      </text>
      <text x="24" y="172" className="lbl">
        t₀
      </text>
      <text x="28" y="18" className="lbl">
        L_eff
      </text>
    </svg>
  );
}

function Faq() {
  const { t } = useI18n();
  const qs = [
    [t.faq.q1, t.faq.a1],
    [t.faq.q2, t.faq.a2],
    [t.faq.q3, t.faq.a3],
    [t.faq.q4, t.faq.a4],
    [t.faq.q5, t.faq.a5],
    [t.faq.q6, t.faq.a6],
    [t.faq.q7, t.faq.a7],
    [t.faq.q8, t.faq.a8],
  ];
  return (
    <section className="faq" aria-labelledby="faq-h">
      <header className="sec-head" data-reveal>
        <p className="kicker">{t.faq.kicker}</p>
        <h2 id="faq-h">{t.faq.title}</h2>
      </header>
      <div className="faq-list" data-reveal>
        {qs.map(([q, a], i) => (
          <details key={i}>
            <summary>
              <span>{q}</span>
              <span className="plus" aria-hidden="true" />
            </summary>
            <p>{a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

function Footer({ go }: { go: (r: Route) => void }) {
  const { t } = useI18n();
  const pid = PM_AMM_PROGRAM_ID.toBase58();
  return (
    <footer className="foot">
      <div className="page foot-grid">
        <div className="foot-brand">
          <a className="brand" href={href("home")}>
            <Logo size={28} />
            <span className="brand-word">
              Delay<b>Hedge</b>
            </span>
          </a>
          <p className="muted">{t.foot.tagline}</p>
          <p className="muted small">{t.foot.play}</p>
        </div>
        <nav aria-label={t.foot.product}>
          <h3>{t.foot.product}</h3>
          <button className="flink" onClick={() => go("board")}>
            {t.nav.board}
          </button>
          <button className="flink" onClick={() => go("hedge")}>
            {t.nav.hedge}
          </button>
          <button className="flink" onClick={() => go("mine")}>
            {t.nav.mine}
          </button>
          <button className="flink" onClick={() => go("how")}>
            {t.nav.how}
          </button>
        </nav>
        <div>
          <h3>{t.foot.sources}</h3>
          <a className="flink" href="https://www.paradigm.xyz/2024/11/pm-amm" target="_blank" rel="noreferrer">
            Paradigm · pm-AMM
          </a>
          <a className="flink" href="https://predict-pm-amm.dev" target="_blank" rel="noreferrer">
            $PREDICT pm-AMM
          </a>
          <a className="flink mono" href={explorerAcct(pid)} target="_blank" rel="noreferrer">
            {t.foot.program} {pid.slice(0, 6)}…
          </a>
        </div>
      </div>
      <div className="page foot-base">
        <span>{t.foot.built}</span>
        <span className="mono">SOLANA · DEVNET</span>
      </div>
    </footer>
  );
}

// ---------------------------------------------------------------------------
// My hedges

function Mine(props: {
  positions: Position[];
  connected: boolean;
  busy: string | null;
  provider: AnchorProvider | null;
  run: (label: string, fn: () => Promise<string>, ok: string) => Promise<void>;
  openMarket: (m: FlightMarket) => void;
}) {
  const { t, lang } = useI18n();
  const { positions, connected, busy, provider, run, openMarket } = props;
  return (
    <section className="card" aria-labelledby="mine-h">
      <h2 id="mine-h">{t.mine.title}</h2>
      {!connected ? (
        <p className="muted">{t.mine.connect}</p>
      ) : positions.length === 0 ? (
        <p className="muted">{t.mine.none}</p>
      ) : (
        <div className="table-wrap">
          <table className="fids">
            <thead>
              <tr>
                <th scope="col">{t.mine.flight}</th>
                <th scope="col">{t.mine.date}</th>
                <th scope="col" className="r">
                  {t.mine.yes}
                </th>
                <th scope="col" className="r">
                  {t.mine.no}
                </th>
                <th scope="col" className="r">
                  {t.mine.worth}
                </th>
                <th scope="col">{t.mine.status}</th>
                <th scope="col">
                  <span className="sr-only">{t.mine.open}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {positions.map((p) => {
                const m = p.market;
                const worth = p.yes * m.pYes + p.no * (1 - m.pYes);
                const won = m.resolved && ((m.winningSide === 1 && p.yes > 0) || (m.winningSide === 2 && p.no > 0));
                return (
                  <tr key={m.pda.toBase58()}>
                    <td data-label={t.mine.flight}>
                      <FlapText text={m.spec.flight} className="sm" />
                    </td>
                    <td data-label={t.mine.date}>{prettyDate(m.spec.date, lang)}</td>
                    <td data-label={t.mine.yes} className="r mono">
                      {(p.yes / MICRO).toFixed(2)}
                    </td>
                    <td data-label={t.mine.no} className="r mono">
                      {(p.no / MICRO).toFixed(2)}
                    </td>
                    <td data-label={t.mine.worth} className="r mono">
                      {fmtUsd(worth)}
                    </td>
                    <td data-label={t.mine.status}>
                      {m.resolved ? (m.winningSide === 1 ? t.mine.wasLate : t.mine.wasOn) : t.mine.openState(fmtPct(m.pYes))}
                    </td>
                    <td className="r">
                      {won ? (
                        <button
                          className="btn small"
                          disabled={!!busy || !provider}
                          onClick={() => run("redeem", () => signingClient(provider!).send.claimWinnings(m.pda), t.mine.claimedOk)}
                        >
                          {busy === "redeem" ? t.mine.claiming : t.mine.claim}
                        </button>
                      ) : (
                        <button className="btn small ghost" onClick={() => openMarket(m)}>
                          {t.mine.open}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Hedge my flight

type Parsed = {
  flight: string;
  date: string;
  origin: string;
  dest: string;
  scheduledArrivalLocal: string;
  confidence: number | string;
};

function HedgePanel(props: {
  selected: FlightMarket | null;
  markets: FlightMarket[];
  provider: AnchorProvider | null;
  walletPk: PublicKey | null;
  dusdc: number | null;
  busy: string | null;
  run: (label: string, fn: () => Promise<string>, ok: string) => Promise<void>;
  onPick: (m: FlightMarket | null) => void;
}) {
  const { t, lang } = useI18n();
  const { selected, markets, provider, walletPk, dusdc, busy, run, onPick } = props;
  const tomorrow = new Date(Date.now() + 86400000);
  const [flight, setFlight] = useState(selected?.spec.flight ?? "");
  const [date, setDate] = useState(
    selected
      ? `${selected.spec.date.slice(0, 4)}-${selected.spec.date.slice(4, 6)}-${selected.spec.date.slice(6, 8)}`
      : tomorrow.toISOString().slice(0, 10),
  );
  const [origin, setOrigin] = useState(selected?.spec.origin ?? "");
  const [dest, setDest] = useState(selected?.spec.dest ?? "");
  const [arrival, setArrival] = useState("");
  const [threshold, setThreshold] = useState(selected?.spec.thresholdMin ?? DEFAULT_THRESHOLD_MIN);
  const [payout, setPayout] = useState(100);
  const [side, setSide] = useState<"yes" | "no">("yes");
  const [startOdds, setStartOdds] = useState(15);
  const [seed, setSeed] = useState(100);
  const [lookup, setLookup] = useState<string>("");
  const [mail, setMail] = useState("");
  const [parseState, setParseState] = useState<{ kind: "idle" | "busy" | "ok" | "warn"; text: string }>({ kind: "idle", text: "" });
  const skipLookupFor = useRef<string | null>(null);

  const f = normalizeFlight(flight);
  const ymd = date.replace(/-/g, "");
  const match =
    selected ??
    markets.find((m) => m.spec.flight === f && m.spec.date === ymd && m.spec.thresholdMin === threshold && !m.resolved) ??
    null;

  useEffect(() => {
    if (selected || !isValidFlight(f)) return;
    if (skipLookupFor.current === f) return; // airports came from the booking email
    let live = true;
    const tm = setTimeout(async () => {
      setLookup(t.hedge.lookingUp);
      const r = await lookupRoute(f);
      if (!live) return;
      if (r) {
        setOrigin(r.origin);
        setDest(r.dest);
        setLookup(t.hedge.routeFound(r.airline ?? t.hedge.routeDefault, r.origin, r.dest));
      } else setLookup(t.hedge.routeNone);
    }, 450);
    return () => {
      live = false;
      clearTimeout(tm);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f, selected]);

  const parseMail = async () => {
    if (!mail.trim()) return;
    setParseState({ kind: "busy", text: "" });
    try {
      const r = await fetch(`${API_BASE}/api/parse-itinerary`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: mail }),
      });
      const ct = r.headers.get("content-type") ?? "";
      if (r.status === 404 || r.status === 405 || !ct.includes("json")) {
        setParseState({ kind: "warn", text: t.hedge.pasteMissing });
        return;
      }
      const j = (await r.json()) as Partial<Parsed>;
      if (!r.ok || !j.flight || !isValidFlight(j.flight)) {
        setParseState({ kind: "warn", text: t.hedge.pasteFail });
        return;
      }
      const fl = normalizeFlight(j.flight);
      if (j.origin && j.dest) skipLookupFor.current = fl;
      setFlight(fl);
      if (j.date && /^\d{4}-\d{2}-\d{2}$/.test(j.date)) setDate(j.date);
      if (j.origin) setOrigin(j.origin.toUpperCase().slice(0, 3));
      if (j.dest) setDest(j.dest.toUpperCase().slice(0, 3));
      if (j.scheduledArrivalLocal && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(j.scheduledArrivalLocal))
        setArrival(j.scheduledArrivalLocal.slice(0, 16));
      setLookup("");
      const c = typeof j.confidence === "number" ? `${Math.round(j.confidence <= 1 ? j.confidence * 100 : j.confidence)}%` : String(j.confidence ?? "?");
      setParseState({ kind: "ok", text: t.hedge.pasteOk(fl, c) });
    } catch {
      setParseState({ kind: "warn", text: t.hedge.pasteMissing });
    }
  };

  const now = Math.floor(Date.now() / 1000);
  const closed = match ? match.endTs <= now : false;
  const payoutMicro = payout * MICRO;
  const spend = match && !match.resolved && !closed ? spendForPayout(match, payoutMicro, side) : null;
  const after = match && spend ? quoteBuy(match, spend, side) : null;

  const buy = () => {
    if (!provider || !match || !spend || !after) return;
    const minOut = Math.floor(after.output * 0.99);
    return run(
      "buy",
      () => signingClient(provider).send.swap(match.pda, side === "yes" ? "usdcToYes" : "usdcToNo", spend, minOut),
      side === "yes"
        ? t.hedge.okYes(match.spec.flight, match.spec.thresholdMin / 60, fmtUsd(after.output))
        : t.hedge.okNo(match.spec.flight, fmtUsd(after.output)),
    );
  };

  const create = () => {
    if (!provider) return;
    const arr = Math.floor(new Date(arrival).getTime() / 1000);
    const endTs = arr + threshold * 60;
    const durationSecs = endTs - Math.floor(Date.now() / 1000);
    const name = encodeName({ flight: f, date: ymd, origin: origin.toUpperCase(), dest: dest.toUpperCase(), thresholdMin: threshold });
    return run(
      "create",
      async () => {
        const res = await signingClient(provider).send.createMarket({
          name,
          durationSecs,
          initialPriceBps: Math.round(startOdds * 100),
          depositUsdc: seed,
        });
        return res.signature;
      },
      t.hedge.okCreate(f),
    );
  };

  const resolve = (s: "yes" | "no") =>
    provider && match && run("resolve", () => signingClient(provider).send.resolveMarket(match.pda, s), t.hedge.okResolve);

  const arrUnix = arrival ? Math.floor(new Date(arrival).getTime() / 1000) : 0;
  const createErr = !isValidFlight(f)
    ? t.hedge.eFlight
    : !/^[A-Z]{3}$/i.test(origin) || !/^[A-Z]{3}$/i.test(dest)
      ? t.hedge.eAirports
      : !arrival
        ? t.hedge.eArrival
        : arrUnix + threshold * 60 - now < 600
          ? t.hedge.eSoon
          : dusdc !== null && dusdc < seed * MICRO
            ? t.hedge.eFunds
            : null;

  const isCreator = match && walletPk && match.creator.equals(walletPk);
  const openMarkets = markets.filter(isOpen).slice(0, 6);

  return (
    <section className="hedge" aria-labelledby="hedge-h">
      <div className="hedge-main card">
        <div className="hedge-top">
          <h2 id="hedge-h">
            {match ? (
              <>
                <FlapText text={match.spec.flight} /> <span className="hroute">{match.spec.origin} → {match.spec.dest}</span>
              </>
            ) : (
              t.hedge.title
            )}
          </h2>
          {selected && (
            <button className="btn ghost small" onClick={() => onPick(null)}>
              {t.hedge.another}
            </button>
          )}
        </div>

        {!selected && (
          <>
            <div className="paste">
              <label htmlFor="mail" className="paste-l">
                <span className="paste-t">{t.hedge.pasteTitle}</span>
                <span className="muted small">{t.hedge.pasteHint}</span>
              </label>
              <textarea id="mail" rows={4} value={mail} onChange={(e) => setMail(e.target.value)} placeholder={t.hedge.pastePlaceholder} />
              <div className="paste-row">
                <button className="btn ghost small" onClick={parseMail} disabled={!mail.trim() || parseState.kind === "busy"}>
                  {parseState.kind === "busy" ? t.hedge.pasteBusy : t.hedge.pasteBtn}
                </button>
                <span className={`paste-msg ${parseState.kind}`} role="status">
                  {parseState.text}
                </span>
              </div>
            </div>
            <p className="divider">
              <span>{t.hedge.or}</span>
            </p>
            <div className="form">
              <label>
                {t.hedge.flight}
                <input value={flight} onChange={(e) => setFlight(e.target.value)} placeholder="UA1234" autoComplete="off" />
              </label>
              <label>
                {t.hedge.date}
                <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </label>
              <label>
                {t.hedge.threshold}
                <select value={threshold} onChange={(e) => setThreshold(Number(e.target.value))}>
                  <option value={60}>{t.hedge.th1}</option>
                  <option value={120}>{t.hedge.th2}</option>
                  <option value={180}>{t.hedge.th3}</option>
                </select>
              </label>
              {lookup && <p className="muted small full">{lookup}</p>}
            </div>
          </>
        )}

        {match ? (
          <>
            <div className="stats">
              <div className="stat-odds">
                <span className="label">{t.hedge.oddsOf(match.spec.thresholdMin / 60)}</span>
                <span className="big">{match.resolved ? "—" : <FlapText text={fmtPct(match.pYes)} />}</span>
              </div>
              <div>
                <span className="label">{t.hedge.sched}</span>
                <span>{fmtTime(match.scheduledArrival, lang)}</span>
              </div>
              <div>
                <span className="label">{t.hedge.closes}</span>
                <span>{closed ? t.hedge.closedWord : t.hedge.inT(timeLeft(match.endTs, t))}</span>
              </div>
            </div>

            {match.resolved ? (
              <>
                <p className="result">
                  {match.winningSide === 1 ? t.hedge.resultYes : t.hedge.resultNo} {t.hedge.claimUnder}
                </p>
                <Evidence market={match} />
              </>
            ) : closed ? (
              <div className="result">
                <p>{t.hedge.closedText}</p>
                <p className="small">
                  {t.hedge.checkIt}{" "}
                  {evidenceLinks(match.spec).map((l) => (
                    <a key={l.url} href={l.url} target="_blank" rel="noreferrer" className="evid">
                      {l.label}
                    </a>
                  ))}
                </p>
                <Evidence market={match} />
                {isCreator && (
                  <div className="row">
                    <button className="btn" disabled={!!busy} onClick={() => resolve("yes")}>
                      {t.hedge.resolveLate(match.spec.thresholdMin / 60)}
                    </button>
                    <button className="btn ghost" disabled={!!busy} onClick={() => resolve("no")}>
                      {t.hedge.resolveOn}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <>
                <div className="sides" role="radiogroup">
                  <button role="radio" aria-checked={side === "yes"} className={side === "yes" ? "side on" : "side"} onClick={() => setSide("yes")}>
                    <strong>{t.hedge.protect}</strong>
                    <span>{t.hedge.protectSub}</span>
                  </button>
                  <button role="radio" aria-checked={side === "no"} className={side === "no" ? "side on" : "side"} onClick={() => setSide("no")}>
                    <strong>{t.hedge.ontime}</strong>
                    <span>{t.hedge.ontimeSub}</span>
                  </button>
                </div>
                <fieldset className="payout">
                  <legend>{t.hedge.receive}</legend>
                  <div className="chips">
                    {[25, 50, 100, 250].map((v) => (
                      <button key={v} className={payout === v ? "chip on" : "chip"} aria-pressed={payout === v} onClick={() => setPayout(v)}>
                        ${v}
                      </button>
                    ))}
                    <input
                      type="number"
                      min={1}
                      value={payout}
                      aria-label={t.hedge.custom}
                      onChange={(e) => setPayout(Math.max(1, Number(e.target.value) || 1))}
                    />
                  </div>
                </fieldset>
                {spend !== null && after && (
                  <div className="quote">
                    <div className="q-line">
                      <span>{t.hedge.youPay}</span>
                      <strong className="q-big">{fmtUsd(spend)}</strong>
                      <span>{t.hedge.now}</span>
                    </div>
                    <div>
                      {side === "yes" ? t.hedge.ifLate : t.hedge.ifOn} <strong className="amber">{fmtUsd(after.output)}</strong>.{" "}
                      {t.hedge.otherwise(fmtUsd(spend))}
                    </div>
                    <div className="muted small">
                      {t.hedge.fee(fmtPct(side === "yes" ? after.priceAfter : 1 - after.priceAfter), side === "no" ? t.hedge.wOn : t.hedge.wLate)}
                    </div>
                  </div>
                )}
                {!walletPk ? (
                  <p className="muted connect-note">{t.hedge.connectBuy}</p>
                ) : (
                  <button
                    className="btn wide"
                    disabled={!!busy || !spend || (dusdc !== null && spend !== null && dusdc < spend)}
                    onClick={buy}
                  >
                    {busy === "buy"
                      ? t.hedge.confirm
                      : dusdc !== null && spend !== null && dusdc < spend
                        ? t.hedge.notEnough
                        : side === "yes"
                          ? t.hedge.buyYes(spend ? fmtUsd(spend) : "…")
                          : t.hedge.buyNo(spend ? fmtUsd(spend) : "…")}
                  </button>
                )}
              </>
            )}
            <p className="muted small acct">
              {t.hedge.acct}{" "}
              <a href={explorerAcct(match.pda.toBase58())} target="_blank" rel="noreferrer">
                {match.pda.toBase58().slice(0, 8)}…
              </a>{" "}
              {t.hedge.acctOn} <code>{match.name}</code>
            </p>
          </>
        ) : (
          isValidFlight(f) && (
            <div className="newmkt">
              <h3>{t.hedge.noMarket(f)}</h3>
              <p className="muted small">{t.hedge.creatorNote}</p>
              <div className="form">
                <label>
                  {t.hedge.from}
                  <input value={origin} maxLength={3} onChange={(e) => setOrigin(e.target.value.toUpperCase())} placeholder="EWR" />
                </label>
                <label>
                  {t.hedge.to}
                  <input value={dest} maxLength={3} onChange={(e) => setDest(e.target.value.toUpperCase())} placeholder="SFO" />
                </label>
                <label>
                  {t.hedge.arrival}
                  <input type="datetime-local" value={arrival} onChange={(e) => setArrival(e.target.value)} />
                </label>
                <label>
                  {t.hedge.startOdds(startOdds)}
                  <input type="range" min={3} max={60} value={startOdds} onChange={(e) => setStartOdds(Number(e.target.value))} />
                </label>
                <label>
                  {t.hedge.seed}
                  <input type="number" min={20} value={seed} onChange={(e) => setSeed(Math.max(20, Number(e.target.value) || 20))} />
                </label>
              </div>
              {!walletPk ? (
                <p className="muted">{t.hedge.connectOpen}</p>
              ) : (
                <button className="btn wide" disabled={!!busy || !!createErr} onClick={create}>
                  {busy === "create" ? t.hedge.confirm : createErr ?? t.hedge.openFor(f)}
                </button>
              )}
            </div>
          )
        )}
      </div>

      {!selected && openMarkets.length > 0 && (
        <aside className="hedge-side" aria-label={t.hedge.pickBoard}>
          <p className="label">{t.hedge.pickBoard}</p>
          <ul>
            {openMarkets.map((m) => (
              <li key={m.pda.toBase58()}>
                <Tilt max={8}>
                  <button className="pick" onClick={() => onPick(m)}>
                    <FlapText text={m.spec.flight} className="sm" />
                    <span className="mono muted">
                      {m.spec.origin}→{m.spec.dest}
                    </span>
                    <span className="mono amber">{fmtPct(m.pYes)}</span>
                  </button>
                </Tilt>
              </li>
            ))}
          </ul>
        </aside>
      )}
    </section>
  );
}

/** Flight record the market creator wrote with the dh_attest Pinocchio program before settling. */
function Evidence({ market }: { market: FlightMarket }) {
  const { t, lang } = useI18n();
  const [att, setAtt] = useState<Attestation | null | undefined | "error">(undefined);
  useEffect(() => {
    let live = true;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout>;
    const load = () =>
      fetchAttestation(connection, market.pda)
        .then((a) => live && setAtt(a))
        .catch(() => {
          // a throttled RPC call is not the same as "no record": retry before saying anything
          tries += 1;
          if (!live) return;
          if (tries < 5) timer = setTimeout(load, 1200 * tries);
          else setAtt("error");
        });
    load();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [market.pda]);
  if (att === undefined) return <div className="evidence sk-row" aria-busy="true" />;
  if (att === "error")
    return (
      <section className="evidence">
        <h3>{t.evidence.title}</h3>
        <p className="muted small">{t.wallet.busy}</p>
      </section>
    );
  const pda = attestPda(market.pda).toBase58();
  return (
    <section className="evidence" aria-labelledby="ev-h">
      <h3 id="ev-h">{t.evidence.title}</h3>
      {att ? (
        <>
          <p className="muted small">{t.evidence.lead}</p>
          <p className={att.outcome === 1 ? "ev-out late stamp" : "ev-out ontime stamp"}>
            {att.outcome === 1 ? t.evidence.late(market.spec.thresholdMin / 60) : t.evidence.ontime}
          </p>
          <dl className="ev-grid">
            <div>
              <dt>{t.evidence.sched}</dt>
              <dd>{fmtTime(att.scheduledArrival, lang)}</dd>
            </div>
            <div>
              <dt>{t.evidence.actual}</dt>
              <dd>{att.actualArrival === 0 ? t.evidence.cancelled : fmtTime(att.actualArrival, lang)}</dd>
            </div>
            <div>
              <dt>{t.evidence.delay}</dt>
              <dd>{att.actualArrival === 0 ? "—" : t.evidence.minutes(att.delayMinutes)}</dd>
            </div>
            <div>
              <dt>{t.evidence.written}</dt>
              <dd>{fmtTime(att.attestedAt, lang)}</dd>
            </div>
          </dl>
          <p className="small ev-links">
            <span className="muted">{t.evidence.source}:</span>{" "}
            <a href={att.sourceUri} target="_blank" rel="noreferrer">
              {att.sourceUri.replace(/^https?:\/\//, "").slice(0, 48)}
            </a>
            <span className="muted"> · {t.evidence.record}:</span>{" "}
            <a href={explorerAcct(pda)} target="_blank" rel="noreferrer">
              {pda.slice(0, 8)}…
            </a>
          </p>
        </>
      ) : (
        <p className="muted small">{t.evidence.none}</p>
      )}
    </section>
  );
}

/** The boarding banner flips like a real board: on time, delayed, then hedged. */
function BoardingFlap() {
  const words = ["ON TIME", "DELAYED", "HEDGED"];
  const [n, setN] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setN((v) => (v + 1) % words.length), 3200);
    return () => clearInterval(id);
  }, [words.length]);
  return <FlapText text={words[n]} pad={8} />;
}
