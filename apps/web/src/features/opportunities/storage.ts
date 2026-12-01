import { userStore } from "@/features/auth/user-store";
import { DEFAULT_FILTERS, MAX_KEYWORDS, SOURCES, TYPE_ORDER } from "./constants";
import type { PostedWithin, SearchFilters } from "./types";

/**
 * Only the filters the person last used are remembered in this browser (so the panel is how they left it).
 * The RESULTS are not kept here: they live on the server and are shared by the whole workspace.
 */
const PREFIX = "opportunities:last-filters:v3:";
/** older versions kept the whole result list here, which only the person who searched could see; it is removed */
const LEGACY_PREFIX = "opportunities:last-search:";
const OLD_FILTERS_PREFIX = "opportunities:last-filters:";
const BUSINESS_SIG_PREFIX = "opportunities:business-keywords:";

const currentKey = () => {
  const id = userStore.get()?.id;
  return id ? `${PREFIX}${id}` : null;
};

export const currentSearchOwner = () => userStore.get()?.id ?? null;

const POSTED: PostedWithin[] = ["any", "24h", "7d", "30d"];

/** Turns whatever was stored into valid filters: unknown sources / types are dropped, numbers are clamped, missing parts use the defaults. */
export function sanitizeFilters(input: unknown): SearchFilters | null {
  if (!input || typeof input !== "object") return null;
  const p = input as Partial<Record<keyof SearchFilters, unknown>>;
  if (!Array.isArray(p.keywords) || !Array.isArray(p.sourceIds) || !Array.isArray(p.types)) return null;
  const keywords: string[] = [];
  for (const k of p.keywords) {
    const t = typeof k === "string" ? k.replace(/\s+/g, " ").trim() : "";
    if (t && !keywords.some((x) => x.toLowerCase() === t.toLowerCase())) keywords.push(t);
  }
  const sourceIds = SOURCES.map((s) => s.id).filter((id) => (p.sourceIds as unknown[]).includes(id));
  const types = TYPE_ORDER.filter((t) => (p.types as unknown[]).includes(t));
  const min = typeof p.minRelevance === "number" && Number.isFinite(p.minRelevance) ? Math.min(100, Math.max(0, Math.round(p.minRelevance))) : DEFAULT_FILTERS.minRelevance;
  return {
    keywords: keywords.slice(0, MAX_KEYWORDS),
    sourceIds,
    types,
    matchMode: p.matchMode === "all" ? "all" : "any",
    minRelevance: min,
    postedWithin: POSTED.includes(p.postedWithin as PostedWithin) ? (p.postedWithin as PostedWithin) : DEFAULT_FILTERS.postedWithin,
  };
}

export function loadSavedFilters(): SearchFilters | null {
  if (typeof window === "undefined") return null;
  const key = currentKey();
  if (!key) return null;
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(LEGACY_PREFIX) || (k.startsWith(OLD_FILTERS_PREFIX) && !k.startsWith(PREFIX))) localStorage.removeItem(k);
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return sanitizeFilters(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveFilters(filters: SearchFilters) {
  if (typeof window === "undefined") return;
  const key = currentKey();
  if (!key) return;
  try {
    localStorage.setItem(key, JSON.stringify(filters));
  } catch {
    // storage full or blocked: the filters just won't be remembered
  }
}

/** Called on sign-out so the next person on this browser does not inherit someone else's filters. */
export function clearSavedSearches() {
  if (typeof window === "undefined") return;
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(OLD_FILTERS_PREFIX) || key.startsWith(LEGACY_PREFIX) || key.startsWith(BUSINESS_SIG_PREFIX)) localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

/**
 * True when the business keywords differ from the ones this browser last used to fill the filters, i.e. the person
 * changed their business in Settings (or is searching for the first time). The caller then refills the keywords.
 */
export function businessKeywordsChanged(keywords: string[]): boolean {
  if (typeof window === "undefined") return false;
  const id = userStore.get()?.id;
  if (!id) return false;
  const sig = keywords.join("|").toLowerCase();
  try {
    const key = `${BUSINESS_SIG_PREFIX}${id}`;
    if (localStorage.getItem(key) === sig) return false;
    localStorage.setItem(key, sig);
    return true;
  } catch {
    return false;
  }
}
