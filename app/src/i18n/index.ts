import { createContext, useContext } from "react";
import en, { type Dict } from "./en";
import id from "./id";
import es from "./es";
import zh from "./zh";

export type Lang = "en" | "id" | "es" | "zh";
export type { Dict };
export const LANGS: Lang[] = ["en", "id", "es", "zh"];
export const DICTS: Record<Lang, Dict> = { en, id, es, zh };
const KEY = "dh.lang";

function isLang(v: string | null | undefined): v is Lang {
  return !!v && (LANGS as string[]).includes(v);
}

/** ?lang= wins, then localStorage, then English. */
export function initialLang(): Lang {
  try {
    const q = new URLSearchParams(window.location.search).get("lang");
    if (isLang(q)) {
      localStorage.setItem(KEY, q);
      return q;
    }
    const s = localStorage.getItem(KEY);
    if (isLang(s)) return s;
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
  document.documentElement.lang = DICTS[l].meta.htmlLang;
}

/** Intl locale tag used for dates and numbers. */
export const LOCALE: Record<Lang, string> = { en: "en-US", id: "id-ID", es: "es-ES", zh: "zh-CN" };

export const I18nCtx = createContext<{ lang: Lang; t: Dict; setLang: (l: Lang) => void }>({
  lang: "en",
  t: en,
  setLang: () => {},
});
export const useI18n = () => useContext(I18nCtx);
