/**
 * The rules of Find Opportunities that decide WHICH postings are shown, in what order and how many.
 * No database or network imports, so every rule can be tested on its own (see opportunities.test.ts).
 */
import { buildExcerpt, keywordFit, matchesKeywords, scoreOpportunity, type MatchMode } from "./opportunities.scoring";

export type OpportunityType = "client_project" | "job_posting" | "freelance";
export type PostedWithin = "any" | "24h" | "7d" | "30d";

/** The most results one search returns (the best matches, highest first). */
export const MAX_RESULTS = 20;

/** The most keywords one search can use. */
export const MAX_KEYWORDS = 8;

/** A posting as read from a source, before it is scored. */
export type CandidateLike = {
  title: string;
  company: string;
  type?: OpportunityType;
  /** the portal's own employment type ("contract", "full_time", "Teilzeit"...) when it gives one */
  employmentType?: string;
  /** the portal's own tags / category, searched together with the description */
  tags?: string[];
  /** null when the source gives no date */
  postedAt: Date | null;
  /** true when the source was already limited to the chosen time window (a dated filter in the query itself) */
  windowChecked?: boolean;
  description: string;
  fallbackSignals: string;
  budget: string | null;
  url: string;
};

const HOUR = 3_600_000;

export function getTimeLimitMs(postedWithin: PostedWithin): number {
  switch (postedWithin) {
    case "24h":
      return 24 * HOUR;
    case "7d":
      return 7 * 24 * HOUR;
    case "30d":
      return 30 * 24 * HOUR;
    default:
      return Infinity;
  }
}

/** Tavily's own "time_range" value for a window, so web results are limited at the source too. */
export function tavilyRange(postedWithin: PostedWithin): "day" | "week" | "month" | undefined {
  return postedWithin === "24h" ? "day" : postedWithin === "7d" ? "week" : postedWithin === "30d" ? "month" : undefined;
}

// ───────────────────────── type of opportunity ─────────────────────────

const FREELANCE_RE = /\b(freelance|freelancer|freelancers|gig|part[\s\-_]?time|teilzeit|self[\s\-_]?employed|per[\s\-_]?diem)\b/i;
const PROJECT_RE = /\b(contract|contractor|contracting|consultant|consulting|consultancy|project[\s\-_]?based|rfp|rfq|rfi|tender|proposal|solicitation|temporary|fixed[\s\-_]?term|interim)\b/i;
// phrases in the description that are unmistakable (a bare "project" or "contract" in a description says nothing)
const DESC_PROJECT_RE = /\b(request for proposals?|invitation to bid|request for quotes?|statement of work)\b/i;
const DESC_FREELANCE_RE = /\b(this is a|this role is a|this position is a|we are (?:looking|hiring|seeking) (?:for )?an?|hiring an?)\s+(?:remote\s+)?(freelance|part[\s\-_]?time)\b/i;
const DESC_CONTRACT_RE = /\b(this is a|this role is a|this position is a|we are (?:looking|hiring|seeking) (?:for )?an?|hiring an?)\s+(?:remote\s+)?(contract|contractor|consultant)\b/i;

/**
 * freelance      freelance / part-time / gig work
 * client_project contract, consulting, a project or a tender / RFP
 * job_posting    everything else (an ordinary employee role)
 *
 * Decided from the portal's own employment type and the TITLE. The description is only used for unmistakable
 * phrases, because an ordinary job description mentions "project" or "contract" all the time.
 */
export function inferOpportunityType(title: string, description: string, employmentType = ""): OpportunityType {
  const head = `${title} ${employmentType}`;
  if (FREELANCE_RE.test(head)) return "freelance";
  if (PROJECT_RE.test(head)) return "client_project";
  const intro = description.slice(0, 1200);
  if (DESC_FREELANCE_RE.test(intro)) return "freelance";
  if (DESC_CONTRACT_RE.test(intro) || DESC_PROJECT_RE.test(intro)) return "client_project";
  return "job_posting";
}

// ───────────────────────── choosing the results ─────────────────────────

