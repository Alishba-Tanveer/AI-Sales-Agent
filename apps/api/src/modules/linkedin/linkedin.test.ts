/**
 * Run with:  npm run test:linkedin   (tsx src/modules/linkedin/linkedin.test.ts)
 * Covers: no [placeholders], no owner name in the headline, experience limited to the business keywords.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { cleanHeadline, dropExperienceHeadings, relatesToKeywords, relevantExperience, removeNames, splitExperience, stripPlaceholders } from "./linkedin.text";
import { buildSuggestionsForNiche } from "./linkedin.suggestions";
import { getBusinessProfile } from "../../utils/business-profile";

const dental = {
  name: "Alishba Tanveer's Team",
  industry: "Healthcare",
  services: ["Dental Products", "Dentistry Services", "Braces"],
  targetIndustries: ["Clinics", "Hospitals", "Patients"],
  targetTitles: ["Dentists", "Clinic Managers"],
  description: "We supply dental products, braces and clinical services to clinics and hospitals.",
};
const biz = getBusinessProfile(dental);

// the experience text from the screenshot (a software developer's profile)
const EXPERIENCE = `CodeAlpha
Full Stack Development Intern
July 2026 - August 2026 (2 months)
● As a Full Stack Development Intern at CodeAlpha, I am actively contributing to both frontend and backend engineering initiatives. My focus centers on designing seamless user interfaces.
The University of Lahore
1 year 7 months
FYP Shopsie App
April 2025 - July 2026 (1 year 4 months)
The University of Lahore
-- 1 of 2 --
● Design and develop a React Native mobile app that enables users to create, manage, and share shopping lists with friends and riders.
● Implement smart navigation, user authentication, and real-time data storage using Firebase, Prisma Model, and Google Maps API.
Web Development Project
January 2025 - June 2025 (6 months)
● Developed a React-based e-commerce web application with user authentication, cart management, and real-time total calculation using Firebase and Firestore.
freelancing
Development Specialist
2023 - 2024 (1 year)
● Designed and delivered responsive web pages using HTML and CSS for various clients.`;

// ───────────── brackets ─────────────
test("brackets are removed from every kind of line", () => {
  assert.equal(stripPlaceholders("[Add a brief personal statement or call-to-action]"), "");
  assert.equal(stripPlaceholders("Dental Coordinator\n[Month] [Year] – Present\n• Coordinate delivery"), "Dental Coordinator\n• Coordinate delivery");
  assert.equal(stripPlaceholders("Want to talk? Book a call: [add your booking link]"), "Want to talk? Book a call");
  assert.equal(stripPlaceholders("Led the clinic team [add a number] across three sites."), "Led the clinic team across three sites.");
  assert.equal(stripPlaceholders("Result: [add a real number or outcome]."), "");
  assert.equal(stripPlaceholders("[Add any additional relevant dental or healthcare experience]"), "");
  assert.equal(stripPlaceholders("Fine text with no brackets."), "Fine text with no brackets.");
  assert.ok(!/[\[\]]/.test(stripPlaceholders("A [one] B [two]\n[three]\nC [four] D")));
});
test("no suggestion contains brackets, with or without business details", () => {
  for (const ctx of [
    { services: dental.services, industry: dental.industry, targetIndustries: dental.targetIndustries, targetTitles: dental.targetTitles, orgName: dental.name, description: dental.description, currentSections: { experience: EXPERIENCE, about: "x" } },
    { currentSections: {} },
    { orgName: "Acme", currentSections: { headline: "Old headline" } },
  ]) {
    for (const [offer, audience] of [["Dental products", "clinics"], ["", ""], ["Dental products", ""], ["", "clinics"]]) {
      for (const s of buildSuggestionsForNiche(offer, audience, ctx)) {
        assert.ok(!/[\[\]]/.test(s.suggested), `${s.key}: ${s.suggested}`);
        assert.ok(!/[\[\]]/.test(s.why), `why ${s.key}: ${s.why}`);
      }
    }
  }
});

// ───────────── owner name ─────────────
test("the owner's name is removed from a headline", () => {
  assert.equal(cleanHeadline("Shaheer Ahmad – Dental Products & Services Specialist for Clinics and Hospitals", ["Shaheer Ahmad"]), "Dental Products & Services Specialist for Clinics and Hospitals");
  assert.equal(cleanHeadline("Dental Products | Alishba Tanveer's Team", ["Alishba Tanveer"], "Alishba Tanveer's Team"), "Dental Products");
  assert.equal(cleanHeadline("shaheer ahmad | Dental Specialist", ["Shaheer Ahmad"]), "Dental Specialist");
  assert.equal(cleanHeadline("Dental Specialist at Shaheer   Ahmad's", ["Shaheer Ahmad"]), "Dental Specialist at");
  assert.equal(cleanHeadline("Dental Specialist for Clinics", ["Shaheer Ahmad"]), "Dental Specialist for Clinics");
  assert.equal(cleanHeadline("Dental Specialist [Your Name]", ["X Y"]), "Dental Specialist");
  assert.equal(removeNames("Dental", [null, undefined, "", "ab"]), "Dental");
});
test("a name inside another word is not cut out", () => {
  assert.equal(cleanHeadline("Alisha Tanveerabad Clinic", ["Alisha Tanveer"]), "Alisha Tanveerabad Clinic");
});
test("the template headline never has the owner's name or a company named after the owner", () => {
  const items = buildSuggestionsForNiche("Dental products and braces", "clinics and hospitals", {
    personName: "Shaheer Ahmad", roleTitle: "Founder", orgName: "Alishba Tanveer's Team", services: dental.services, industry: "Healthcare", targetIndustries: dental.targetIndustries,
    currentSections: { headline: "Modern Web Technologies | UI/UX" },
  });
  const h = items.find((i) => i.key === "headline")!;
  assert.ok(!/shaheer|ahmad|alishba|tanveer/i.test(h.suggested), h.suggested);
  assert.match(h.suggested, /Dental products and braces for clinics and hospitals/);
  assert.match(h.suggested, /Founder/);
  assert.equal(h.current, "Modern Web Technologies | UI/UX");
});
test("a company name that is not the owner's name stays in the headline", () => {
  const h = buildSuggestionsForNiche("Dental products", "clinics", { personName: "Shaheer Ahmad", roleTitle: "CEO", orgName: "SmileCo", currentSections: {} }).find((i) => i.key === "headline")!;
  assert.match(h.suggested, /CEO @ SmileCo/);
});

// ───────────── experience ─────────────
test("experience text is split into one entry per role / project", () => {
  const entries = splitExperience(EXPERIENCE);
  assert.equal(entries.length, 4);
  assert.match(entries[0].text, /^CodeAlpha\nFull Stack Development Intern\nJuly 2026/);
  assert.match(entries[1].text, /FYP Shopsie App/);
  assert.match(entries[1].text, /React Native mobile app/); // continues after the page marker
  assert.ok(!entries.some((e) => /1 of 2/.test(e.text)));
  assert.ok(!entries.some((e) => /^1 year 7 months$/m.test(e.text)));
  assert.match(entries[2].text, /^Web Development Project\nJanuary 2025/);
  assert.match(entries[3].text, /^freelancing\nDevelopment Specialist\n2023 - 2024/);
});
test("a software-only experience has nothing related to a dental business", () => {
  assert.equal(relevantExperience(EXPERIENCE, biz).entries.length, 0);
});
test("only roles related to the business keywords are kept", () => {
  const text = `${EXPERIENCE}
Smile Dental Clinic
Dental Assistant
March 2022 - June 2023 (1 year 3 months)
● Assisted dentists with braces fittings and prepared products for patients.
● Managed supplies for the clinic.`;
  const { entries, text: kept } = relevantExperience(text, biz);
  assert.equal(entries.length, 1);
  assert.match(kept, /Smile Dental Clinic/);
  assert.match(kept, /braces fittings/);
  assert.ok(!/CodeAlpha|React|Firebase/.test(kept));
});
test("generic words alone ('products', 'team', 'development') never make a role related", () => {
  assert.equal(relatesToKeywords("Product development team building products and services", biz), false);
  assert.equal(relatesToKeywords("Worked with dentists on a product launch", biz), false); // "dentists" is not "dentistry"/"dental"
  assert.equal(relatesToKeywords("Dental hygiene training", biz), true);
  assert.equal(relatesToKeywords("Healthcare analyst", biz), true);
  assert.equal(relatesToKeywords("Fitted braces for patients", biz), true);
  assert.equal(relatesToKeywords("Production engineer", biz), false);
});
test("no business details: nothing is discarded", () => {
  assert.equal(relevantExperience(EXPERIENCE, getBusinessProfile({})).entries.length, 4);
});
test("template experience: related roles are kept and tidied, with no 'Previous Experience', no brackets, no invented roles", () => {
  const text = `Smile Dental Clinic\nDental Assistant\nMarch 2022 - June 2023\n- Assisted dentists with braces.\n${EXPERIENCE}`;
  const exp = buildSuggestionsForNiche("Dental products", "clinics", {
    services: dental.services, industry: dental.industry, targetIndustries: dental.targetIndustries, orgName: "SmileCo", currentSections: { experience: text },
  }).find((i) => i.key === "experience")!;
  assert.match(exp.suggested, /Smile Dental Clinic/);
  assert.match(exp.suggested, /• Assisted dentists with braces\./);
  assert.ok(!/previous experience|CodeAlpha|React|Shopsie|freelanc|\[|\]/i.test(exp.suggested), exp.suggested);
});
test("template experience: when nothing relates, one current-role entry from the business, no dates, no brackets", () => {
  const exp = buildSuggestionsForNiche("Dental products and braces", "clinics and hospitals", {
    services: dental.services, industry: dental.industry, targetIndustries: dental.targetIndustries, roleTitle: "Founder", orgName: "SmileCo", description: dental.description,
    currentSections: { experience: EXPERIENCE },
  }).find((i) => i.key === "experience")!;
  assert.ok(!/CodeAlpha|React|Shopsie|freelanc|previous experience|\[|\]|Present/i.test(exp.suggested), exp.suggested);
  assert.match(exp.suggested, /^Founder, SmileCo\n• Provide Dental products and braces for clinics and hospitals\./);
  assert.equal(exp.current, EXPERIENCE); // what is on LinkedIn today is still shown on the left
});
test("the 'Previous Experience' heading is dropped", () => {
  assert.equal(dropExperienceHeadings("Role A\n\nPrevious Experience\nRole B"), "Role A\n\nRole B");
  assert.equal(dropExperienceHeadings("Previous experience:\nRole B"), "Role B");
  assert.equal(dropExperienceHeadings("Role A"), "Role A");
});
test("the About suggestion keeps the person's background only when it fits the field, and has no placeholder", () => {
  const mk = (about: string) =>
    buildSuggestionsForNiche("Dental products", "clinics", { services: dental.services, industry: "Healthcare", currentSections: { about } }).find((i) => i.key === "about")!.suggested;
  assert.ok(!/React/.test(mk("I build React apps with Firebase.")));
  assert.match(mk("I supply dental braces to clinics."), /Background:/);
  assert.match(mk("x"), /Want to talk\? Send me a message/);
});
