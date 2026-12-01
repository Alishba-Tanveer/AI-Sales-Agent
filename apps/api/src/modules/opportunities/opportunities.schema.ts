import { z } from "zod";
import { MAX_KEYWORDS } from "./opportunities.logic";

export const opportunityTypeSchema = z.enum(["client_project", "job_posting", "freelance"]);
export const opportunityStatusSchema = z.enum(["open", "saved", "dismissed"]);
export const postedWithinSchema = z.enum(["any", "24h", "7d", "30d"]);
export const matchModeSchema = z.enum(["any", "all"]);
export const opportunitySourceSchema = z.enum(["jobicy", "arbeitnow", "remotive", "remoteok", "weworkremotely", "company_sites"]);

const uniqueNonEmpty = (list: string[]) => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list) {
    const k = raw.replace(/\s+/g, " ").trim();
    if (!k || seen.has(k.toLowerCase())) continue;
    seen.add(k.toLowerCase());
    out.push(k);
  }
  return out;
};

export const searchOpportunitiesSchema = z.object({
  // An empty keyword list used to match every posting, so "clear the keywords and search" showed everything again.
  keywords: z
    .array(z.string().max(60, "A keyword can have at most 60 characters."))
    .default([])
    .transform(uniqueNonEmpty)
    .refine((list) => list.length > 0, { message: "Add at least one keyword before searching." })
    .refine((list) => list.length <= MAX_KEYWORDS, { message: `Use at most ${MAX_KEYWORDS} keywords.` }),
  sourceIds: z
    .array(opportunitySourceSchema)
    .default([])
    .transform((list) => [...new Set(list)])
    .refine((list) => list.length > 0, { message: "Pick at least one source." }),
  types: z
    .array(opportunityTypeSchema)
    .default(["client_project", "job_posting", "freelance"])
    .transform((list) => [...new Set(list)])
    .refine((list) => list.length > 0, { message: "Pick at least one type." }),
  /** "any": a posting needs at least one keyword. "all": it needs every keyword. */
  matchMode: matchModeSchema.default("any"),
  minRelevance: z.number().min(0).max(100).default(40),
  postedWithin: postedWithinSchema.default("30d"),
});

/** Saving needs no input: the server finds the contact itself from the company's website. */
export const saveOpportunitySchema = z.object({}).passthrough();

export type SearchOpportunitiesInput = z.infer<typeof searchOpportunitiesSchema>;
export type SaveOpportunityInput = z.infer<typeof saveOpportunitySchema>;
