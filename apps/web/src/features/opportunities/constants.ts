import type { OpportunitySource, OpportunityType, PostedWithin, SearchFilters, SourceGroup } from "./types";

/** Public sources only. About five job portals, plus company pages and public registries. */
export const SOURCES: OpportunitySource[] = [
  { id: "jobicy", label: "Jobicy", group: "job_portal" },
  { id: "arbeitnow", label: "Arbeitnow", group: "job_portal" },
  { id: "remotive", label: "Remotive", group: "job_portal" },
  { id: "remoteok", label: "RemoteOK", group: "job_portal" },
  { id: "weworkremotely", label: "We Work Remotely", group: "job_portal" },
  { id: "company_sites", label: "Company websites (web search)", group: "company_site" },
];

export const SOURCE_GROUP_LABEL: Record<SourceGroup, string> = {
  job_portal: "Job portals",
  company_site: "Company pages",
  registry: "Public registries",
};

/** One hue per type and per source group, used for chips, card accents and filter pills. */
export const TYPE_META: Record<OpportunityType, { label: string; color: string }> = {
  client_project: { label: "Client project", color: "#818CF8" },
  job_posting: { label: "Job posting", color: "#FBBF24" },
  freelance: { label: "Freelance", color: "#34D399" },
};

export const SOURCE_GROUP_COLOR: Record<SourceGroup, string> = {
  job_portal: "#38BDF8",
  company_site: "#A78BFA",
  registry: "#F472B6",
};

export const TYPE_ORDER: OpportunityType[] = ["client_project", "freelance", "job_posting"];

export const POSTED_OPTIONS: { value: PostedWithin; label: string }[] = [
  { value: "any", label: "Any time" },
  { value: "24h", label: "Last 24 hours" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
];

export const DEFAULT_FILTERS: SearchFilters = {
  /** filled from the business saved in Onboarding / Settings → Business (see opportunities-page) */
  keywords: [],
  sourceIds: SOURCES.map((s) => s.id),
  types: [...TYPE_ORDER],
  matchMode: "any",
  minRelevance: 40,
  postedWithin: "30d",
};

/** The most results one search returns (the best matches). Must match MAX_RESULTS on the server. */
export const MAX_RESULTS = 20;

/** The most keywords one search can use. Must match MAX_KEYWORDS on the server. */
export const MAX_KEYWORDS = 8;

/** How many result cards are drawn at once. "Show more" reveals the next batch. Keeps the page fast. */
export const PAGE_SIZE = 10;

/** Opportunities scoring at least this get a "Top match" label. */
export const TOP_MATCH = 85;
