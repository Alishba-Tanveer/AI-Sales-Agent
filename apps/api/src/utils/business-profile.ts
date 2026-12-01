/**
 * One place that turns the business details a person saved in Onboarding / Settings → Business into the
 * words every feature should use (opportunity keywords, LinkedIn suggestions, news searches, content ideas).
 *
 * The business settings are the source of truth. Anything the person uploads or pastes (for example a LinkedIn
 * PDF from a person who works in a different field) must never change what field the suggestions are about.
 */

export type BusinessOrg = {
  name?: string | null;
  industry?: string | null;
  description?: string | null;
  services?: string[] | null;
  differentiation?: string | null;
  targetIndustries?: string[] | null;
  targetTitles?: string[] | null;
  locations?: string[] | null;
  customerDescription?: string | null;
} | null | undefined;

export type BusinessProfile = {
  name: string;
  industry: string;
  description: string;
  services: string[];
  targetIndustries: string[];
  targetTitles: string[];
  locations: string[];
  /** what the business does, in one line (services, else industry, else description) */
  offer: string;
  /** who the business sells to, in one line */
  audience: string;
  /** the words used for searching: industry, services, target industries (deduplicated, most important first) */
  keywords: string[];
  /** true when the person has saved enough business details to drive the features */
  hasBusinessDetails: boolean;
};

const clean = (list: Array<string | null | undefined> | null | undefined) => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list ?? []) {
    const v = String(raw ?? "").replace(/\s+/g, " ").trim();
    if (!v) continue;
    const k = v.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(v);
  }
  return out;
};

const firstSentence = (text: string, max = 160) => {
  const t = text.replace(/\s+/g, " ").trim();
  if (!t) return "";
  const end = t.search(/[.!?](\s|$)/);
  const s = end > 0 ? t.slice(0, end) : t;
  return s.length > max ? s.slice(0, max).replace(/\s+\S*$/, "") : s;
};

export function getBusinessProfile(org: BusinessOrg): BusinessProfile {
  const industry = (org?.industry ?? "").trim();
  const description = (org?.description ?? "").trim();
  const services = clean(org?.services);
  const targetIndustries = clean(org?.targetIndustries);
  const targetTitles = clean(org?.targetTitles);
  const locations = clean(org?.locations);
  const customer = (org?.customerDescription ?? "").trim();

  const offer = services.length
    ? services.join(", ")
    : industry || firstSentence(description);

  const audience = targetTitles.length
    ? `${targetTitles.join(", ")}${targetIndustries.length ? ` at ${targetIndustries.join(", ")}` : ""}`
    : targetIndustries.length
      ? targetIndustries.join(", ")
      : firstSentence(customer) || (offer ? `customers looking for ${industry || offer}` : "");

  const keywords = clean([industry, ...services, ...targetIndustries]).slice(0, 12);

  return {
    name: (org?.name ?? "").trim(),
    industry,
    description,
    services,
    targetIndustries,
    targetTitles,
    locations,
    offer,
    audience,
    keywords,
    hasBusinessDetails: keywords.length > 0 || !!description,
  };
}

/** A compact object for AI prompts, so every prompt describes the business the same way. */
export function businessForPrompt(profile: BusinessProfile) {
  return {
    company: profile.name || undefined,
    industry: profile.industry || undefined,
    description: profile.description || undefined,
    services: profile.services,
    offer: profile.offer,
    audience: profile.audience,
    targetIndustries: profile.targetIndustries,
    targetTitles: profile.targetTitles,
    keywords: profile.keywords,
  };
}

/** The sentence added to AI system prompts so the model never drifts into the field of an uploaded profile. */
export const STAY_IN_BUSINESS_FIELD =
  "The `business` object (industry, services, keywords, audience) is the ONLY source for what field the output is about. " +
  "Any profile text supplied may come from a person in a different field; use it only for the person's name, tone and genuine credentials that fit the business. " +
  "Never carry over skills, technologies, job titles or industry terms from the profile that do not belong to the business's own field. " +
  "Every suggestion must use the vocabulary of the business's industry and services.";

const STOP = new Set(["and", "for", "the", "with", "of", "to", "in", "a", "an", "at", "on", "services", "service", "solutions", "management", "consulting", "product", "products", "business", "company", "team", "customer", "customers", "client", "clients"]);
const tokens = (v: string) =>
  v.toLowerCase().split(/[^a-z0-9+#]+/).filter((t) => t.length >= 3 && !STOP.has(t));

/** Does a piece of text relate to the business field? Used to drop profile text from an unrelated field. */
export function relatesToBusiness(text: string, profile: BusinessProfile): boolean {
  const wanted = new Set(
    tokens([profile.industry, ...profile.services, ...profile.targetIndustries, profile.description].join(" ")).map((t) =>
      t.length > 4 && t.endsWith("s") ? t.slice(0, -1) : t,
    ),
  );
  if (wanted.size === 0) return true; // nothing to compare against: do not discard anything
  return tokens(text).some((t) => wanted.has(t.length > 4 && t.endsWith("s") ? t.slice(0, -1) : t));
}
