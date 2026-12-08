import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useWallet, type Wallet } from "@solana/wallet-adapter-react";
import { WalletReadyState } from "@solana/wallet-adapter-base";
import { useI18n } from "./i18n";

const ready = (w: Wallet) => w.readyState === WalletReadyState.Installed || w.readyState === WalletReadyState.Loadable;

/** Header control: "Connect wallet" when disconnected, the wallet's own logo and address when connected. */
export function WalletButton() {
  const { t } = useI18n();
  const { publicKey, wallet, disconnect } = useWallet();
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [copied, setCopied] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const off = (e: PointerEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setMenu(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setMenu(false);
    document.addEventListener("pointerdown", off);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", off);
      document.removeEventListener("keydown", esc);
    };
  }, [menu]);

  if (!publicKey) {
    return (
      <>
        <button type="button" className="btn small wallet-btn" onClick={() => setOpen(true)}>
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
            <rect x="2" y="5" width="16" height="11" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.7" />
            <path d="M2 8h12.5a2 2 0 0 1 2 2v0" fill="none" stroke="currentColor" strokeWidth="1.7" />
            <circle cx="14" cy="11.5" r="1.3" fill="currentColor" />
          </svg>
          {t.connect.connect}
        </button>
        {open && <WalletModal onClose={() => setOpen(false)} />}
      </>
    );
  }

  const addr = publicKey.toBase58();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(addr);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      /* clipboard blocked */
    }
  };
  return (
    <div className="wallet-chip-wrap" ref={wrap}>
      <button type="button" className="wallet-chip" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
        {wallet && <img src={wallet.adapter.icon} alt="" width={20} height={20} />}
        <span className="mono">
          {addr.slice(0, 4)}…{addr.slice(-4)}
        </span>
      </button>
      {menu && (
        <div className="wallet-menu" role="menu">
          <button type="button" role="menuitem" onClick={copy}>
            {copied ? t.connect.copied : t.connect.copy}
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenu(false);
              disconnect().catch(() => {});
            }}
          >
            {t.connect.disconnect}
          </button>
        </div>
      )}
    </div>
  );
}

/** Animated wallet picker with each wallet's real logo: list, then connecting, then connected. */
function WalletModal({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const { wallets, select, connecting, connected, wallet } = useWallet();
  const [picked, setPicked] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const wasConnecting = useRef(false);
  const dialog = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(document.activeElement);

  const close = () => {
    setClosing(true);
    window.setTimeout(onClose, 200);
  };

  // keyboard: Escape closes, focus starts inside the dialog and returns to the button afterwards
  useEffect(() => {
    const prev = opener.current;
    dialog.current?.querySelector<HTMLElement>("button")?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("keydown", esc);
      (prev as HTMLElement | null)?.focus?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // connected: show the check for a moment, then close
  useEffect(() => {
    if (picked && connected) {
      const id = window.setTimeout(close, 1100);
      return () => window.clearTimeout(id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked, connected]);

  // rejected in the wallet: back to the list
  useEffect(() => {
    if (connecting) wasConnecting.current = true;
    else if (wasConnecting.current && picked && !connected) {
      wasConnecting.current = false;
      setPicked(null);
    }
  }, [connecting, connected, picked]);

  const detected = wallets.filter(ready);
  const others = wallets.filter((w) => !ready(w) && w.readyState !== WalletReadyState.Unsupported);
  const chosen = picked ? wallets.find((w) => w.adapter.name === picked) ?? wallet : null;

  const choose = (w: Wallet) => {
    if (!ready(w)) {
      window.open(w.adapter.url, "_blank", "noopener,noreferrer");
      return;
    }
    setPicked(w.adapter.name);
    select(w.adapter.name); // the provider's autoConnect opens the wallet's approval prompt
  };

  const row = (w: Wallet, i: number) => (
    <li key={w.adapter.name} style={{ animationDelay: `${80 + i * 45}ms` }}>
      <button type="button" className="wm-row" onClick={() => choose(w)}>
        <img src={w.adapter.icon} alt="" width={32} height={32} />
        <span className="wm-name">{w.adapter.name}</span>
        {w.readyState === WalletReadyState.Installed ? (
          <span className="wm-tag on">{t.connect.detected}</span>
        ) : w.readyState === WalletReadyState.NotDetected ? (
          <span className="wm-tag">{t.connect.install}</span>
        ) : null}
      </button>
    </li>
  );

  return createPortal(
    <div className={closing ? "wm-overlay out" : "wm-overlay"} onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="wm" role="dialog" aria-modal="true" aria-labelledby="wm-title" ref={dialog}>
        <button type="button" className="wm-x" onClick={close} aria-label={t.connect.close}>
          ×
        </button>
        {!chosen ? (
          <>
            <h2 id="wm-title">{t.connect.title}</h2>
            <p className="wm-sub">{t.connect.sub}</p>
            {detected.length === 0 && <p className="wm-none">{t.connect.none}</p>}
            <ul className="wm-list">{[...detected, ...others].map(row)}</ul>
            <p className="wm-foot">{t.connect.devnet}</p>
          </>
        ) : (
          <div className="wm-state" aria-live="polite">
            <div className={connected ? "wm-logo done" : "wm-logo"}>
              <span className="wm-ring" aria-hidden="true" />
              <span className="wm-orbit" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="22" height="22">
                  <path d="M2 16l20-6-2-3-7 2-6-5-2 1 4 5-5 1.5-2-2-1.5.5z" fill="#ffb547" />
                </svg>
              </span>
              <img src={chosen.adapter.icon} alt="" width={64} height={64} />
              {connected && (
                <svg className="wm-check" viewBox="0 0 52 52" aria-hidden="true">
                  <circle cx="26" cy="26" r="24" />
                  <path d="M15 27l7 7 15-16" />
                </svg>
              )}
            </div>
            <h2 id="wm-title">{connected ? t.connect.connected : chosen.adapter.name}</h2>
            <p className="wm-sub">{connected ? "" : t.connect.connecting(chosen.adapter.name)}</p>
            {!connected && (
              <button type="button" className="btn ghost small" onClick={() => setPicked(null)}>
                {t.connect.cancel}
              </button>
            )}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
