/**
 * Run with:  npm run test:opportunities   (tsx src/modules/opportunities/opportunities.test.ts)
 * Covers keyword matching, scoring, every filter (type, date, minimum match, any/all), the 20-result cap and ordering.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { buildExcerpt, keywordFit, matchesKeywords, scoreOpportunity, stripHtml, termMatch, wordForms } from "./opportunities.scoring";
import { MAX_RESULTS, buildWebQuery, inferOpportunityType, selectOpportunities, startingKeywords, tavilyRange, type CandidateLike } from "./opportunities.logic";

const NOW = Date.UTC(2026, 10, 27, 12, 0, 0);
const hoursAgo = (h: number) => new Date(NOW - h * 3_600_000);
const daysAgo = (d: number) => hoursAgo(d * 24);

let n = 0;
const job = (over: Partial<CandidateLike> & { title: string }): CandidateLike => ({
  company: `Company ${++n}`,
  postedAt: hoursAgo(2),
  description: "A role description that is long enough to look like a real posting. ".repeat(6),
  fallbackSignals: "",
  budget: null,
  url: `https://example.com/job/${n}`,
  ...over,
});
const base = { matchMode: "any" as const, types: ["client_project", "job_posting", "freelance"] as const, minRelevance: 0, postedWithin: "any" as const, now: NOW };
const run = (c: CandidateLike[], o: Partial<Parameters<typeof selectOpportunities>[1]> & { keywords: string[] }) =>
  selectOpportunities(c, { ...base, types: [...base.types], ...o });

// ───────────── keyword matching: whole words only ─────────────
test("a keyword is never found inside another word", () => {
  assert.equal(termMatch("ai", "Maintain the aim of air", "email aid fail"), 0);
  assert.equal(termMatch("product", "Production Engineer", "productive productivity"), 0);
  assert.equal(termMatch("car", "Card Specialist", "care carer cargo"), 0);
  assert.equal(termMatch("java", "JavaScript Developer", ""), 0);
  assert.equal(termMatch("sales", "Salesforce Admin", ""), 0);
  assert.equal(termMatch("brace", "Bracelet designer", ""), 0);
});
test("a keyword is found as a whole word, case and accents ignored", () => {
  assert.ok(termMatch("ai", "AI Engineer", "") >= 0.9);
  assert.ok(termMatch("DENTISTRY", "Head of dentistry", "") >= 0.9);
  assert.ok(termMatch("cafe", "Café manager", "") >= 0.9);
  assert.ok(termMatch("c++", "Senior C++ Developer", "") >= 0.9);
  assert.equal(termMatch("c", "C++ Developer", ""), 0); // "C" is not "C++"
  assert.ok(termMatch("node.js", "Node.js Developer", "") >= 0.9);
});
test("singular and plural are the same keyword, nothing more", () => {
  assert.ok(termMatch("Products", "Senior Product Manager", "") >= 0.9);
  assert.ok(termMatch("patient", "Patients coordinator", "") >= 0.9);
  assert.ok(termMatch("agencies", "Agency recruiter", "") >= 0.9);
  assert.ok(termMatch("braces", "Orthodontic brace fitter", "") >= 0.9);
  assert.equal(termMatch("news", "New hire", ""), 0);
  assert.ok(wordForms("news").length === 1);
});
test("multi-word keywords need the whole phrase, or every word in the title", () => {
  assert.ok(termMatch("dental assistant", "Dental Assistant", "") >= 0.9);
  assert.ok(termMatch("dental assistant", "Assistant, Dental", "") >= 0.8);
  assert.ok(termMatch("dental assistant", "Receptionist", "we need a dental assistant for our clinic") >= 0.5);
  assert.equal(termMatch("dental assistant", "Receptionist", "dental clinic. Assistant to the manager"), 0); // words not together
  assert.ok(termMatch("research and development", "R&D", "Research & Development team") >= 0.5);
  assert.ok(termMatch("front end", "Front-End Developer", "") >= 0.9);
});
test("a keyword only in the description is a weaker match than one in the title", () => {
  const title = termMatch("dentistry", "Dentistry Manager", "");
  const body1 = termMatch("dentistry", "Manager", "work in dentistry");
  const body4 = termMatch("dentistry", "Manager", "dentistry dentistry dentistry dentistry");
  assert.ok(title > body4 && body4 > body1 && body1 >= 0.5);
});
test("a keyword that is not there scores zero", () => {
  assert.equal(termMatch("dentistry", "Software Engineer", "we write typescript"), 0);
  assert.equal(termMatch("", "anything", "anything"), 0);
  assert.equal(termMatch("   ", "anything", "anything"), 0);
});

// ───────────── any / all ─────────────
test("any: one keyword is enough. all: every keyword is needed", () => {
  const t = "Dental Hygienist";
  const b = "Work with patients in a busy clinic.";
  assert.equal(matchesKeywords(["dental", "braces"], t, b, "any"), true);
  assert.equal(matchesKeywords(["dental", "braces"], t, b, "all"), false);
  assert.equal(matchesKeywords(["dental", "patients"], t, b, "all"), true);
  assert.equal(matchesKeywords(["braces", "implants"], t, b, "any"), false);
  assert.equal(matchesKeywords([], t, b, "any"), false);
  assert.equal(matchesKeywords(["  ", ""], t, b, "any"), false);
});
test("more matching keywords always fit better", () => {
  const kws = ["healthcare", "products", "dentistry", "braces", "patients"];
  const one = keywordFit(kws, "Product Manager", "fintech compliance").fit;
  const three = keywordFit(kws, "Dentistry Products Manager", "patients and braces").fit;
  assert.ok(three > one);
});

// ───────────── scoring ─────────────
test("score: 1–99, never zero for a match, zero when nothing matches", () => {
  const s = (title: string, body: string, kws: string[], posted: Date | null = hoursAgo(1)) => scoreOpportunity({ title, body, keywords: kws, postedAt: posted, hasBudget: true, now: NOW }).score;
  assert.equal(s("Chef", "cooking", ["dentistry"]), 0);
  assert.ok(s("Dentistry lead", "dentistry ".repeat(300), ["dentistry"]) <= 99);
  assert.ok(s("Manager", "dentistry", ["dentistry"], daysAgo(29)) >= 1);
});
test("score: title > description, fresh > old, more keywords > fewer", () => {
  const sc = (title: string, body: string, kws: string[], posted: Date) => scoreOpportunity({ title, body, keywords: kws, postedAt: posted, hasBudget: false, now: NOW }).score;
  const long = "word ".repeat(300);
  assert.ok(sc("Dentistry Manager", long, ["dentistry"], hoursAgo(1)) > sc("Manager", `${long} dentistry`, ["dentistry"], hoursAgo(1)));
  assert.ok(sc("Dentistry Manager", long, ["dentistry"], hoursAgo(1)) > sc("Dentistry Manager", long, ["dentistry"], daysAgo(25)));
  assert.ok(sc("Dentistry Braces Manager", long, ["dentistry", "braces"], hoursAgo(1)) > sc("Dentistry Manager", long, ["dentistry", "braces"], hoursAgo(1)));
});
test("scores are not all the same (no 99 for everything)", () => {
  const kws = ["dentistry", "braces", "patients"];
  const titles = ["Dentistry Braces Lead", "Dentistry Lead", "Lead", "Orthodontic Lead"];
  const bodies = ["braces patients", "patients", "dentistry once", "braces"];
  const scores = titles.map((t, i) => scoreOpportunity({ title: t, body: bodies[i], keywords: kws, postedAt: daysAgo(i * 5), hasBudget: false, now: NOW }).score);
  assert.ok(new Set(scores).size >= 3, `scores: ${scores}`);
});

// ───────────── type ─────────────
test("type is decided by the portal's type and the title, not by words in the description", () => {
  const longProject = "You will work on a project with a contract partner and ship a project plan. ".repeat(5);
  assert.equal(inferOpportunityType("Product Manager", longProject), "job_posting");
  assert.equal(inferOpportunityType("Dentist", "full-time gig-free role, part-time options are not offered. Gigabit internet."), "job_posting");
  assert.equal(inferOpportunityType("Web Designer", "", "contract"), "client_project");
  assert.equal(inferOpportunityType("Web Designer (Freelance)", ""), "freelance");
  assert.equal(inferOpportunityType("Dental Nurse", "", "Teilzeit"), "freelance");
  assert.equal(inferOpportunityType("Dental Nurse", "", "full_time"), "job_posting");
  assert.equal(inferOpportunityType("IT Consultant", ""), "client_project");
  assert.equal(inferOpportunityType("Clinic IT", "This is a freelance role for one clinic."), "freelance");
  assert.equal(inferOpportunityType("Clinic IT", "Request for Proposal: patient app"), "client_project");
  assert.equal(inferOpportunityType("Contractual Law Officer", ""), "job_posting"); // "contractual" is not "contract"
});
test("type filter keeps only chosen types", () => {
  const c = [job({ title: "Dentist", employmentType: "full_time" }), job({ title: "Dentist freelance" }), job({ title: "Dentist consultant" })];
  const only = (t: any[]) => run(c, { keywords: ["dentist"], types: t }).items.map((i) => i.type);
  assert.deepEqual(only(["job_posting"]), ["job_posting"]);
  assert.deepEqual(only(["freelance"]), ["freelance"]);
  assert.deepEqual(only(["client_project"]), ["client_project"]);
  assert.equal(only(["freelance", "client_project"]).length, 2);
  assert.equal(only([]).length, 0);
});
test("a source's own type wins (Tavily results are client projects)", () => {
  const r = run([job({ title: "Dentist", type: "client_project" })], { keywords: ["dentist"], types: ["job_posting"] });
  assert.equal(r.items.length, 0);
});

// ───────────── posted within ─────────────
test("posted within: 24h / 7d / 30d / any", () => {
  const c = [job({ title: "Dentist A", postedAt: hoursAgo(3) }), job({ title: "Dentist B", postedAt: daysAgo(3) }), job({ title: "Dentist C", postedAt: daysAgo(20) }), job({ title: "Dentist D", postedAt: daysAgo(90) })];
  const titles = (w: any) => run(c, { keywords: ["dentist"], postedWithin: w }).items.map((i) => i.title).sort();
  assert.deepEqual(titles("24h"), ["Dentist A"]);
  assert.deepEqual(titles("7d"), ["Dentist A", "Dentist B"]);
  assert.deepEqual(titles("30d"), ["Dentist A", "Dentist B", "Dentist C"]);
  assert.deepEqual(titles("any"), ["Dentist A", "Dentist B", "Dentist C", "Dentist D"]);
});
test("posted within: exactly on the edge is inside, one minute past is outside", () => {
  const c = [job({ title: "Dentist edge", postedAt: new Date(NOW - 24 * 3_600_000) }), job({ title: "Dentist past", postedAt: new Date(NOW - 24 * 3_600_000 - 60_000) })];
  assert.deepEqual(run(c, { keywords: ["dentist"], postedWithin: "24h" }).items.map((i) => i.title), ["Dentist edge"]);
});
test("posted within: undated postings never pass a time window unless the source was limited to it", () => {
  const undated = job({ title: "Dentist undated", postedAt: null });
  const checked = job({ title: "Dentist web", postedAt: null, windowChecked: true });
  assert.equal(run([undated], { keywords: ["dentist"], postedWithin: "7d" }).items.length, 0);
  assert.equal(run([undated], { keywords: ["dentist"], postedWithin: "any" }).items.length, 1);
  assert.equal(run([checked], { keywords: ["dentist"], postedWithin: "7d" }).items.length, 1);
});
test("posted within: dates in the future are clamped (small) or dropped (large)", () => {
  const small = job({ title: "Dentist soon", postedAt: new Date(NOW + 2 * 3_600_000) });
  const far = job({ title: "Dentist far", postedAt: new Date(NOW + 5 * 24 * 3_600_000) });
  const bad = job({ title: "Dentist invalid", postedAt: new Date("nonsense") });
  const r = run([small, far, bad], { keywords: ["dentist"], postedWithin: "24h" });
  assert.deepEqual(r.items.map((i) => i.title), ["Dentist soon"]);
  assert.ok(r.items[0].postedAt.getTime() <= NOW);
});
test("tavily range follows the window", () => {
  assert.equal(tavilyRange("24h"), "day");
  assert.equal(tavilyRange("7d"), "week");
  assert.equal(tavilyRange("30d"), "month");
  assert.equal(tavilyRange("any"), undefined);
});

// ───────────── keywords through the whole pipeline ─────────────
test("only postings that contain a keyword are shown", () => {
  const c = [
    job({ title: "Orthodontic Braces Specialist" }),
    job({ title: "Senior Product Manager KYC", description: "Regulatory landscape. Production systems. Productive teams. ".repeat(10) }),
    job({ title: "Backend Engineer", description: "We build APIs. ".repeat(20) }),
    job({ title: "Receptionist", description: "Welcome patients to our dental clinic. ".repeat(8) }),
  ];
  const r = run(c, { keywords: ["braces", "patients"] }).items.map((i) => i.title).sort();
  assert.deepEqual(r, ["Orthodontic Braces Specialist", "Receptionist"]);
});
test("generic keyword 'Products' does not pull in 'production' or 'productive'", () => {
  const c = [job({ title: "Production Engineer", description: "Productive production. ".repeat(20) })];
  assert.equal(run(c, { keywords: ["Products"] }).items.length, 0);
});
test("tags from the portal count as part of the description", () => {
  const c = [job({ title: "Specialist", description: "plain text", tags: ["Healthcare"] })];
  assert.equal(run(c, { keywords: ["healthcare"] }).items.length, 1);
});
test("all mode requires every keyword", () => {
  const c = [job({ title: "Dentistry Braces Lead" }), job({ title: "Dentistry Lead" })];
  assert.equal(run(c, { keywords: ["dentistry", "braces"], matchMode: "all" }).items.length, 1);
  assert.equal(run(c, { keywords: ["dentistry", "braces"], matchMode: "any" }).items.length, 2);
});

// ───────────── minimum match ─────────────
test("minimum match removes lower scores, 0 keeps every real match, 100 keeps nothing", () => {
  const kws = ["dentistry", "braces", "patients"];
  const c = [
    job({ title: "Dentistry Braces Patients Lead", description: "dentistry braces patients ".repeat(40) }),
    job({ title: "Lead", description: "some patients ".repeat(5), postedAt: daysAgo(25) }),
  ];
  const all = run(c, { keywords: kws, minRelevance: 0 });
  assert.equal(all.items.length, 2);
  const [hi, lo] = all.items;
  assert.ok(hi.relevance > lo.relevance);
  assert.equal(run(c, { keywords: kws, minRelevance: hi.relevance }).items.length, 1);
  assert.equal(run(c, { keywords: kws, minRelevance: lo.relevance }).items.length, 2);
  assert.equal(run(c, { keywords: kws, minRelevance: lo.relevance + 1 }).items.length, 1);
  assert.equal(run(c, { keywords: kws, minRelevance: 100 }).items.length, 0);
  for (const i of all.items) assert.ok(i.relevance >= 1 && i.relevance <= 99);
});

// ───────────── limit, order, duplicates, dismissed ─────────────
test("never more than 20 results, best first, with the true total reported", () => {
  const c = Array.from({ length: 57 }, (_, i) => job({ title: i % 2 ? `Dentist role ${i}` : `Role ${i}`, description: i % 2 ? "x ".repeat(100) : `dentist ${"x ".repeat(100)}`, postedAt: hoursAgo(i + 1) }));
  const r = run(c, { keywords: ["dentist"] });
  assert.equal(r.items.length, MAX_RESULTS);
  assert.equal(r.totalMatches, 57);
  for (let i = 1; i < r.items.length; i++) assert.ok(r.items[i - 1].relevance >= r.items[i].relevance);
  // every title-match comes before any description-only match
  assert.ok(r.items.every((i) => /Dentist role/.test(i.title)));
  assert.equal(run(c, { keywords: ["dentist"], limit: 500 }).items.length, MAX_RESULTS);
  assert.equal(run(c, { keywords: ["dentist"], limit: 5 }).items.length, 5);
});
test("equal scores are ordered newest first, then by title (stable)", () => {
  const a = job({ title: "Dentist B", postedAt: hoursAgo(5) });
  const b = job({ title: "Dentist A", postedAt: hoursAgo(5) });
  const c = job({ title: "Dentist C", postedAt: hoursAgo(5) });
  assert.deepEqual(run([a, b, c], { keywords: ["dentist"] }).items.map((i) => i.title), ["Dentist A", "Dentist B", "Dentist C"]);
});
test("the same posting is listed once (same url, or same title and company)", () => {
  const a = job({ title: "Dentist", company: "Smile Ltd", url: "https://x.com/a?utm=1" });
  const b = job({ title: "Dentist", company: "SMILE LTD", url: "https://x.com/b" });
  const c = job({ title: "Orthodontist Dentist", company: "Other", url: "https://x.com/a/#top" });
  const r = run([a, b, c], { keywords: ["dentist"] });
  assert.equal(r.items.length, 1);
});
test("dismissed postings are not brought back, and do not use up a slot of the top 20", () => {
  const c = Array.from({ length: 25 }, (_, i) => job({ title: `Dentist ${i}`, company: `Clinic ${i}`, postedAt: hoursAgo(i + 1) }));
  const excluded = new Set([`dentist 0|clinic 0`, `url:${c[1].url.toLowerCase()}`]);
  const r = run(c, { keywords: ["dentist"], excluded });
  assert.equal(r.items.length, 20);
  assert.ok(!r.items.some((i) => i.title === "Dentist 0" || i.title === "Dentist 1"));
  assert.equal(r.totalMatches, 23);
});
test("no keywords means nothing is returned", () => {
  assert.equal(run([job({ title: "Dentist" })], { keywords: [] }).items.length, 0);
  assert.equal(run([job({ title: "Dentist" })], { keywords: [" "] }).items.length, 0);
});
test("all filters together", () => {
  const c = [
    job({ title: "Dentistry Freelance Designer", postedAt: hoursAgo(5) }), // ok
    job({ title: "Dentistry Designer", postedAt: hoursAgo(5) }), // wrong type
    job({ title: "Dentistry Freelance Writer", postedAt: daysAgo(10) }), // too old
    job({ title: "Freelance Chef", postedAt: hoursAgo(5) }), // no keyword
  ];
  const r = run(c, { keywords: ["dentistry"], types: ["freelance"], postedWithin: "7d", minRelevance: 50 });
  assert.deepEqual(r.items.map((i) => i.title), ["Dentistry Freelance Designer"]);
});

// ───────────── signals text, html, web query, starting keywords ─────────────
test("excerpt starts at the real matched keyword, not inside another word", () => {
  const text = `${"Intro words here. ".repeat(30)}We treat patients with braces every day. ${"More text. ".repeat(30)}`;
  const e = buildExcerpt(text, ["braces"]);
  assert.ok(e.includes("braces"));
  const tricky = `${"We maintain things. ".repeat(40)}The real AI work starts here and goes on for a while. ${"filler ".repeat(40)}`;
  assert.ok(buildExcerpt(tricky, ["ai"]).includes("real AI work"));
  assert.equal(buildExcerpt("short text", ["x"]), "short text");
});
test("html and escaped html become plain text", () => {
  assert.equal(stripHtml("<p>Hello&nbsp;<b>world</b></p>"), "Hello world");
  assert.equal(stripHtml("&lt;div class=&quot;x&quot;&gt;Dentist&lt;/div&gt;"), "Dentist");
});
test("web search query uses quoted keywords joined with OR", () => {
  const q = buildWebQuery(["Dentistry", "dental products", "a", "b", "c"]);
  assert.ok(q.startsWith('("Dentistry" OR "dental products" OR "a" OR "b")'));
  assert.ok(!q.includes('"c"'));
});
test("starting keywords drop generic words when better ones exist", () => {
  assert.deepEqual(startingKeywords(["healthcare", "Products", "Dentistry", "Braces", "Patients"]), ["healthcare", "Dentistry", "Braces", "Patients"]);
  assert.deepEqual(startingKeywords(["Products", "Services"]), ["Products", "Services"]);
  assert.equal(startingKeywords(Array.from({ length: 12 }, (_, i) => `kw${i}`)).length, 8);
});
