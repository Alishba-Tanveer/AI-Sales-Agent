import { prisma, type Prisma } from "@ai-sales-agent/database";
import { MAX_RESULTS } from "./opportunities.logic";

/**
 * A search stores its results in the opportunities table so teammates see them and saves / dismissals persist.
 * One extra bookkeeping row per workspace remembers WHICH rows the latest search returned, so reloading the page shows
 * exactly that list (and not every row ever found). It is marked with this sourceId and never shown as a result.
 */
export const LAST_SEARCH_SOURCE_ID = "__last_search__";
const LAST_SEARCH_URL = "internal:last-search";

const notBookkeeping: Prisma.OpportunityWhereInput = { sourceId: { not: LAST_SEARCH_SOURCE_ID } };

export class OpportunitiesRepository {
  /** The rows the latest search returned (best match first, at most 20). Falls back to the untouched rows if no search is on record. */
  async list(organizationId: string) {
    const ids = await this.getLastSearchIds(organizationId);
    const where: Prisma.OpportunityWhereInput =
      ids === null
        ? { organizationId, status: "open", ...notBookkeeping }
        : { organizationId, id: { in: ids }, ...notBookkeeping };

    return prisma.opportunity.findMany({
      where,
      orderBy: [{ relevance: "desc" }, { postedAt: "desc" }, { id: "asc" }],
      take: MAX_RESULTS,
    });
  }

  /** Url and title + company of everything the team dismissed, so a new search does not bring it back. */
  async dismissedKeys(organizationId: string) {
    return prisma.opportunity.findMany({
      where: { organizationId, status: "dismissed", ...notBookkeeping },
      select: { url: true, title: true, company: true },
    });
  }

  async getLastSearchIds(organizationId: string): Promise<string[] | null> {
    const row = await prisma.opportunity.findFirst({ where: { organizationId, sourceId: LAST_SEARCH_SOURCE_ID } });
    if (!row) return null;
    try {
      const parsed = JSON.parse(row.signals) as { ids?: unknown };
      return Array.isArray(parsed.ids) ? parsed.ids.filter((x): x is string => typeof x === "string") : null;
    } catch {
      return null;
    }
  }

  async saveLastSearchIds(organizationId: string, ids: string[]) {
    const signals = JSON.stringify({ ids });
    const existing = await prisma.opportunity.findFirst({ where: { organizationId, sourceId: LAST_SEARCH_SOURCE_ID } });
    if (existing) {
      return prisma.opportunity.update({ where: { id: existing.id }, data: { signals, postedAt: new Date() } });
    }
    return prisma.opportunity.create({
      data: {
        organizationId,
        title: "Last search",
        company: "(internal)",
        type: "job_posting",
        sourceId: LAST_SEARCH_SOURCE_ID,
        sourceLabel: "Internal",
        postedAt: new Date(),
        relevance: 0,
        signals,
        budget: null,
        location: null,
        url: LAST_SEARCH_URL,
        // never "open", so a search can not clear it, and never listed
        status: "dismissed",
        leadId: null,
      },
    });
  }

  async findById(organizationId: string, id: string) {
    return prisma.opportunity.findFirst({
      where: { id, organizationId },
    });
  }

  async findByUrl(organizationId: string, url: string) {
    return prisma.opportunity.findFirst({
      where: { organizationId, url },
    });
  }

  async findByTitleAndCompany(organizationId: string, title: string, company: string) {
    return prisma.opportunity.findFirst({
      where: { organizationId, title, company },
    });
  }

  async upsertOpportunity(data: {
    organizationId: string;
    title: string;
    company: string;
    type: string;
    sourceId: string;
    sourceLabel: string;
    postedAt: Date;
    relevance: number;
    signals: string;
    budget?: string | null;
    location?: string | null;
    url: string;
    status?: string;
    leadId?: string | null;
  }) {
    // Check if an existing opportunity matches by url or title+company
    const existing = await prisma.opportunity.findFirst({
      where: {
        organizationId: data.organizationId,
        OR: [
          { url: data.url },
          { AND: [{ title: data.title }, { company: data.company }] },
        ],
      },
    });

    if (existing) {
      // Keep existing status (e.g. if saved or dismissed) and existing leadId
      return prisma.opportunity.update({
        where: { id: existing.id },
        data: {
          title: data.title,
          company: data.company,
          type: data.type,
          sourceId: data.sourceId,
          sourceLabel: data.sourceLabel,
          postedAt: data.postedAt,
          // always the freshly computed score; keeping the old maximum would preserve stale / inflated values
          relevance: data.relevance,
          signals: data.signals,
          budget: data.budget ?? existing.budget,
          location: data.location ?? existing.location,
          url: data.url,
          // Preserved status unless previously open
          status: existing.status,
          leadId: existing.leadId,
        },
      });
    }

    return prisma.opportunity.create({
      data: {
        organizationId: data.organizationId,
        title: data.title,
        company: data.company,
        type: data.type,
        sourceId: data.sourceId,
        sourceLabel: data.sourceLabel,
        postedAt: data.postedAt,
        relevance: data.relevance,
        signals: data.signals,
        budget: data.budget ?? null,
        location: data.location ?? null,
        url: data.url,
        status: data.status ?? "open",
        leadId: data.leadId ?? null,
      },
    });
  }

  /**
   * Removes results nobody has acted on (status "open") that the latest search did not return.
   * Saved and dismissed results are never touched.
   */
  async deleteOpenExcept(organizationId: string, keepIds: string[]) {
    return prisma.opportunity.deleteMany({
      where: {
        organizationId,
        status: "open",
        ...(keepIds.length ? { id: { notIn: keepIds } } : {}),
      },
    });
  }

  async deleteById(organizationId: string, id: string) {
    return prisma.opportunity.deleteMany({ where: { id, organizationId } });
  }

  async updateStatus(organizationId: string, id: string, status: "open" | "saved" | "dismissed", leadId?: string | null) {
    return prisma.opportunity.updateMany({
      where: { id, organizationId },
      data: {
        status,
        ...(leadId !== undefined ? { leadId } : {}),
      },
    });
  }
}