export const dedupeKeys = (c: { url: string; title: string; company: string }) => {
  const keys = [`${c.title.trim().toLowerCase()}|${c.company.trim().toLowerCase()}`];
  const url = c.url?.trim().toLowerCase().replace(/[#?].*$/, "").replace(/\/+$/, "");
  if (url) keys.unshift(`url:${url}`);
  return keys;
};

export type SelectOptions = {
  keywords: string[];
  matchMode: MatchMode;
  types: OpportunityType[];
  minRelevance: number;
  postedWithin: PostedWithin;
  now: number;
  /** postings the team already dismissed (compared by url and by title + company) */
  excluded?: Set<string>;
  limit?: number;
};

export type Selected<C> = C & { type: OpportunityType; postedAt: Date; relevance: number; signals: string };

export type Selection<C> = {
  /** the best matches, highest first, at most `limit` */
  items: Selected<C>[];
  /** how many postings passed every filter before the limit was applied */
  totalMatches: number;
};

/**
 * Applies every filter to the postings and returns the best matches:
 *   1. the posting is inside the "posted within" window (and not dated in the future),
 *   2. its type is one of the chosen types,
 *   3. it really contains the keywords (any / all),
 *   4. its match score reaches the minimum,
 *   5. it is not a duplicate and not something the team dismissed.
 * The survivors are sorted by score (then newest, then title) and only the top `limit` (20) are returned.
 */
export function selectOpportunities<C extends CandidateLike>(candidates: C[], opts: SelectOptions): Selection<C> {
  const limit = Math.min(Math.max(opts.limit ?? MAX_RESULTS, 1), MAX_RESULTS);
  const windowMs = getTimeLimitMs(opts.postedWithin);
  const types = new Set(opts.types);
  const excluded = opts.excluded ?? new Set<string>();
  const seen = new Set<string>();
  const kept: Selected<C>[] = [];

  for (const c of candidates) {
    // 1. date
    let posted: Date | null = c.postedAt && Number.isFinite(c.postedAt.getTime()) ? c.postedAt : null;
    if (posted && posted.getTime() > opts.now) {
      // a little ahead of us is only a clock / time-zone difference; far ahead is bad data
      if (posted.getTime() - opts.now > 24 * HOUR) continue;
      posted = new Date(opts.now);
    }
    if (posted) {
      if (opts.now - posted.getTime() > windowMs) continue;
    } else if (windowMs !== Infinity && !c.windowChecked) {
      continue; // no date and nothing limited it to the window: cannot honour "posted within"
    }

    // 2. type
    const type = c.type ?? inferOpportunityType(c.title, c.description, c.employmentType);
    if (!types.has(type)) continue;

    // 3. keywords (the portal's tags count as part of the description)
    const body = c.tags?.length ? `${c.description} ${c.tags.join(" ")}` : c.description;
    if (!matchesKeywords(opts.keywords, c.title, body, opts.matchMode)) continue;

    // 4. score
    const { score } = scoreOpportunity({ title: c.title, body, keywords: opts.keywords, postedAt: posted, hasBudget: !!c.budget, now: opts.now });
    if (score < opts.minRelevance) continue;

    // 5. duplicates and dismissed
    const keys = dedupeKeys(c);
    if (keys.some((k) => seen.has(k) || excluded.has(k))) continue;
    keys.forEach((k) => seen.add(k));

    kept.push({
      ...c,
      type,
      postedAt: posted ?? new Date(opts.now),
      relevance: score,
      signals: buildExcerpt(c.description, opts.keywords) || c.fallbackSignals,
    });
  }

  kept.sort((a, b) => b.relevance - a.relevance || b.postedAt.getTime() - a.postedAt.getTime() || a.title.localeCompare(b.title));
  return { items: kept.slice(0, limit), totalMatches: kept.length };
}

// ───────────────────────── web search query ─────────────────────────

/** `("dentistry" OR "dental products") ("request for proposal" OR "we are hiring" ...)` */
export function buildWebQuery(keywords: string[]): string {
  const terms = keywords
    .map((k) => k.trim())
    .filter(Boolean)
    .slice(0, 4)
    .map((k) => `"${k.replace(/"/g, "")}"`)
    .join(" OR ");
  return `(${terms}) ("request for proposal" OR "we are hiring" OR "looking for" OR "seeking")`;
}

// ───────────────────────── starting keywords ─────────────────────────

/** Single words that describe almost any business and match almost any posting. */
const GENERIC_KEYWORDS = new Set(["product", "products", "service", "services", "solution", "solutions", "business", "company", "companies", "management", "consulting", "customer", "customers", "client", "clients", "team", "work", "general"]);

/**
 * The keywords the page starts with are taken from the business details. Very generic single words
 * ("Products", "Services") would match half the internet, so they are left out when better ones exist.
 */
export function startingKeywords(keywords: string[]): string[] {
  const clean = keywords.map((k) => k.trim()).filter(Boolean);
  const specific = clean.filter((k) => !GENERIC_KEYWORDS.has(k.toLowerCase()));
  return (specific.length > 0 ? specific : clean).slice(0, MAX_KEYWORDS);
}

export { keywordFit };
