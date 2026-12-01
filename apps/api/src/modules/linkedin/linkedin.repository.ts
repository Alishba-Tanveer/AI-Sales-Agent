import { prisma, Prisma } from "@ai-sales-agent/database";
import { getBusinessProfile } from "../../utils/business-profile";

export type SuggestionKey = "headline" | "about" | "experience" | "skills" | "featured";

export interface ProfileSuggestionItem {
  id: string;
  key: SuggestionKey;
  title: string;
  section: "intro" | "about" | "experience" | "skills" | "featured";
  current: string;
  suggested: string;
  why: string;
  /** false when the person did not give us this section, so there is nothing to compare against */
  provided?: boolean;
  done: boolean;
  appliedAt?: string;
  status: "pending" | "accepted" | "dismissed" | "applied";
}

export interface AuditHistoryEntry {
  id: string;
  profileUrl: string;
  offer: string;
  audience: string;
  score: number;
  readAt: string;
  doneCount: number;
  totalCount: number;
  createdAt: string;
}

export interface ContentSourceItem {
  name: string;
  url: string;
  enabled: boolean;
}

export interface ProfileContext {
  personName?: string;
  roleTitle?: string;
  orgName?: string;
  industry?: string;
  description?: string;
  services?: string[];
  targetTitles?: string[];
  targetIndustries?: string[];
  currentSections?: Partial<Record<SuggestionKey, string>>;
}

export { buildSuggestionsForNiche } from "./linkedin.suggestions";

export class LinkedinRepository {
  /**
   * Returns the LinkedIn config. The niche (offer / audience) always follows the business details saved in
   * Onboarding and Settings → Business, so changing the business there changes every suggestion here.
   */
  async getOrCreateConfig(organizationId: string) {
    const org = await prisma.organization.findUnique({
      where: { id: organizationId },
    });
    const biz = getBusinessProfile(org);

    const existing = await prisma.linkedinConfig.findUnique({
      where: { organizationId },
    });
    if (existing) {
      const nextOffer = biz.offer || existing.offer;
      const nextAudience = biz.audience || existing.audience;
      if (nextOffer === existing.offer && nextAudience === existing.audience) return existing;
      const facts =
        existing.groundingFacts && typeof existing.groundingFacts === "object" && !Array.isArray(existing.groundingFacts)
          ? (existing.groundingFacts as Record<string, unknown>)
          : {};
      return prisma.linkedinConfig.update({
        where: { organizationId },
        data: {
          offer: nextOffer,
          audience: nextAudience,
          groundingFacts: { ...facts, offer: nextOffer, audience: nextAudience } as unknown as Prisma.InputJsonValue,
        },
      });
    }

    const initialOffer = biz.offer;
    const initialAudience = biz.audience;
    const defaultMessage = "Hi {first_name}, I noticed your work at {company}. I help {audience} with {offer} and would value connecting to exchange ideas.";

    return prisma.linkedinConfig.create({
      data: {
        organizationId,
        offer: initialOffer,
        audience: initialAudience,
        groundingFacts: {
          offer: initialOffer,
          audience: initialAudience,
        } as unknown as Prisma.InputJsonValue,
        latestScore: 0,
        latestReadAt: null,
        suggestions: [] as unknown as Prisma.InputJsonValue,
        auditHistory: [] as unknown as Prisma.InputJsonValue,
        contentSources: [] as unknown as Prisma.InputJsonValue,
        strategyWho: initialAudience || "Decision-makers in your target market",
        strategyMessage: defaultMessage,
      },
    });
  }

  async updateConfig(organizationId: string, data: Prisma.LinkedinConfigUpdateInput) {
    await this.getOrCreateConfig(organizationId);
    return prisma.linkedinConfig.update({
      where: { organizationId },
      data,
    });
  }

  async findScripts(organizationId: string) {
    return prisma.linkedinScript.findMany({
      where: { organizationId },
      orderBy: { createdAt: "asc" },
    });
  }

  async findScriptById(organizationId: string, id: string) {
    return prisma.linkedinScript.findFirst({
      where: { id, organizationId },
    });
  }

  async createScript(organizationId: string, data: Omit<Prisma.LinkedinScriptCreateInput, "organization">) {
    return prisma.linkedinScript.create({
      data: {
        ...data,
        organization: { connect: { id: organizationId } },
      },
    });
  }

  async updateScript(organizationId: string, id: string, data: Prisma.LinkedinScriptUpdateInput) {
    return prisma.linkedinScript.update({
      where: { id },
      data,
    });
  }

  async deleteScript(organizationId: string, id: string) {
    return prisma.linkedinScript.deleteMany({
      where: { id, organizationId },
    });
  }

  async findLeads(organizationId: string) {
    return prisma.linkedinLead.findMany({
      where: { organizationId },
      orderBy: { createdAt: "asc" },
    });
  }

  async findLeadById(organizationId: string, id: string) {
    return prisma.linkedinLead.findFirst({
      where: { id, organizationId },
    });
  }

  /** Pass `db` (a transaction client) to make this insert part of a larger all-or-nothing change. */
  async createLead(
    organizationId: string,
    data: Omit<Prisma.LinkedinLeadCreateInput, "organization">,
    db: Pick<Prisma.TransactionClient, "linkedinLead"> = prisma,
  ) {
    return db.linkedinLead.create({
      data: {
        ...data,
        organization: { connect: { id: organizationId } },
      },
    });
  }

  async updateLead(id: string, data: Prisma.LinkedinLeadUpdateInput) {
    return prisma.linkedinLead.update({
      where: { id },
      data,
    });
  }

  /** Deletes only people who are not in the CRM Leads yet; returns how many rows were removed. */
  async deleteLeadsNotInCrm(organizationId: string, ids: string[]) {
    const res = await prisma.linkedinLead.deleteMany({
      where: { organizationId, id: { in: ids }, crmLeadId: null },
    });
    return res.count;
  }
}

export const linkedinRepository = new LinkedinRepository();
