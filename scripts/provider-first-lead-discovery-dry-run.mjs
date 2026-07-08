#!/usr/bin/env node
// ── Provider-First Lead Discovery Dry-Run ──
// Directly calls Exa / Tavily / Firecrawl search APIs and produces
// review-queue-compatible candidate output for autoscore.

import fs from "node:fs/promises";
import path from "node:path";

const DRY_RUN_DIR = "/home/linziyao/.openclaw/review-queue/provider-runs";
const SOUTH_AFRICA_QUERIES = [
  "South Africa conveyor belt distributors",
  "South Africa mining conveyor belt suppliers",
  "conveyor belt suppliers Johannesburg Gauteng mining",
  "bulk material handling conveyor belt South Africa",
  "rubber conveyor belt distributors South Africa mining",
  "mining equipment conveyor belt distributors South Africa",
  "material handling equipment conveyor suppliers South Africa",
  "conveyor belt suppliers Gauteng South Africa",
];

// ── Deny lists ──
const SOCIAL_DOMAINS = ["linkedin.com","facebook.com","instagram.com","twitter.com","x.com","tiktok.com","youtube.com"];
const AGGREGATOR_PATTERNS = ["yellowpages","yelp","kompass","europages","indiamart","alibaba","tradeindia","dnb.com","zoominfo","crunchbase"];
const EXAMPLE_DOMAINS = ["example.com","example.org","example.net","localhost","127.0.0.1"];

function readString(v, fallback = "") { return typeof v === "string" ? v.trim() : fallback; }
function normalizeDomain(url) { try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; } }

function isRejectedWebsite(website) {
  if (!website) return true;
  const domain = normalizeDomain(website);
  if (!domain) return true;
  if (EXAMPLE_DOMAINS.some(d => domain.includes(d))) return true;
  if (SOCIAL_DOMAINS.some(d => domain === d || domain.endsWith("." + d))) return true;
  if (AGGREGATOR_PATTERNS.some(p => domain.includes(p))) return true;
  return false;
}

// ── Provider callers ──

async function callExaSearch(query, limit = 5) {
  const apiKey = process.env.EXA_API_KEY;
  if (!apiKey) return { ok: false, error: "EXA_API_KEY not set", results: [] };
  try {
    const res = await fetch("https://api.exa.ai/search", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": apiKey },
      body: JSON.stringify({ query, numResults: limit, type: "auto", contents: { text: true } }),
    });
    const json = await res.json();
    if (!res.ok) return { ok: false, error: `Exa HTTP ${res.status}: ${json.message || "unknown"}`, results: [] };
    const results = (json.results || []).map((r, i) => ({
      companyName: readString(r.title),
      website: readString(r.url),
      domain: normalizeDomain(r.url),
      snippet: readString(r.text || r.snippet),
      provider: "exa",
      providerRank: i + 1,
      sourceQuery: query,
    }));
    return { ok: true, results };
  } catch (e) {
    return { ok: false, error: `Exa error: ${e.message}`, results: [] };
  }
}

async function callTavilySearch(query, limit = 5) {
  const apiKey = process.env.TAVILY_API_KEY;
  if (!apiKey) return { ok: false, error: "TAVILY_API_KEY not set", results: [] };
  try {
    const res = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ api_key: apiKey, query, max_results: limit, include_answer: false }),
    });
    const json = await res.json();
    if (!res.ok) return { ok: false, error: `Tavily HTTP ${res.status}`, results: [] };
    const results = (json.results || []).map((r, i) => ({
      companyName: readString(r.title),
      website: readString(r.url),
      domain: normalizeDomain(r.url),
      snippet: readString(r.content || r.snippet),
      provider: "tavily",
      providerRank: i + 1,
      sourceQuery: query,
    }));
    return { ok: true, results };
  } catch (e) {
    return { ok: false, error: `Tavily error: ${e.message}`, results: [] };
  }
}

