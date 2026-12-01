/**
 * Text cleaning and match scoring for Find Opportunities.
 * Kept free of database / network imports so it can be tested on its own.
 */

// ───────────────────────── text cleaning ─────────────────────────

const NAMED_ENTITIES: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  quot: '"',
  apos: "'",
  lt: "<",
  gt: ">",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  bull: "•",
  middot: "·",
  euro: "€",
  pound: "£",
  copy: "©",
  reg: "®",
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, body: string) => {
    if (body[0] === "#") {
      const code = body[1].toLowerCase() === "x" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return " ";
      try {
        return String.fromCodePoint(code);
      } catch {
        return " ";
      }
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? match;
  });
}

function removeTags(text: string): string {
  return text
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<\/(p|div|li|ul|ol|h[1-6]|tr|table|section|article)>|<br\s*\/?>/gi, " ")
    .replace(/<\/?[a-z][^>]*>/gi, " ")
    // a tag cut off by a length limit (`<div cla`) at the very end
    .replace(/<\/?[a-z][^>]*$/i, " ");
}

/**
 * Turns HTML (including HTML that a source sent entity-escaped, like `&lt;div class="x"&gt;`) into plain text.
 * Entities are decoded BEFORE tags are removed, and the pair is repeated, so escaped or double-escaped markup
 * never leaks through as visible `<div ...>` text.
 */
export function stripHtml(input: string): string {
  let text = String(input ?? "");
  for (let i = 0; i < 3; i++) {
    const decoded = decodeEntities(text);
    const stripped = removeTags(decoded);
    if (stripped === text) break;
    text = stripped;
  }
  return text.replace(/\s+/g, " ").trim();
}

