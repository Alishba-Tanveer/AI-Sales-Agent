/**
 * Text rules for the Profile Optimizer suggestions. Pure functions (no database, no network), tested in
 * linkedin.test.ts.
 *   - no [square bracket] placeholders ever reach the person,
 *   - the person's own name is not put in the headline,
 *   - Experience shows only the roles that relate to the business keywords, nothing else.
 */
import { getBusinessProfile, type BusinessProfile } from "../../utils/business-profile";

// ───────────────────────── placeholders ─────────────────────────

/**
 * Removes every [bracketed placeholder] from a suggestion.
 * A line that was only a placeholder (or a label for one, "Book a call: [link]") is removed completely, and a
 * line that merely contained one keeps its real words ("Led the team [add a number]" → "Led the team").
 */
export function stripPlaceholders(text: string): string {
  if (!text) return "";
  const out: string[] = [];
  for (const rawLine of text.replace(/\r/g, "").split("\n")) {
    if (!/\[[^\]\n]*\]/.test(rawLine)) {
      out.push(rawLine.replace(/[ \t]+$/g, ""));
      continue;
    }
    let line = rawLine.replace(/\s*\[[^\]\n]*\]\s*/g, " ");
    // what a placeholder leaves behind: dangling dashes, colons, "at", empty "( )", lone "Present"
    line = line
      .replace(/\(\s*\)/g, "")
      .replace(/\s+([,.;:!?])/g, "$1")
      .replace(/[\s\-–—|•·,:;]+$/g, "")
      .replace(/^[\s\-–—|·,:;]+/g, (m) => (/^\s*[•\-]\s*$/.test(m) ? m : ""))
      .replace(/\s{2,}/g, " ")
      .trim();
    const letters = line.replace(/^[•\-\s]+/, "").replace(/[^A-Za-z0-9]/g, "");
    const leftover = /^(present|current|now|at|for|to|and|from|of|the)$/i.test(letters);
    if (letters.length < 8 || leftover) continue; // nothing real left on this line
    out.push(line);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

// ───────────────────────── names ─────────────────────────

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Removes every occurrence of any of the given names (and a trailing possessive "'s"), then tidies the separators. */
export function removeNames(text: string, names: Array<string | null | undefined>): string {
  let out = text;
  const list = [...new Set(names.map((n) => (n ?? "").replace(/\s+/g, " ").trim()).filter((n) => n.length >= 3))].sort((a, b) => b.length - a.length);
  for (const name of list) {
    const flexible = name.split(" ").map(escapeRe).join("\\s+");
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${flexible}(?:['’]s)?(?![\\p{L}\\p{N}])`, "giu"), " ");
  }
  return tidyHeadline(out);
}

/** Cleans leftovers like "– Dental Products" or "Specialist |  | Clinics" after something was cut out. */
function tidyHeadline(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .replace(/(?:\s*[|–—\-•·,:]\s*){2,}/g, " | ")
    .replace(/^[\s|–—\-•·,:]+/, "")
    .replace(/[\s|–—\-•·,:@]+$/, "")
    .replace(/\s+([,.;:!?])/g, "$1")
    .trim();
}

/** Do these two names share a first and last name? ("Alishba Tanveer's Team" contains "Alishba Tanveer".) */
export function containsPersonName(text: string, personName: string): boolean {
  const parts = personName.toLowerCase().split(/[^\p{L}]+/u).filter((p) => p.length > 1);
  if (parts.length < 2) return false;
  const hay = text.toLowerCase();
  return parts.every((p) => hay.includes(p));
}

/** "Alishba Tanveer's Team", "John Smith's Agency": a company name that is really somebody's name. */
export function isPersonalOrgName(orgName: string): boolean {
  return /^\p{Lu}[\p{L}.'’-]+\s+(?:\p{Lu}[\p{L}.'’-]+\s+)?\p{Lu}[\p{L}.'’-]+['’]s(?:\s|$)/u.test(orgName.trim());
}

/**
 * A headline never carries the owner's name (LinkedIn shows the name right above the headline), nor a company
 * name that is built from it ("Alishba Tanveer's Team").
 */
export function cleanHeadline(headline: string, names: Array<string | null | undefined>, orgName?: string | null): string {
  const people = names.filter((n): n is string => !!n && n.trim().length > 0);
  let out = stripPlaceholders(headline).replace(/\s*\n\s*/g, " ");
  if (orgName && (isPersonalOrgName(orgName) || people.some((p) => containsPersonName(orgName, p)))) out = removeNames(out, [orgName]);
  out = removeNames(out, people);
  // also the single first / last name when it stands as its own word at the very start ("Shaheer – Dental ...")
  return out;
}

// ───────────────────────── experience ─────────────────────────

export type ExperienceEntry = { heading: string[]; body: string[]; text: string };

const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const DATE = `(?:${MONTH}\\.?\\s+\\d{4}|\\d{1,2}/\\d{4}|\\d{4})`;
const DATE_RANGE_RE = new RegExp(`^\\s*${DATE}\\s*[-–—]\\s*(?:present|current|now|${DATE})\\b`, "i");
const DURATION_ONLY_RE = /^\s*\(?\d+\s*(?:years?|yrs?|months?|mos?)(?:\s+\d+\s*(?:months?|mos?))?\)?\s*$/i;
const BULLET_RE = /^\s*[•●▪◦·\-–*]\s*/;
const PAGE_MARK_RE = /^\s*--\s*\d+\s+of\s+\d+\s*--\s*$|^\s*page\s+\d+\s+of\s+\d+\s*$/i;

/**
 * Splits the pasted / PDF experience text into one entry per role or project. An entry starts at the one or two
 * short title lines that sit above a date range ("July 2026 - August 2026 (2 months)") and runs until the next entry.
 * Text with no dates at all is kept as a single entry.
 */
export function splitExperience(text: string): ExperienceEntry[] {
  const lines = text
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !PAGE_MARK_RE.test(l) && !DURATION_ONLY_RE.test(l));
  if (lines.length === 0) return [];

  const dateAt = lines.map((l, i) => (DATE_RANGE_RE.test(l) ? i : -1)).filter((i) => i >= 0);
  if (dateAt.length === 0) return [{ heading: [], body: lines, text: lines.join("\n") }];

  const isTitleLine = (l: string) => l.length <= 90 && !BULLET_RE.test(l) && !/[.!?]$/.test(l) && !DATE_RANGE_RE.test(l);
  // header lines of each entry: up to two title lines directly above its date line, never going into the previous entry
  const startOf = dateAt.map((d, k) => {
    const floor = k === 0 ? 0 : dateAt[k - 1] + 1;
    let s = d;
    while (s - 1 >= floor && d - (s - 1) <= 2 && isTitleLine(lines[s - 1])) s--;
    return s;
  });

  const entries: ExperienceEntry[] = [];
  // anything above the first header is part of the first entry's heading area
  for (let k = 0; k < dateAt.length; k++) {
    const from = k === 0 ? 0 : startOf[k];
    const to = k + 1 < dateAt.length ? startOf[k + 1] : lines.length;
    const chunk = lines.slice(from, to);
    const dateIdx = dateAt[k] - from;
    entries.push({ heading: chunk.slice(0, dateIdx + 1), body: chunk.slice(dateIdx + 1), text: chunk.join("\n") });
  }
  return entries;
}

