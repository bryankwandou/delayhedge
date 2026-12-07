import { useCallback, useEffect, useMemo, useState } from "react";
import { useAnchorWallet, useWallet } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { AnchorProvider } from "@anchor-lang/core";
import { PublicKey } from "@solana/web3.js";
import {
  connection,
  fetchFlightMarkets,
  fetchPositions,
  fmtPct,
  fmtUsd,
  explorerTx,
  explorerAcct,
  MICRO,
  quoteBuy,
  signingClient,
  spendForPayout,
  tokenBalance,
  type FlightMarket,
  type Position,
} from "./pmamm";
import {
  encodeName,
  evidenceLinks,
  isValidFlight,
  lookupRoute,
  normalizeFlight,
  prettyDate,
} from "./flight";
import { DEFAULT_THRESHOLD_MIN, DUSDC_MINT, PM_AMM_PROGRAM_ID } from "./config";
import { claimDusdc, hasClaimed } from "./dispenser";

type Tab = "board" | "hedge" | "mine" | "how";
type Toast = { kind: "ok" | "err"; text: string; sig?: string } | null;

function timeLeft(endTs: number): string {
  const s = endTs - Math.floor(Date.now() / 1000);
  if (s <= 0) return "closed";
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

function fmtTime(unix: number): string {
  return new Date(unix * 1000).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
  });
}

function errText(e: unknown): string {
  const s = e instanceof Error ? e.message : String(e);
  if (/User rejected/i.test(s)) return "You cancelled the transaction in your wallet.";
  if (/insufficient lamports|0x1\b|no record of a prior credit/i.test(s))
    return "This wallet needs a little devnet SOL for fees (switch your wallet to Devnet).";
  return s.split("\n")[0].slice(0, 220);
}