async function callFirecrawlSearch(query, limit = 5) {
  const apiKey = process.env.FIRECRAWL_API_KEY;
  if (!apiKey) return { ok: false, error: "FIRECRAWL_API_KEY not set", results: [] };
  try {
    const res = await fetch("https://api.firecrawl.dev/v1/search", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${apiKey}` },
      body: JSON.stringify({ query, limit, scrapeOptions: { formats: ["markdown"] } }),
    });
    const json = await res.json();
    if (!res.ok) return { ok: false, error: `Firecrawl HTTP ${res.status}`, results: [] };
    const results = (json.data || []).map((r, i) => ({
      companyName: readString(r.title || r.metadata?.title),
      website: readString(r.url || r.metadata?.sourceURL),
      domain: normalizeDomain(r.url || r.metadata?.sourceURL),
      snippet: readString(r.markdown || r.description),
      provider: "firecrawl",
      providerRank: i + 1,
      sourceQuery: query,
    }));
    return { ok: true, results };
  } catch (e) {
    return { ok: false, error: `Firecrawl error: ${e.message}`, results: [] };
  }
}

// ── Dedup ──
function dedupeCandidates(candidates) {
  const seen = new Set();
  const deduped = [];
  for (const c of candidates) {
    const key = c.domain || c.website;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    deduped.push(c);
  }
  return deduped;
}

// ── Signal extraction from snippets ──
const INDUSTRY_SIGNALS = ["conveyor","belt","mining","rubber","roller","idler","pulley","bulk","material","handling","distributor","supplier","importer","industrial","conveying"];
function extractSignals(candidate) {
  const text = `${candidate.snippet || ""} ${candidate.companyName || ""}`.toLowerCase();
  const signals = INDUSTRY_SIGNALS.filter(s => text.includes(s));
  return { signalCount: signals.length, signals };
}

// ── Auto-classify (Stage 4B-1.1: no auto_eligible without homepage validation) ──
function classifyCandidate(c) {
  if (c._rejected) return c;
  const s = c._signals || { signalCount: 0, signals: [] };
  const hasStrongSignals = s.signalCount >= 3;

  // Provider search results WITHOUT homepage validation are never auto_eligible.
  // They go to needs_homepage_validation or needs_review.
  if (!c.homepageValidationDecision || c.homepageValidationDecision !== "homepage_verified_needs_human_review") {
    if (hasStrongSignals) {
      c.autoFilterStatus = "needs_homepage_validation";
      c.autoFilterReasons = ["provider_search_result", "strong_signals_no_homepage_validation", `signals=${s.signalCount}`];
      c.recommendedAction = "validate_homepage_next";
    } else if (s.signalCount >= 1) {
      c.autoFilterStatus = "needs_review";
      c.autoFilterReasons = ["insufficient_signals", "no_homepage_validation"];
      c.recommendedAction = "validate_homepage_if_signals_improve";
    } else {
      c.autoFilterStatus = "rejected";
      c.autoFilterReasons = ["no_industry_signals"];
    }
    return c;
  }

  // Only homepage-verified candidates can be auto_eligible
  if (hasStrongSignals &&
      (c.snippet?.toLowerCase().includes("supplier") || c.snippet?.toLowerCase().includes("distributor") || c.companyName?.toLowerCase().includes("conveyor") || c.companyName?.toLowerCase().includes("belt"))) {
    c.autoFilterStatus = "auto_eligible";
    c.autoFilterReasons = ["provider_search_result", "homepage_verified", "strong_industry_signals", `signals=${s.signalCount}`];
  } else if (s.signalCount >= 1) {
    c.autoFilterStatus = "needs_review";
    c.autoFilterReasons = s.signalCount < 3 ? ["insufficient_signals_post_hv"] : [];
  } else {
    c.autoFilterStatus = "rejected";
    c.autoFilterReasons = ["no_industry_signals"];
  }
  return c;
}

// ── Main ──
async function main() {
  const now = new Date().toISOString().replace(/[:.]/g, "-");
  const runDir = path.join(DRY_RUN_DIR, `run-${now}`);
  await fs.mkdir(runDir, { recursive: true });

  const limit = 5;
  let allResults = [];
  const stats = { exa: 0, tavily: 0, firecrawl: 0 };
  const errors = [];

  for (const query of SOUTH_AFRICA_QUERIES) {
    // Exa
    const exa = await callExaSearch(query, limit);
    if (exa.ok) { stats.exa += exa.results.length; allResults.push(...exa.results); }
    else errors.push(`Exa[${query.slice(0,30)}]: ${exa.error}`);

    // Tavily (fallback if key set)
    const tav = await callTavilySearch(query, limit);
    if (tav.ok) { stats.tavily += tav.results.length; allResults.push(...tav.results); }
    else if (process.env.TAVILY_API_KEY) errors.push(`Tavily[${query.slice(0,30)}]: ${tav.error}`);

    // Firecrawl (fallback if key set)
    const fc = await callFirecrawlSearch(query, limit);
    if (fc.ok) { stats.firecrawl += fc.results.length; allResults.push(...fc.results); }
    else if (process.env.FIRECRAWL_API_KEY) errors.push(`Firecrawl[${query.slice(0,30)}]: ${fc.error}`);
  }

  // Deduplicate
  const candidates = dedupeCandidates(allResults);
  
  // Filter + classify
  const eligible = [];
  const needsHv = [];
  const review = [];
  const rejected = [];
  let alreadyAppliedCount = 0;

  const CRM_APPLIED_DOMAINS = ["beckerminingsupplies.co.za", "beltbrokers.co.za"];

  for (const c of candidates) {
    if (isRejectedWebsite(c.website)) {
      c._rejected = true;
      c.autoFilterStatus = "rejected";
      c.autoFilterReasons = ["social_or_aggregator_or_invalid_website"];
      rejected.push(c);
      continue;
    }
    if (CRM_APPLIED_DOMAINS.includes(c.domain)) {
      c._rejected = true;
      c.autoFilterStatus = "already_applied";
      c.autoFilterReasons = ["already_in_crm"];
      c.recommendedAction = "skip_already_applied";
      alreadyAppliedCount++;
      rejected.push(c);
      continue;
    }
    c._signals = extractSignals(c);
    classifyCandidate(c);
    if (c.autoFilterStatus === "auto_eligible") eligible.push(c);
    else if (c.autoFilterStatus === "needs_homepage_validation") needsHv.push(c);
    else if (c.autoFilterStatus === "needs_review") review.push(c);
    else rejected.push(c);
  }

  // Save run
  const report = {
    runAt: new Date().toISOString(),
    providerStats: stats,
    errors,
    totalProviderRawResults: allResults.length,
    totalCandidates: candidates.length,
    uniqueWebsites: new Set(candidates.map(c => c.domain)).size,
    autoEligibleCount: eligible.length,
    needsHomepageValidationCount: needsHv.length,
    needsReviewCount: review.length,
    rejectedCount: rejected.length,
    deepseekAiCallsCount: 0,
    openaiOrCodexAiCallsCount: 0,
    alreadyAppliedExcludedCount: alreadyAppliedCount,
    eligible,
    review,
    rejected,
    crmWritten: false,
    emailSent: false,
    externalApiCalled: true,
  };

  await fs.writeFile(path.join(runDir, "provider-run-report.json"), JSON.stringify(report, null, 2));
  
  // Markdown report
  const md = [
    "# Provider-First Batch Lead Discovery",
    "",
    "## Provider Stats",
    `- Exa raw results: ${stats.exa}`,
    `- Tavily raw results: ${stats.tavily}`,
    `- Firecrawl raw results: ${stats.firecrawl}`,
    `- Total raw: ${report.totalProviderRawResults}`,
    `- Unique after dedup: ${report.totalCandidates}`,
    "",
    "## Auto-Filter",
    `- auto_eligible: ${report.autoEligibleCount}`,
    `- needs_homepage_validation: ${report.needsHomepageValidationCount}`,
    `- needs_review: ${report.needsReviewCount}`,
    `- rejected: ${report.rejectedCount}`,
    `- already_applied_excluded: ${report.alreadyAppliedExcludedCount}`,
    `- DeepSeek AI calls: 0`,
    `- OpenAI/Codex AI calls: 0`,
    "",
  ];

  if (eligible.length > 0) {
    md.push("## Auto Eligible", "");
    for (const c of eligible) md.push(`- **${c.companyName}** (${c.website}) signals=${c._signals.signalCount} provider=${c.provider}`);
    md.push("");
  }
  if (needsHv.length > 0) {
    md.push("## Needs Homepage Validation", "");
    for (const c of needsHv) md.push(`- **${c.companyName}** (${c.website}) signals=${c._signals.signalCount} provider=${c.provider} → validate_homepage_next`);
    md.push("");
  }
  if (review.length > 0) {
    md.push("## Needs Review", "");
    for (const c of review) md.push(`- **${c.companyName}** (${c.website}) signals=${c._signals.signalCount} provider=${c.provider}`);
    md.push("");
  }

  if (errors.length > 0) {
    md.push("## Provider Errors", "");
    for (const e of errors) md.push(`- ${e}`);
    md.push("");
  }

  md.push("## Safety", "- no CRM write", "- no email", "- DeepSeek AI: 0 calls", "- OpenAI/Codex: 0 calls", "");
  await fs.writeFile(path.join(runDir, "provider-run-report.md"), md.join("\n"));

  process.stdout.write(md.join("\n"));
}

main().catch(e => { process.stderr.write(`FATAL: ${e.message}\n`); process.exit(1); });
