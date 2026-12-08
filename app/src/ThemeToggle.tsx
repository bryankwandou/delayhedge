import { useState, type MouseEvent } from "react";
import { useI18n } from "./i18n";

type DocWithVT = Document & { startViewTransition?: (cb: () => void) => unknown };

/** Light/dark switch. The new theme spreads out from the button as a circle where View Transitions exist. */
export function ThemeToggle() {
  const { t } = useI18n();
  const [dark, setDark] = useState(() => document.documentElement.getAttribute("data-theme") !== "light");

  const apply = (next: boolean) => {
    const root = document.documentElement;
    root.setAttribute("data-theme", next ? "dark" : "light");
    try {
      localStorage.setItem("dh.theme", next ? "dark" : "light");
    } catch {
      /* storage blocked: this visit only */
    }
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", next ? "#080e1a" : "#f5f3ee");
    setDark(next);
  };

  const toggle = (e: MouseEvent<HTMLButtonElement>) => {
    const next = !dark;
    const root = document.documentElement;
    const r = e.currentTarget.getBoundingClientRect();
    root.style.setProperty("--tx", `${Math.round(r.left + r.width / 2)}px`);
    root.style.setProperty("--ty", `${Math.round(r.top + r.height / 2)}px`);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const doc = document as DocWithVT;
    if (!reduce && typeof doc.startViewTransition === "function") {
      doc.startViewTransition(() => apply(next));
    } else {
      root.classList.add("theme-fade");
      apply(next);
      window.setTimeout(() => root.classList.remove("theme-fade"), 260);
    }
  };

  return (
    <button type="button" className="theme-toggle" aria-pressed={dark} aria-label={t.nav.theme} title={t.nav.theme} onClick={toggle}>
      <span className="theme-knob" aria-hidden="true">
        <svg className="sun" viewBox="0 0 20 20" fill="currentColor">
          <circle cx="10" cy="10" r="3.6" />
          <g stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            <path d="M10 1.8v2.1M10 16.1v2.1M1.8 10h2.1M16.1 10h2.1M4.2 4.2l1.5 1.5M14.3 14.3l1.5 1.5M4.2 15.8l1.5-1.5M14.3 5.7l1.5-1.5" />
          </g>
        </svg>
        <svg className="moon" viewBox="0 0 20 20" fill="#ffb547">
          <path d="M16.6 12.9A7 7 0 0 1 7.1 3.4a7 7 0 1 0 9.5 9.5z" />
        </svg>
      </span>
    </button>
  );
}
