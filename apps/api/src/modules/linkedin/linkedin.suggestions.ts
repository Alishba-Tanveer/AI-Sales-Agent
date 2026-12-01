import { getBusinessProfile } from "../../utils/business-profile";
import type { ProfileContext, ProfileSuggestionItem, SuggestionKey } from "./linkedin.repository";
import { cleanHeadline, containsPersonName, formatEntry, isPersonalOrgName, relatesToKeywords, relevantExperience, stripPlaceholders } from "./linkedin.text";

/** Cuts at a word boundary (no "..." ever) so text fits a LinkedIn limit. */
function fitWords(text: string, max: number): string {
  const t = text.trim().replace(/\s+/g, " ");
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s,|&-]+$/, "");
}

const splitList = (s: string) => s.split(/[,\n;•|]+/).map((x) => x.trim()).filter(Boolean);

const sentence = (text: string) => {
  const t = text.replace(/\s+/g, " ").trim().replace(/[.!?]+$/, "");
  return t ? `${t}.` : "";
};

/**
 * Builds the list of changes from what the person told us. LinkedIn does not let apps read a profile, so
 * `ctx.currentSections` holds text the person pasted (or took from their "Save to PDF"). Nothing here is invented:
 * a section the person did not give us has an empty `current`, and anything we cannot know is simply left out.
 * No suggestion ever contains a [bracketed] placeholder.
 *
 *   headline    what you do for whom; never the owner's name
 *   experience  only the roles related to the business keywords (tidied), or one current-role entry when there is none
 */
export function buildSuggestionsForNiche(offer: string, audience: string, ctx?: ProfileContext): ProfileSuggestionItem[] {
  const services = ctx?.services?.filter(Boolean) ?? [];
  const cleanOffer = offer.trim() || services.join(", ");
  const cleanAudience =
    audience.trim() ||
    (ctx?.targetTitles?.length ? `${ctx.targetTitles.join(", ")} at ${ctx?.targetIndustries?.join(", ") || "growing"} companies` : "");
  const role = ctx?.roleTitle?.trim();
  const org = ctx?.orgName?.trim();
  const personName = ctx?.personName?.trim();
  const cur = ctx?.currentSections ?? {};

  const currentHeadline = (cur.headline ?? "").trim();
  const currentAbout = (cur.about ?? "").trim();
  const currentExp = (cur.experience ?? "").trim();
  const currentSkills = (cur.skills ?? "").trim();
  const currentFeatured = (cur.featured ?? "").trim();

  const biz = getBusinessProfile({
    name: ctx?.orgName,
    industry: ctx?.industry,
    description: ctx?.description,
    services: ctx?.services,
    targetIndustries: ctx?.targetIndustries,
    targetTitles: ctx?.targetTitles,
  });

  // ── headline: what you do for whom. The owner's name (and a company name built from it) never appears.
  const orgIsNamedAfterPerson = !!org && (isPersonalOrgName(org) || (!!personName && containsPersonName(org, personName)));
  const orgForHeadline = org && !orgIsNamedAfterPerson ? org : "";
  const tail = [role, orgForHeadline ? (role ? `@ ${orgForHeadline}` : orgForHeadline) : ""].filter(Boolean).join(" ");
  const core = cleanOffer && cleanAudience ? `${cleanOffer} for ${cleanAudience}` : cleanOffer || cleanAudience || biz.industry;
  const suggestedHeadline = fitWords(cleanHeadline([core, tail].filter(Boolean).join(" | "), [personName], org), 220);

  // ── about: keep the person's own background only when it belongs to the business field
  const keepIfRelevant = (text: string) => (text && relatesToKeywords(text, biz) ? text : "");
  const relevantAbout = keepIfRelevant(currentAbout);
  const bullets = (services.length ? services : splitList(cleanOffer)).slice(0, 4).map((s) => `• ${s}`);
  const suggestedAbout = stripPlaceholders(
    [
      cleanAudience && cleanOffer ? `I help ${cleanAudience} with ${cleanOffer}.` : cleanOffer ? `I work in ${cleanOffer}.` : "",
      bullets.length ? `What I do:\n${bullets.join("\n")}` : "",
      relevantAbout ? `Background:\n${relevantAbout}` : "",
      "Want to talk? Send me a message and let's connect.",
    ]
      .filter(Boolean)
      .join("\n\n"),
  );

  // ── experience: only what relates to the business keywords
  const related = relevantExperience(currentExp, biz);
  let suggestedExp: string;
  let expWhy: string;
  if (related.entries.length > 0) {
    suggestedExp = stripPlaceholders(related.entries.map(formatEntry).join("\n\n"));
    expWhy = `Only the experience that relates to your field (${biz.keywords.slice(0, 4).join(", ") || "your business"}) is kept, so a visitor sees the work that matters to your buyers first.`;
  } else {
    const heading = [role, org].filter(Boolean).join(", ");
    const lines = [
      heading,
      cleanOffer && cleanAudience ? `• Provide ${cleanOffer} for ${cleanAudience}.` : cleanOffer ? `• Provide ${cleanOffer}.` : cleanAudience ? `• Support ${cleanAudience}.` : "",
      biz.description ? `• ${sentence(biz.description)}` : "",
    ].filter(Boolean);
    suggestedExp = stripPlaceholders(lines.join("\n"));
    expWhy = currentExp
      ? "None of your listed experience relates to your business field, so this is a single entry that describes the work you do now."
      : "You didn't share any experience, so this is a single entry that describes the work you do now.";
  }

  // ── skills
  const existing = splitList(currentSkills).filter((sk) => relatesToKeywords(sk, biz));
  const wanted = [...(ctx?.industry ? [ctx.industry] : []), ...services, ...(ctx?.targetIndustries ?? []), ...(ctx?.targetTitles ?? []), ...splitList(cleanOffer)].filter((s) => s.length <= 40);
  const seen = new Set(existing.map((s) => s.toLowerCase()));
  const added = wanted.filter((s) => {
    const k = s.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const suggestedSkills = [...existing, ...added].slice(0, 50).join(", ");

  const suggestedFeatured = `Pin a short demo or case study of ${org && !orgIsNamedAfterPerson ? org : "your work"} and a direct booking link, so a profile visit can turn into a meeting.`;

  const item = (key: SuggestionKey, title: string, section: ProfileSuggestionItem["section"], current: string, suggested: string, why: string): ProfileSuggestionItem => ({
    id: `rec_${key}`,
    key,
    title,
    section,
    current,
    suggested,
    why,
    provided: current.length > 0,
    done: false,
    status: "pending",
  });

  return [
    item("headline", "Headline", "intro", currentHeadline, suggestedHeadline,
      `Your headline is what people see in search and next to every message you send. This one says what you do${cleanAudience ? ` and who you help (${cleanAudience})` : ""}.`),
    item("about", "About Summary", "about", currentAbout, suggestedAbout,
      "It opens with who you help, lists what you do, keeps your own background when it fits your field, and ends with one clear next step."),
    item("experience", "Experience wording", "experience", currentExp, suggestedExp, expWhy),
    item("skills", "Skills", "skills", currentSkills, suggestedSkills,
      "Skills that fit your business are kept. The new ones match your industry, what you sell and who you sell to, so you show up when buyers search."),
    item("featured", "Featured / CTA", "featured", currentFeatured, suggestedFeatured,
      "Featured sits right under your summary. A demo and a booking link there turn visits into conversations."),
  ];
}
