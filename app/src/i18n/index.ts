import { createContext, useContext } from "react";
import en, { type Dict } from "./en";
import id from "./id";
import es from "./es";
import zh from "./zh";
import machineList from "./machine-list.json";

// Four languages are written and checked by hand. Everything else is machine-translated at build
// time (scripts/translate.mjs) into public/i18n/<code>.json and loaded only when picked.
export type Lang = string;
export type { Dict };
export const REVIEWED: Lang[] = ["en", "id", "es", "zh"];
export const LANGS = REVIEWED;
export const DICTS: Record<string, Dict> = { en, id, es, zh };
export const MACHINE: { code: string; name: string }[] = machineList;
export const LANG_COUNT = REVIEWED.length + MACHINE.length;
const KEY = "dh.lang";

const RTL = new Set(["ar", "fa", "iw", "he", "ur", "ps", "sd", "ug", "yi", "dv", "ckb", "bal", "ks", "fa-AF"]);
export const isRTL = (code: string) => RTL.has(code) || RTL.has(code.split("-")[0]);
export const isMachine = (code: string) => !DICTS[code];
const known = (v: string | null | undefined): v is Lang => !!v && (!!DICTS[v] || MACHINE.some((m) => m.code === v));

/** ?lang= wins, then the saved choice, then English. */
export function initialLang(): Lang {
  try {
    const q = new URLSearchParams(window.location.search).get("lang");
    if (known(q)) {
      localStorage.setItem(KEY, q);
      return q;
    }
    const s = localStorage.getItem(KEY);
    if (known(s)) return s;
  } catch {
    /* storage blocked: fall through */
  }
  return "en";
}

export function persistLang(l: Lang) {
  try {
    localStorage.setItem(KEY, l);
  } catch {
    /* ignore */
  }
  const url = new URL(window.location.href);
  if (url.searchParams.has("lang")) {
    url.searchParams.set("lang", l);
    window.history.replaceState(null, "", url.toString());
  }
  document.documentElement.lang = DICTS[l]?.meta.htmlLang ?? l;
  document.documentElement.dir = isRTL(l) ? "rtl" : "ltr";
}

/** Intl locale for dates and numbers; unknown tags fall back to English. */
const BASE_LOCALE: Record<string, string> = { en: "en-US", id: "id-ID", es: "es-ES", zh: "zh-CN", iw: "he", jw: "jv" };
export function localeOf(l: Lang): string {
  const tag = BASE_LOCALE[l] ?? l;
  try {
    return Intl.DateTimeFormat.supportedLocalesOf([tag]).length ? tag : "en-US";
  } catch {
    return "en-US";
  }
}

/** Language name in its own language ("Français"), falling back to the English name. */
export function nativeName(code: string, fallback: string): string {
  if (DICTS[code]) return DICTS[code].meta.langName;
  try {
    const tag = BASE_LOCALE[code] ?? code;
    const n = new Intl.DisplayNames([tag], { type: "language" }).of(tag);
    if (n && n.toLowerCase() !== tag.toLowerCase()) return n.charAt(0).toLocaleUpperCase(tag) + n.slice(1);
  } catch {
    /* unsupported tag */
  }
  return fallback;
}

const cache = new Map<string, Dict>();
const fill = (tpl: string, args: unknown[]) => tpl.replace(/\{(\d)\}/g, (_, i) => String(args[Number(i)] ?? ""));

type Flat = { code: string; name: string; t: Record<string, string> };
function fromFlat(j: Flat): Dict {
  const t = j.t;
  const walk = (src: Record<string, unknown>, pre: string): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(src)) {
      const key = pre ? `${pre}.${k}` : k;
      if (key === "meta") {
        out[k] = { langName: nativeName(j.code, j.name), short: j.code.split("-")[0].toUpperCase().slice(0, 3), htmlLang: j.code };
      } else if (key === "evidence.minutes") {
        const early = t["evidence.minutes#early"] ?? "{0} min early";
        const late = t["evidence.minutes#late"] ?? "{0} min late";
        out[k] = (m: number) => (m < 0 ? fill(early, [-m]) : fill(late, [m]));
      } else if (typeof v === "string") {
        out[k] = t[key] ?? v;
      } else if (typeof v === "function") {
        const tpl = t[key];
        out[k] = tpl ? (...a: unknown[]) => fill(tpl, a) : v;
      } else if (v && typeof v === "object") {
        out[k] = walk(v as Record<string, unknown>, key);
      } else {
        out[k] = v;
      }
    }
    return out;
  };
  return walk(en as unknown as Record<string, unknown>, "") as unknown as Dict;
}

/** The dictionary for a language: bundled for the reviewed four, fetched once for the rest. */
export async function loadDict(code: Lang): Promise<Dict> {
  if (DICTS[code]) return DICTS[code];
  const hit = cache.get(code);
  if (hit) return hit;
  const r = await fetch(`./i18n/${encodeURIComponent(code)}.json`);
  if (!r.ok) throw new Error(`no translation for ${code}`);
  const d = fromFlat((await r.json()) as Flat);
  cache.set(code, d);
  return d;
}

export const I18nCtx = createContext<{ lang: Lang; t: Dict; setLang: (l: Lang) => void; loading: Lang | null }>({
  lang: "en",
  t: en,
  setLang: () => {},
  loading: null,
});
export const useI18n = () => useContext(I18nCtx);