/** Words that describe nearly every business and nearly every CV, so they never prove a role is related. */
const GENERIC = new Set([
  "product", "products", "service", "services", "solution", "solutions", "business", "company", "management", "consulting", "customer", "customers",
  "client", "clients", "team", "work", "general", "development", "developer", "project", "projects", "sales", "marketing", "support", "digital",
  "technology", "technologies", "online", "global", "professional", "specialist", "coordinator", "manager", "assistant", "intern", "internship",
]);

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
const wordSet = (text: string) => new Set(norm(text).split(/[^a-z0-9+#]+/).filter(Boolean));
const singular = (w: string) => (w.length > 4 && w.endsWith("ies") ? `${w.slice(0, -3)}y` : w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);

/**
 * The words that say what this business is about: its industry, services and target industries, one word at a time
 * (generic words dropped). A role is "related" when it uses one of these words.
 */
export function businessTerms(biz: BusinessProfile): { phrases: string[]; words: string[] } {
  const phrases = [biz.industry, ...biz.services, ...biz.targetIndustries].map((p) => norm(p).replace(/\s+/g, " ").trim()).filter(Boolean);
  const words = new Set<string>();
  for (const p of phrases) {
    for (const w of p.split(/[^a-z0-9+#]+/)) {
      if (w.length < 3 || GENERIC.has(w) || GENERIC.has(singular(w))) continue;
      words.add(singular(w));
    }
  }
  return { phrases: [...new Set(phrases)], words: [...words] };
}

/** Does a piece of text really relate to the business? (whole words or plurals only, generic words never count) */
export function relatesToKeywords(text: string, biz: BusinessProfile): boolean {
  const { phrases, words } = businessTerms(biz);
  // nothing specific to compare against (no business details, or only generic words): do not discard anything
  const meaningful = words.length > 0 || phrases.some((p) => p.length >= 3 && !GENERIC.has(p));
  if (!meaningful) return true;
  const haystack = wordSet(text);
  const singulars = new Set([...haystack].map(singular));
  if (words.some((w) => singulars.has(w))) return true;
  const flat = ` ${norm(text).replace(/[^a-z0-9+#]+/g, " ")} `;
  return phrases.some((p) => p.length >= 3 && !GENERIC.has(p) && flat.includes(` ${p.replace(/[^a-z0-9+# ]+/g, " ").replace(/\s+/g, " ")} `));
}

/** Only the roles / projects that relate to the business keywords, as entries and as ready-to-send text. */
export function relevantExperience(text: string, biz: BusinessProfile): { entries: ExperienceEntry[]; text: string } {
  const entries = splitExperience(text).filter((e) => relatesToKeywords(e.text, biz));
  return { entries, text: entries.map((e) => e.text).join("\n\n") };
}

/** Tidies a kept entry for pasting: one bullet style, no page marks, no duplicate blank lines. */
export function formatEntry(entry: ExperienceEntry): string {
  const head = entry.heading.join("\n");
  const body = entry.body.map((l) => (BULLET_RE.test(l) ? `• ${l.replace(BULLET_RE, "")}` : l)).join("\n");
  return [head, body].filter(Boolean).join("\n");
}

/** A line such as "Previous Experience" or "Earlier roles" is a heading the person did not ask for. */
export function dropExperienceHeadings(text: string): string {
  return text
    .split("\n")
    .filter((l) => !/^\s*(previous|past|earlier|other|additional|relevant)\s+(work\s+)?(experience|roles?|positions?)\s*:?\s*$/i.test(l))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export { getBusinessProfile };