// ───────────────────────── keyword matching ─────────────────────────

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Lower-case and drop accents, so "Café" and "cafe" are the same word. */
const fold = (s: string) =>
  String(s ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/** Words whose "singular" is a different word ("news" is not the plural of "new"), so they are never folded. */
const NO_FOLD = new Set(["news", "series", "species", "lens", "gas", "bus", "plus", "sales"]);

/**
 * Every spelling of one word that should count as the same keyword: the word itself plus its singular and plural.
 * "Products" ⇄ "product", "agencies" ⇄ "agency", "braces" ⇄ "brace". Nothing else: "product" does NOT match
 * "production" or "productive", and "ai" does NOT match "aim" or "air".
 */
export function wordForms(word: string): string[] {
  const forms = new Set<string>([word]);
  if (!/^[a-z]+$/.test(word) || word.length < 3 || NO_FOLD.has(word)) return [...forms];

  let stem = word;
  if (word.length > 4 && word.endsWith("ies")) stem = `${word.slice(0, -3)}y`;
  else if (/(sses|xes|zes|ches|shes)$/.test(word)) stem = word.slice(0, -2);
  else if (word.length > 3 && word.endsWith("s") && !/(ss|us|is|os|as|ics)$/.test(word)) stem = word.slice(0, -1);
  forms.add(stem);

  if (/[^aeiou]y$/.test(stem)) forms.add(`${stem.slice(0, -1)}ies`);
  else if (/(s|x|z|ch|sh)$/.test(stem)) forms.add(`${stem}es`);
  forms.add(`${stem}s`);
  return [...forms];
}

const CONNECTORS = new Set(["and", "or", "the", "of", "for", "in"]);

/** The words of a keyword or phrase. "Front-End Developer" → ["front", "end", "developer"]; "C++" stays "c++". */
export function tokenize(term: string): string[] {
  return fold(term)
    .split(/[^a-z0-9+#.]+/)
    .map((t) => t.replace(/^\.+|\.+$/g, ""))
    .filter((t) => t.length > 0 && /[a-z0-9]/.test(t))
    .filter((t) => !CONNECTORS.has(t));
}

const tokenPattern = (token: string) =>
  `(?:${wordForms(token)
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp)
    .join("|")})`;

/** between the words of a phrase: spaces, hyphens, slashes, "&", and an optional "and / of / for" */
const SEP = "(?:[\\s\\-–—_/&]+(?:(?:and|of|for|the|in)[\\s\\-–—_/&]+)?)";
const LEFT = "(?<![a-z0-9])";
const RIGHT = "(?![a-z0-9#+])";

const reCache = new Map<string, string>();
function phraseSource(tokens: string[]): string {
  const key = tokens.join("\u0000");
  let src = reCache.get(key);
  if (!src) {
    src = `${LEFT}${tokens.map(tokenPattern).join(SEP)}${RIGHT}`;
    reCache.set(key, src);
  }
  return src;
}

const hasPhrase = (text: string, tokens: string[]) => new RegExp(phraseSource(tokens), "i").test(text);
const countPhrase = (text: string, tokens: string[]) => text.match(new RegExp(phraseSource(tokens), "gi"))?.length ?? 0;

/**
 * How well ONE keyword fits a posting, from 0 (it is not there) to 1.
 *   whole phrase in the title            0.90 – 1.00  (more mentions in the text = stronger)
 *   every word in the title, any order   0.80 – 0.90  (multi-word keywords only)
 *   whole phrase in the description      0.50 – 0.80  (1 mention = 0.5 … 4+ mentions = 0.8)
 *   anything else                        0            (a keyword only counts when it is really written there)
 * Words must match whole (apart from singular/plural), so a keyword is never found inside another word.
 */
export function termMatch(term: string, title: string, body: string): number {
  const tokens = tokenize(term);
  if (tokens.length === 0) return 0;
  const t = fold(title);
  const b = fold(body);

  const bodyCount = countPhrase(b, tokens);
  if (hasPhrase(t, tokens)) return round2(0.9 + 0.1 * Math.min(1, bodyCount / 3));
  if (tokens.length > 1 && tokens.every((tok) => hasPhrase(t, [tok]))) return round2(0.8 + 0.1 * Math.min(1, bodyCount / 3));
  if (bodyCount > 0) return round2(0.5 + 0.1 * (Math.min(bodyCount, 4) - 1));
  return 0;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export type MatchMode = "any" | "all";

const cleanKeywords = (keywords: string[]) => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of keywords) {
    const k = String(raw ?? "").replace(/\s+/g, " ").trim();
    if (!k || tokenize(k).length === 0) continue;
    const key = k.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(k);
  }
  return out;
};

export type KeywordFit = {
  /** 0–1: how strongly the posting matches the keywords as a whole */
  fit: number;
  /** how many of the keywords appear in the posting */
  matched: number;
  total: number;
  /** the keywords that appear */
  matchedKeywords: string[];
};

/**
 * Keywords are alternatives ("any") or all required ("all"). The fit rewards the best match and the share of the
 * keywords that are present, so a posting that fits several keywords always ranks above one that fits only one.
 */
export function keywordFit(keywords: string[], title: string, body: string): KeywordFit {
  const list = cleanKeywords(keywords);
  const strengths = list.map((k) => termMatch(k, title, body));
  const matchedKeywords = list.filter((_, i) => strengths[i] > 0);
  if (matchedKeywords.length === 0) return { fit: 0, matched: 0, total: list.length, matchedKeywords };
  const best = Math.max(...strengths);
  const mean = strengths.reduce((a, b) => a + b, 0) / list.length;
  const fit = list.length === 1 ? best : 0.3 * best + 0.7 * mean;
  return { fit: round2(fit), matched: matchedKeywords.length, total: list.length, matchedKeywords };
}

/**
 * Does the posting really contain what the person searched for?
 * "any": at least one keyword is written in it. "all": every keyword is. No keywords at all matches nothing.
 */
export function matchesKeywords(keywords: string[], title: string, body: string, mode: MatchMode = "any"): boolean {
  const { matched, total } = keywordFit(keywords, title, body);
  if (total === 0) return false;
  return mode === "all" ? matched === total : matched > 0;
}

/** @deprecated use matchesKeywords; kept so older imports keep working */
export const matchesAnyKeyword = (keywords: string[], title: string, body: string) => matchesKeywords(keywords, title, body, "any");

// ───────────────────────── excerpt ─────────────────────────

/**
 * Short "intent signals" excerpt. When a keyword appears deep in the description the excerpt starts just before it,
 * so what the person sees is the part that actually matched.
 */
export function buildExcerpt(fullText: string, keywords: string[], maxLen = 260): string {
  const text = fullText.trim();
  if (text.length <= maxLen) return text;

  let start = 0;
  const lower = fold(text);
  // fold() can change the length of exotic characters; only trust positions when the two strings line up
  if (lower.length === text.length) {
    let first = -1;
    for (const kw of cleanKeywords(keywords)) {
      const tokens = tokenize(kw);
      if (tokens.length === 0) continue;
      const m = new RegExp(phraseSource(tokens), "i").exec(lower);
      if (m && (first === -1 || m.index < first)) first = m.index;
    }
    if (first > maxLen - 80) start = Math.max(0, first - 80);
  }
  if (start > 0) {
    const space = text.indexOf(" ", start);
    if (space !== -1 && space - start < 20) start = space + 1;
  }

  let end = Math.min(text.length, start + maxLen);
  if (end < text.length) {
    const lastSpace = text.lastIndexOf(" ", end);
    if (lastSpace > start + maxLen * 0.6) end = lastSpace;
  }
  return `${start > 0 ? "…" : ""}${text.slice(start, end).trim()}${end < text.length ? "…" : ""}`;
}

// ───────────────────────── scoring ─────────────────────────

export type ScoreInput = {
  title: string;
  /** full cleaned description (not the short excerpt), so scoring sees the whole posting */
  body: string;
  keywords: string[];
  /** null when the source gave no date */
  postedAt: Date | null;
  hasBudget: boolean;
  now: number;
};

export type ScoreBreakdown = { score: number; fit: number; matched: number; total: number; recency: number; matchedKeywords: string[] };

const WEIGHT = { keywords: 0.8, recency: 0.12, detail: 0.08 } as const;
const MAX_AGE_MS = 30 * 24 * 3_600_000;

/**
 * 0–100 match score for a posting that already contains at least one keyword.
 *   80 points  how well the keywords fit (title beats description, more keywords beat fewer),
 *   12 points  how fresh it is,
 *    8 points  how much detail it gives (a salary, a real description).
 * A posting with no keyword in it scores 0. A real match never scores below 1 and nothing scores above 99.
 */
export function scoreOpportunity(input: ScoreInput): ScoreBreakdown {
  const k = keywordFit(input.keywords, input.title, input.body);
  if (k.matched === 0) return { score: 0, fit: 0, matched: 0, total: k.total, recency: 0, matchedKeywords: [] };

  const recency = input.postedAt ? Math.max(0, 1 - Math.max(0, input.now - input.postedAt.getTime()) / MAX_AGE_MS) : 0.5;
  const detail = Math.min(1, (input.hasBudget ? 0.5 : 0) + Math.min(0.5, input.body.length / 1600));

  const raw = 100 * (WEIGHT.keywords * k.fit + WEIGHT.recency * recency + WEIGHT.detail * detail);
  return {
    score: Math.round(Math.min(99, Math.max(1, raw))),
    fit: k.fit,
    matched: k.matched,
    total: k.total,
    recency,
    matchedKeywords: k.matchedKeywords,
  };
}
