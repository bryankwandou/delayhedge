import { useEffect, useRef, useState, type ReactNode, type PointerEvent } from "react";

// ---------------------------------------------------------------------------
// Motion preference
export function useReducedMotion(): boolean {
  const [r, setR] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const on = () => setR(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return r;
}

// ---------------------------------------------------------------------------
// Logo: a split-flap tile whose hinge line becomes a flight path.
export function Logo({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="logo-svg">
      <rect x="2" y="2" width="60" height="60" rx="11" fill="#14213a" />
      <rect x="2" y="2" width="60" height="29" rx="11" fill="#1b2c4b" />
      <rect x="2" y="20" width="60" height="11" fill="#1b2c4b" />
      <rect x="2" y="31" width="60" height="2" fill="#0a111f" />
      <circle cx="5" cy="32" r="2.2" fill="#0a111f" />
      <circle cx="59" cy="32" r="2.2" fill="#0a111f" />
      <path className="logo-arc" pathLength={1} d="M12 46 C 22 20, 40 14, 52 18" fill="none" stroke="#ffb547" strokeWidth="4" strokeLinecap="round" />
      <path d="M12 46 C 22 20, 40 14, 52 18" fill="none" stroke="#0a111f" strokeWidth="1.2" strokeDasharray="2 5" strokeLinecap="round" />
      <path d="M47 12 L56 17.5 L48 23 Z" fill="#ffb547" />
      <circle cx="12" cy="46" r="4" fill="#ffb547" />
    </svg>
  );
}

// ---------------------------------------------------------------------------
// Split-flap characters
const CHARSET = " ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-→.%$:·";

function FlapChar({ ch, delay, reduced }: { ch: string; delay: number; reduced: boolean }) {
  const [shown, setShown] = useState(reduced ? ch : " ");
  const [prev, setPrev] = useState(" ");
  const [flips, setFlips] = useState(0);
  const shownRef = useRef(shown);

  useEffect(() => {
    if (reduced) {
      shownRef.current = ch;
      setShown(ch);
      return;
    }
    let timer: ReturnType<typeof setTimeout>;
    const target = ch.toUpperCase();
    const ti = CHARSET.indexOf(target);
    let steps = 0;
    const step = () => {
      const cur = shownRef.current;
      if (cur === target) return;
      const ci = CHARSET.indexOf(cur);
      let next: string;
      if (ti < 0 || ci < 0 || steps >= 7) next = target;
      else next = CHARSET[(ci + 1 + Math.floor(Math.random() * 3)) % CHARSET.length];
      if (ti >= 0 && ci >= 0 && steps >= 4) next = target;
      steps++;
      setPrev(cur);
      shownRef.current = next;
      setShown(next);
      setFlips((n) => n + 1);
      timer = setTimeout(step, 55);
    };
    timer = setTimeout(step, delay);
    return () => clearTimeout(timer);
  }, [ch, delay, reduced]);

  return (
    <span className="fc" aria-hidden="true">
      <span className="fc-face">{shown === " " ? " " : shown}</span>
      {flips > 0 && !reduced && (
        <span key={flips} className="fc-leaf">
          {prev === " " ? " " : prev}
        </span>
      )}
    </span>
  );
}

/** Text drawn as split-flap tiles. Screen readers get the plain text. */
export function FlapText({ text, pad = 0, stagger = 28, className = "" }: { text: string; pad?: number; stagger?: number; className?: string }) {
  const reduced = useReducedMotion();
  const s = pad > text.length ? text + " ".repeat(pad - text.length) : text;
  return (
    <span className={`flapt ${className}`}>
      <span className="sr-only">{text}</span>
      {Array.from(s).map((c, i) => (
        <FlapChar key={i} ch={c} delay={i * stagger} reduced={reduced} />
      ))}
    </span>
  );
}

// ---------------------------------------------------------------------------
// 3D tilt card
export function Tilt({ children, className = "", max = 6 }: { children: ReactNode; className?: string; max?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (reduced || e.pointerType !== "mouse" || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    ref.current.style.setProperty("--rx", `${(-y * max).toFixed(2)}deg`);
    ref.current.style.setProperty("--ry", `${(x * max).toFixed(2)}deg`);
    ref.current.style.setProperty("--gx", `${((x + 0.5) * 100).toFixed(0)}%`);
    ref.current.style.setProperty("--gy", `${((y + 0.5) * 100).toFixed(0)}%`);
  };
  const leave = () => {
    ref.current?.style.setProperty("--rx", "0deg");
    ref.current?.style.setProperty("--ry", "0deg");
  };
  return (
    <div ref={ref} className={`tilt ${className}`} onPointerMove={move} onPointerLeave={leave}>
      {children}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Scroll reveal: adds .in to every [data-reveal] once it enters the viewport.
export function useReveal(deps: unknown[]) {
  useEffect(() => {
    if (!("IntersectionObserver" in window)) {
      document.querySelectorAll<HTMLElement>("[data-reveal]").forEach((e) => e.classList.add("in"));
      return;
    }
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((en) => {
          if (en.isIntersecting) {
            en.target.classList.add("in");
            io.unobserve(en.target);
          }
        }),
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
    );
    const watch = (root: ParentNode) => root.querySelectorAll<HTMLElement>("[data-reveal]:not(.in)").forEach((e) => io.observe(e));
    watch(document);
    // sections that mount later (after chain data arrives) get revealed too
    const mo = new MutationObserver((muts) => {
      for (const m of muts)
        m.addedNodes.forEach((n) => {
          if (!(n instanceof HTMLElement)) return;
          if (n.matches("[data-reveal]:not(.in)")) io.observe(n);
          watch(n);
        });
    });
    mo.observe(document.body, { childList: true, subtree: true });
    return () => {
      io.disconnect();
      mo.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

// ---------------------------------------------------------------------------
// Hero backdrop: wireframe globe with flight arcs and moving aircraft.
const ARCS = [
  "M120 300 Q 300 90 520 210",
  "M160 380 Q 360 230 610 330",
  "M90 220 Q 260 40 470 120",
  "M260 430 Q 420 300 640 250",
];

export function GlobeArcs() {
  return (
    <svg className="globe" viewBox="0 0 720 520" aria-hidden="true">
      <defs>
        <radialGradient id="gshade" cx="40%" cy="35%" r="70%">
          <stop offset="0%" stopColor="#1a2a48" />
          <stop offset="100%" stopColor="#0b1324" />
        </radialGradient>
        <clipPath id="gclip">
          <circle cx="360" cy="270" r="230" />
        </clipPath>
      </defs>
      <circle cx="360" cy="270" r="230" fill="url(#gshade)" stroke="#24375a" />
      <g clipPath="url(#gclip)" stroke="#203252" fill="none">
        {[-160, -80, 0, 80, 160].map((y) => (
          <ellipse key={y} cx="360" cy={270 + y} rx={Math.sqrt(230 * 230 - y * y)} ry={14} />
        ))}
        <g className="globe-spin">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <ellipse key={i} className="mer" cx="360" cy="270" rx={230} ry={230} style={{ animationDelay: `${-i * 2}s` }} />
          ))}
        </g>
      </g>
      {ARCS.map((d, i) => (
        <g key={i}>
          <path d={d} className="arc-base" />
          <path d={d} className="arc-run" style={{ animationDelay: `${i * -1.7}s` }} />
          <circle r="4" className="arc-plane">
            <animateMotion dur={`${7 + i * 1.5}s`} repeatCount="indefinite" path={d} begin={`${-i * 2}s`} />
          </circle>
        </g>
      ))}
      {[
        [120, 300],
        [520, 210],
        [160, 380],
        [610, 330],
        [90, 220],
        [470, 120],
        [260, 430],
        [640, 250],
      ].map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r="3" className="arc-node" />
      ))}
    </svg>
  );
}