export default function App() {
  const wallet = useWallet();
  const anchorWallet = useAnchorWallet();
  const [tab, setTab] = useState<Tab>("board");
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

  const provider = useMemo(
    () => (anchorWallet ? new AnchorProvider(connection, anchorWallet, { commitment: "confirmed" }) : null),
    [anchorWallet],
  );

  const refresh = useCallback(async () => {
    try {
      const ms = await fetchFlightMarkets();
      setMarkets(ms);
      setSelected((cur) => (cur ? ms.find((m) => m.pda.equals(cur.pda)) ?? cur : cur));
      if (wallet.publicKey) {
        const [p, bal, lamports, c] = await Promise.all([
          fetchPositions(wallet.publicKey, ms),
          tokenBalance(DUSDC_MINT, wallet.publicKey),
          connection.getBalance(wallet.publicKey),
          hasClaimed(wallet.publicKey),
        ]);
        setPositions(p);
        setDusdc(bal);
        setSol(lamports / 1e9);
        setClaimed(c);
      } else {
        setPositions([]);
        setDusdc(null);
        setSol(null);
      }
    } catch (e) {
      setToast({ kind: "err", text: `Could not load markets: ${errText(e)}` });
    } finally {
      setLoading(false);
    }
  }, [wallet.publicKey]);

  useEffect(() => {
    refresh();
    const id = setInterval(() => {
      setTick((t) => t + 1);
      refresh();
    }, 20000);
    return () => clearInterval(id);
  }, [refresh]);

  const run = async (label: string, fn: () => Promise<string>, okText: string) => {
    setBusy(label);
    setToast(null);
    try {
      const sig = await fn();
      setToast({ kind: "ok", text: okText, sig });
      await new Promise((r) => setTimeout(r, 1200));
      await refresh();
    } catch (e) {
      setToast({ kind: "err", text: errText(e) });
    } finally {
      setBusy(null);
    }
  };

  const onClaim = () =>
    provider &&
    run("claim", () => claimDusdc(provider), "250 dUSDC landed in your wallet. Go hedge a flight.");

  const openMarket = (m: FlightMarket) => {
    setSelected(m);
    setTab("hedge");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className="page">
      <header className="top">
        <button className="brand" onClick={() => setTab("board")}>
          <span className="brand-mark">DH</span>
          <span>DelayHedge</span>
        </button>
        <nav>
          {(
            [
              ["board", "Departures"],
              ["hedge", "Hedge my flight"],
              ["mine", "My hedges"],
              ["how", "How it works"],
            ] as [Tab, string][]
          ).map(([t, label]) => (
            <button key={t} className={tab === t ? "nav on" : "nav"} onClick={() => setTab(t)}>
              {label}
            </button>
          ))}
        </nav>
        <div className="wallet-area">
          {wallet.publicKey && (
            <div className="bal">
              <strong>{dusdc === null ? "…" : fmtUsd(dusdc)}</strong> dUSDC
              {sol !== null && <span className="muted"> · {sol.toFixed(3)} SOL</span>}
            </div>
          )}
          {wallet.publicKey && !claimed && (
            <button className="btn small" disabled={!!busy} onClick={onClaim}>
              {busy === "claim" ? "Sending…" : "Get 250 dUSDC"}
            </button>
          )}
          <WalletMultiButton />
        </div>
      </header>

      {toast && (
        <div className={`toast ${toast.kind}`} onClick={() => setToast(null)}>
          {toast.text}{" "}
          {toast.sig && (
            <a href={explorerTx(toast.sig)} target="_blank" rel="noreferrer">
              View transaction
            </a>
          )}
        </div>
      )}

      {tab === "board" && (
        <>
          <section className="hero">
            <h1>Your flight is late. Get paid before you land.</h1>
            <p>
              Hedge your own flight number. If it arrives two or more hours late, or is cancelled, each YES token you hold
              pays 1 dUSDC. Prices come from a pm-AMM market on Solana, so the odds move as delay news comes in.
            </p>
            <div className="hero-cta">
              <button className="btn" onClick={() => { setSelected(null); setTab("hedge"); }}>
                Hedge my flight
              </button>
              <button className="btn ghost" onClick={() => setTab("how")}>
                How it works
              </button>
            </div>
            <p className="fineprint">Devnet demo with play money (dUSDC). Not insurance, not real money.</p>
          </section>

          <section className="board">
            <div className="board-head">
              <h2>Departures</h2>
              <button className="link" onClick={refresh}>
                Refresh
              </button>
            </div>
            {loading ? (
              <p className="muted pad">Loading markets from Solana devnet…</p>
            ) : markets.length === 0 ? (
              <p className="muted pad">No flight markets yet. Open the first one from “Hedge my flight”.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Flight</th>
                      <th>Route</th>
                      <th>Date</th>
                      <th>Sched. arrival</th>
                      <th>Odds of {`≥`}2h late</th>
                      <th>$100 payout costs</th>
                      <th>Status</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {markets.map((m) => {
                      const cost = m.resolved || m.endTs <= Date.now() / 1000 ? null : spendForPayout(m, 100 * MICRO, "yes");
                      return (
                        <tr key={m.pda.toBase58()} onClick={() => openMarket(m)}>
                          <td className="flap">{m.spec.flight}</td>
                          <td className="flap">
                            {m.spec.origin} → {m.spec.dest}
                          </td>
                          <td>{prettyDate(m.spec.date)}</td>
                          <td>{fmtTime(m.scheduledArrival)}</td>
                          <td className="odds">{m.resolved ? "—" : fmtPct(m.pYes)}</td>
                          <td>{cost === null ? "—" : fmtUsd(cost)}</td>
                          <td>
                            {m.resolved ? (
                              <span className={m.winningSide === 1 ? "st late" : "st ontime"}>
                                {m.winningSide === 1 ? `Late ${m.spec.thresholdMin / 60}h+ / cancelled` : "On time"}
                              </span>
                            ) : m.endTs <= Date.now() / 1000 ? (
                              <span className="st wait">Awaiting result</span>
                            ) : (
                              <span className="st open">Closes in {timeLeft(m.endTs)}</span>
                            )}
                          </td>
                          <td>
                            <button className="btn small">Open</button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {tab === "hedge" && (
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
      )}

      {tab === "mine" && (
        <section className="card">
          <h2>My hedges</h2>
          {!wallet.publicKey ? (
            <p className="muted">Connect a devnet wallet to see your positions.</p>
          ) : positions.length === 0 ? (
            <p className="muted">No positions yet.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Flight</th>
                    <th>Date</th>
                    <th>YES (late)</th>
                    <th>NO (on time)</th>
                    <th>Worth now</th>
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {positions.map((p) => {
                    const m = p.market;
                    const worth = p.yes * m.pYes + p.no * (1 - m.pYes);
                    const won = m.resolved && ((m.winningSide === 1 && p.yes > 0) || (m.winningSide === 2 && p.no > 0));
                    return (
                      <tr key={m.pda.toBase58()}>
                        <td className="flap">{m.spec.flight}</td>
                        <td>{prettyDate(m.spec.date)}</td>
                        <td>{(p.yes / MICRO).toFixed(2)}</td>
                        <td>{(p.no / MICRO).toFixed(2)}</td>
                        <td>{fmtUsd(worth)}</td>
                        <td>
                          {m.resolved
                            ? m.winningSide === 1
                              ? "Flight was late: YES pays $1"
                              : "On time: NO pays $1"
                            : `Open · ${fmtPct(m.pYes)} late`}
                        </td>
                        <td>
                          {won ? (
                            <button
                              className="btn small"
                              disabled={!!busy || !provider}
                              onClick={() =>
                                run("redeem", () => signingClient(provider!).send.claimWinnings(m.pda), "Payout claimed to your wallet.")
                              }
                            >
                              {busy === "redeem" ? "Claiming…" : "Claim payout"}
                            </button>
                          ) : (
                            <button className="btn small ghost" onClick={() => openMarket(m)}>
                              Open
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
      )}

      {tab === "how" && <HowItWorks />}

      <footer className="foot">
        <span>
          Built on the open{" "}
          <a href="https://predict-pm-amm.dev" target="_blank" rel="noreferrer">
            $PREDICT pm-AMM
          </a>{" "}
          (program{" "}
          <a href={explorerAcct(PM_AMM_PROGRAM_ID.toBase58())} target="_blank" rel="noreferrer">
            {PM_AMM_PROGRAM_ID.toBase58().slice(0, 6)}…
          </a>
          ) on Solana devnet.
        </span>
        <span className="muted">Play money only. Not insurance or financial advice.</span>
      </footer>
    </div>
  );
}

// ---------------------------------------------------------------------------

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

  const f = normalizeFlight(flight);
  const ymd = date.replace(/-/g, "");
  const match =
    selected ??
    markets.find((m) => m.spec.flight === f && m.spec.date === ymd && m.spec.thresholdMin === threshold && !m.resolved) ??
    null;

  useEffect(() => {
    if (selected || !isValidFlight(f)) return;
    let live = true;
    const t = setTimeout(async () => {
      setLookup("Looking up route…");
      const r = await lookupRoute(f);
      if (!live) return;
      if (r) {
        setOrigin(r.origin);
        setDest(r.dest);
        setLookup(`${r.airline ?? "Route"}: ${r.origin} → ${r.dest} (from open ADS-B route data, check it matches your ticket)`);
      } else setLookup("Route not found. Type the airports from your ticket.");
    }, 450);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [f, selected]);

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
        ? `Hedged. If ${match.spec.flight} lands ${match.spec.thresholdMin / 60}h+ late or is cancelled, you get ${fmtUsd(after.output)}.`
        : `Done. If ${match.spec.flight} is on time you get ${fmtUsd(after.output)}.`,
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
      `Market for ${f} is live. Anyone can now hedge this flight.`,
    );
  };

  const resolve = (s: "yes" | "no") =>
    provider &&
    match &&
    run("resolve", () => signingClient(provider).send.resolveMarket(match.pda, s), "Market resolved. Winners can claim their payout.");

  const arrUnix = arrival ? Math.floor(new Date(arrival).getTime() / 1000) : 0;
  const createErr = !isValidFlight(f)
    ? "Enter a flight number like UA1234."
    : !/^[A-Z]{3}$/i.test(origin) || !/^[A-Z]{3}$/i.test(dest)
      ? "Enter both airports as 3-letter codes."
      : !arrival
        ? "Enter the scheduled arrival time from your ticket."
        : arrUnix + threshold * 60 - now < 600
          ? "The flight must land at least a few minutes from now."
          : dusdc !== null && dusdc < seed * MICRO
            ? "Not enough dUSDC for the starting liquidity."
            : null;

  const isCreator = match && walletPk && match.creator.equals(walletPk);

  return (
    <section className="hedge">
      <div className="card">
        <h2>{match ? `${match.spec.flight} · ${match.spec.origin} → ${match.spec.dest}` : "Hedge my flight"}</h2>
        {selected && (
          <button className="link" onClick={() => onPick(null)}>
            ← another flight
          </button>
        )}
        {!selected && (
          <div className="form">
            <label>
              Flight number
              <input value={flight} onChange={(e) => setFlight(e.target.value)} placeholder="UA1234" />
            </label>
            <label>
              Departure date
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
            <label>
              Delay that pays out
              <select value={threshold} onChange={(e) => setThreshold(Number(e.target.value))}>
                <option value={60}>1 hour or more, or cancelled</option>
                <option value={120}>2 hours or more, or cancelled</option>
                <option value={180}>3 hours or more, or cancelled</option>
              </select>
            </label>
            {lookup && <p className="muted small full">{lookup}</p>}
          </div>
        )}

        {match ? (
          <>
            <div className="stats">
              <div>
                <span className="label">Odds of {match.spec.thresholdMin / 60}h+ late or cancelled</span>
                <span className="big">{match.resolved ? "—" : fmtPct(match.pYes)}</span>
              </div>
              <div>
                <span className="label">Scheduled arrival</span>
                <span>{fmtTime(match.scheduledArrival)}</span>
              </div>
              <div>
                <span className="label">Trading closes</span>
                <span>{closed ? "closed" : `in ${timeLeft(match.endTs)}`}</span>
              </div>
            </div>

            {match.resolved ? (
              <p className="result">
                Result: {match.winningSide === 1 ? "late or cancelled. YES holders get $1 per token." : "on time. NO holders get $1 per token."}{" "}
                Claim it under “My hedges”.
              </p>
            ) : closed ? (
              <div className="result">
                <p>
                  Trading is closed. The market creator now checks the actual arrival time and resolves it.
                </p>
                <p className="small">
                  Check it yourself:{" "}
                  {evidenceLinks(match.spec).map((l) => (
                    <a key={l.url} href={l.url} target="_blank" rel="noreferrer" className="evid">
                      {l.label}
                    </a>
                  ))}
                </p>
                {isCreator && (
                  <div className="row">
                    <button className="btn" disabled={!!busy} onClick={() => resolve("yes")}>
                      Arrived {match.spec.thresholdMin / 60}h+ late / cancelled
                    </button>
                    <button className="btn ghost" disabled={!!busy} onClick={() => resolve("no")}>
                      Arrived on time
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <>
                <div className="sides">
                  <button className={side === "yes" ? "side on" : "side"} onClick={() => setSide("yes")}>
                    <strong>Protect me</strong>
                    <span>Pays if the flight is late or cancelled</span>
                  </button>
                  <button className={side === "no" ? "side on" : "side"} onClick={() => setSide("no")}>
                    <strong>I think it's on time</strong>
                    <span>Pays if it arrives on time</span>
                  </button>
                </div>
                <label className="payout">
                  I want to receive
                  <div className="chips">
                    {[25, 50, 100, 250].map((v) => (
                      <button key={v} className={payout === v ? "chip on" : "chip"} onClick={() => setPayout(v)}>
                        ${v}
                      </button>
                    ))}
                    <input
                      type="number"
                      min={1}
                      value={payout}
                      onChange={(e) => setPayout(Math.max(1, Number(e.target.value) || 1))}
                    />
                  </div>
                </label>
                {spend !== null && after && (
                  <div className="quote">
                    <div>
                      You pay <strong>{fmtUsd(spend)}</strong> now.
                    </div>
                    <div>
                      {side === "yes" ? "If the flight is late or cancelled" : "If the flight is on time"} you get{" "}
                      <strong>{fmtUsd(after.output)}</strong>. Otherwise you lose the {fmtUsd(spend)}.
                    </div>
                    <div className="muted small">
                      Includes the 2% pm-AMM fee. After your trade the odds move to{" "}
                      {fmtPct(side === "yes" ? after.priceAfter : 1 - after.priceAfter)}
                      {side === "no" ? " on time" : " late"}.
                    </div>
                  </div>
                )}
                {!walletPk ? (
                  <p className="muted">Connect a devnet wallet (Phantom, Solflare, Backpack) to buy.</p>
                ) : (
                  <button
                    className="btn wide"
                    disabled={!!busy || !spend || (dusdc !== null && spend !== null && dusdc < spend)}
                    onClick={buy}
                  >
                    {busy === "buy"
                      ? "Confirm in wallet…"
                      : dusdc !== null && spend !== null && dusdc < spend
                        ? "Not enough dUSDC: use “Get 250 dUSDC” above"
                        : side === "yes"
                          ? `Buy hedge for ${spend ? fmtUsd(spend) : "…"}`
                          : `Buy on-time for ${spend ? fmtUsd(spend) : "…"}`}
                  </button>
                )}
              </>
            )}
            <p className="muted small">
              Market account{" "}
              <a href={explorerAcct(match.pda.toBase58())} target="_blank" rel="noreferrer">
                {match.pda.toBase58().slice(0, 8)}…
              </a>{" "}
              on the pm-AMM program. Name on-chain: <code>{match.name}</code>
            </p>
          </>
        ) : (
          isValidFlight(f) && (
            <div className="newmkt">
              <h3>No market for {f} on this date yet. Open it.</h3>
              <p className="muted small">
                You become the market creator: you seed the pool, earn half of the 2% trading fee, and resolve the result
                after landing from public flight data.
              </p>
              <div className="form">
                <label>
                  From
                  <input value={origin} maxLength={3} onChange={(e) => setOrigin(e.target.value.toUpperCase())} placeholder="EWR" />
                </label>
                <label>
                  To
                  <input value={dest} maxLength={3} onChange={(e) => setDest(e.target.value.toUpperCase())} placeholder="SFO" />
                </label>
                <label>
                  Scheduled arrival (your local time)
                  <input type="datetime-local" value={arrival} onChange={(e) => setArrival(e.target.value)} />
                </label>
                <label>
                  Your starting odds of delay: {startOdds}%
                  <input type="range" min={3} max={60} value={startOdds} onChange={(e) => setStartOdds(Number(e.target.value))} />
                </label>
                <label>
                  Starting liquidity (dUSDC)
                  <input type="number" min={20} value={seed} onChange={(e) => setSeed(Math.max(20, Number(e.target.value) || 20))} />
                </label>
              </div>
              {!walletPk ? (
                <p className="muted">Connect a devnet wallet to open a market.</p>
              ) : (
                <button className="btn wide" disabled={!!busy || !!createErr} onClick={create}>
                  {busy === "create" ? "Confirm in wallet…" : createErr ?? `Open market for ${f}`}
                </button>
              )}
            </div>
          )
        )}
      </div>
    </section>
  );
}

function HowItWorks() {
  return (
    <section className="card how">
      <h2>How it works</h2>
      <ol>
        <li>
          <strong>Every flight is its own market.</strong> The question is simple: will flight UA1234 on 8 Dec arrive two or
          more hours late, or be cancelled? YES and NO tokens trade between $0 and $1, so the YES price is the crowd's
          live estimate of that chance.
        </li>
        <li>
          <strong>Travelers buy YES as a hedge.</strong> Pick how much you want back if things go wrong. You pay the market
          price now. If the flight is late, each YES token redeems for 1 dUSDC.
        </li>
        <li>
          <strong>People with information set the price.</strong> Weather, crew news, inbound-aircraft delays and live ADS-B
          tracks all move the odds. A traveler sees the real risk of their flight before the airline admits it.
        </li>
        <li>
          <strong>The result comes from public flight data.</strong> After the scheduled arrival plus the delay window,
          trading closes and the market creator resolves it from open records (ADS-B, BTS). Winners claim instantly.
        </li>
      </ol>
      <h3>Why a pm-AMM, and not an order book or a normal AMM</h3>
      <p>
        A flight-delay question has a hard deadline: the answer is known the minute the plane is two hours past its
        scheduled arrival. Near that minute, anyone watching a live flight tracker knows more than the pool. On a
        constant-product AMM, liquidity providers get picked off right at the end. The dynamic pm-AMM (Paradigm, 2024)
        shrinks liquidity as L·√(time left), so the expected loss to informed traders is spread evenly over the market's life
        and the pool stays open until the last minute. An order book needs market makers for thousands of separate
        flights, which nobody provides. LMSR needs a fixed subsidy per market and ignores time. Parimutuel pools give
        no price until the end, so a traveler can't know what their hedge costs.
      </p>
      <h3>Why Solana</h3>
      <p>
        A hedge is worth buying only if the fee is tiny compared with $20. Solana transactions cost a fraction of a cent
        and confirm in about a second, and the pm-AMM program is already live there.
      </p>
    </section>
  );
}
