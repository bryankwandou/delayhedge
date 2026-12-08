import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { MACHINE, REVIEWED, DICTS, LANG_COUNT, isMachine, nativeName, useI18n } from "./i18n";

type Item = { code: string; native: string; english: string; reviewed: boolean };

/** Searchable language picker: four hand-checked languages first, then every machine translation. */
export function LangPicker() {
  const { t, lang, setLang, loading } = useI18n();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  const items = useMemo<Item[]>(() => {
    if (!open) return [];
    const reviewed = REVIEWED.map((c) => ({ code: c, native: DICTS[c].meta.langName, english: DICTS[c].meta.langName, reviewed: true }));
    const machine = MACHINE.map((m) => ({ code: m.code, native: nativeName(m.code, m.name), english: m.name, reviewed: false }));
    return [...reviewed, ...machine];
  }, [open]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return items;
    return items.filter((i) => i.native.toLowerCase().includes(s) || i.english.toLowerCase().includes(s) || i.code.toLowerCase() === s);
  }, [items, q]);

  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    const off = (e: PointerEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", off);
    return () => document.removeEventListener("pointerdown", off);
  }, [open]);

  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const pick = (code: string) => {
    setLang(code);
    setOpen(false);
    setQ("");
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") setOpen(false);
    else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, shown.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter" && shown[active]) {
      e.preventDefault();
      pick(shown[active].code);
    }
  };

  const firstMachine = shown.findIndex((i) => !i.reviewed);
  return (
    <div className="lp" ref={wrap} onKeyDown={onKey}>
      <button
        type="button"
        className="lp-btn"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${t.langs.title}: ${t.meta.langName}`}
        title={t.langs.title}
        onClick={() => setOpen((o) => !o)}
      >
        <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
          <circle cx="10" cy="10" r="7.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
          <path d="M2.5 10h15M10 2.5c2.4 2.2 2.4 12.8 0 15M10 2.5c-2.4 2.2-2.4 12.8 0 15" fill="none" stroke="currentColor" strokeWidth="1.2" />
        </svg>
        <span>{loading ? "…" : t.meta.short}</span>
      </button>
      {open && (
        <div className="lp-pop" role="dialog" aria-label={t.langs.title}>
          <div className="lp-head">
            <input
              ref={input}
              type="search"
              value={q}
              placeholder={t.langs.search.replace("200+", String(LANG_COUNT))}
              aria-label={t.langs.search}
              onChange={(e) => {
                setQ(e.target.value);
                setActive(0);
              }}
            />
          </div>
          <ul className="lp-list" role="listbox" ref={list} aria-label={t.langs.title}>
            {shown.map((it, i) => (
              <li key={it.code} role="presentation">
                {i === 0 && it.reviewed && <p className="lp-sec">{t.langs.reviewed}</p>}
                {i === firstMachine && <p className="lp-sec">{t.langs.machine}</p>}
                <button
                  type="button"
                  role="option"
                  aria-selected={it.code === lang}
                  data-i={i}
                  className={`lp-item${i === active ? " act" : ""}${it.code === lang ? " cur" : ""}`}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => pick(it.code)}
                >
                  <span className="lp-native" lang={it.code}>
                    {it.native}
                  </span>
                  {it.native !== it.english && <span className="lp-en">{it.english}</span>}
                  {loading === it.code && <span className="lp-load">{t.langs.loading}</span>}
                </button>
              </li>
            ))}
          </ul>
          <p className="lp-note">{isMachine(lang) ? t.langs.note : `${LANG_COUNT} · ${t.langs.reviewed}: EN, ID, ES, 中文`}</p>
        </div>
      )}
    </div>
  );
}
