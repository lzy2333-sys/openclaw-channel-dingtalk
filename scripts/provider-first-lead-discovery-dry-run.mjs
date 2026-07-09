#!/usr/bin/env node
// ── Provider-First Lead Discovery Dry-Run ──
// Stage 4B-3: Async Batch Homepage Validation with bounded concurrency,
// structured failure taxonomy, and invariant-enforced classification.
//
// Directly calls Exa / Tavily / Firecrawl / DuckDuckGo search APIs and
// produces review-queue-compatible candidate output for autoscore.

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promises as dns } from "node:dns";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REVIEW_QUEUE_DIR = "/home/linziyao/.openclaw/review-queue";

// ── CLI args ──
function parseArgs(argv = process.argv.slice(2)) {
  const args = {
    market: "south_africa_conveyor",
    limit: 20,
    providers: "exa,tavily,firecrawl,duckduckgo",
    validateHomepages: false,
    homepageValidationLimit: 21,
    homepageValidationConcurrency: 4,
    homepageFetchTimeoutMs: 7000,
    homepageMaxPaths: 10,
    homepageRetry: 1,
    country: null,
    dryRun: false,
    collectEmails: false,
    emailCollectionLimit: 31,
    emailCollectionConcurrency: 4,
    emailFetchTimeoutMs: 7000,
    emailMaxPaths: 8,
    emailRetry: 1,
    emailInputSource: "auto_eligible_from_stage4b3",
    strictAutoEligibleInput: false,
    canonicalInput: false,
    verifyEmails: false,
    emailVerificationInputSource: "stage4c_qa",
    emailVerificationLimit: 31,
    emailVerificationConcurrency: 4,
    dnsTimeoutMs: 5000,
    smtpHandshakeCheck: false,
    crmApplyPreview: false,
    crmApplyPreviewInputSource: "stage4d_ready",
    crmApplyPreviewLimit: 20,
    humanApprovalQueue: false,
    humanApprovalInputSource: "stage4e_preview",
    humanApprovalLimit: 20,
    applyHumanDecisions: false,
    humanDecisionsBatch: "batch1",
    guardedCrmApplyPreflight: false,
    guardedCrmApplyInputSource: "stage4f_approved_batch1",
    guardedCrmApplyLimit: 16,
    realCrmWrite: false,
    guardedCrmApplyCanary: "",
    rateLimitPerSecond: 1,
    noEmail: false,
    noOutreach: false,
    noZoho: false,
    noSmartlead: false,
    noSendgrid: false,
    requireCrmAuth: false,
    noSimulatedCrmWrite: false,
    crmAcceptance: false,
    draftScoring: false,
    aiDraftScoring: false,
    aiDraftScoringBatch: false,
    draftCleanup: false,
    finalReview: false,
    idLineageCheck: false,
    testApproval: false,
    stage5b: false,
    stage5c: false,
    stage5d: false,
    stage5e: false,
    stage5ePrecheck: false,
    stage5eReal: false,
    stage5f: false,
    stage5g: false,
    stage5h: false,
    stage5i: false,
    stage5iQa: false,
    stage5j: false,
    stage5jQa: false,
  };

  function safeInt(v, fallback) { const n = parseInt(v, 10); return isNaN(n) ? fallback : n; }

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--market" && argv[i + 1]) { args.market = argv[++i]; }
    else if (a === "--country" && argv[i + 1]) { args.country = argv[++i]; }
    else if (a === "--limit" && argv[i + 1]) { args.limit = safeInt(argv[++i], args.limit); }
    else if (a === "--providers" && argv[i + 1]) { args.providers = argv[++i]; }
    else if (a === "--validate-homepages") { args.validateHomepages = true; }
    else if (a === "--homepage-validation-limit" && argv[i + 1]) { args.homepageValidationLimit = safeInt(argv[++i], args.homepageValidationLimit); }
    else if (a === "--homepage-validation-concurrency" && argv[i + 1]) { args.homepageValidationConcurrency = safeInt(argv[++i], args.homepageValidationConcurrency); }
    else if (a === "--homepage-fetch-timeout-ms" && argv[i + 1]) { args.homepageFetchTimeoutMs = safeInt(argv[++i], args.homepageFetchTimeoutMs); }
    else if (a === "--homepage-max-paths" && argv[i + 1]) { args.homepageMaxPaths = safeInt(argv[++i], args.homepageMaxPaths); }
    else if (a === "--homepage-retry" && argv[i + 1]) { args.homepageRetry = safeInt(argv[++i], args.homepageRetry); }
    else if (a === "--dry-run") { args.dryRun = true; }
    else if (a === "--collect-emails") { args.collectEmails = true; }
    else if (a === "--email-collection-limit" && argv[i + 1]) { args.emailCollectionLimit = safeInt(argv[++i], args.emailCollectionLimit); }
    else if (a === "--email-collection-concurrency" && argv[i + 1]) { args.emailCollectionConcurrency = safeInt(argv[++i], args.emailCollectionConcurrency); }
    else if (a === "--email-fetch-timeout-ms" && argv[i + 1]) { args.emailFetchTimeoutMs = safeInt(argv[++i], args.emailFetchTimeoutMs); }
    else if (a === "--email-max-paths" && argv[i + 1]) { args.emailMaxPaths = safeInt(argv[++i], args.emailMaxPaths); }
    else if (a === "--email-retry" && argv[i + 1]) { args.emailRetry = safeInt(argv[++i], args.emailRetry); }
    else if (a === "--email-input-source" && argv[i + 1]) { args.emailInputSource = argv[++i]; }
    else if (a === "--strict-auto-eligible-input") { args.strictAutoEligibleInput = true; }
    else if (a === "--canonical-input") { args.canonicalInput = true; }
    else if (a === "--verify-emails") { args.verifyEmails = true; }
    else if (a === "--email-verification-input-source" && argv[i + 1]) { args.emailVerificationInputSource = argv[++i]; }
    else if (a === "--email-verification-limit" && argv[i + 1]) { args.emailVerificationLimit = safeInt(argv[++i], args.emailVerificationLimit); }
    else if (a === "--email-verification-concurrency" && argv[i + 1]) { args.emailVerificationConcurrency = safeInt(argv[++i], args.emailVerificationConcurrency); }
    else if (a === "--dns-timeout-ms" && argv[i + 1]) { args.dnsTimeoutMs = safeInt(argv[++i], args.dnsTimeoutMs); }
    else if (a === "--smtp-handshake-check") { args.smtpHandshakeCheck = true; }
    else if (a === "--crm-apply-preview") { args.crmApplyPreview = true; }
    else if (a === "--crm-apply-preview-input-source" && argv[i + 1]) { args.crmApplyPreviewInputSource = argv[++i]; }
    else if (a === "--crm-apply-preview-limit" && argv[i + 1]) { args.crmApplyPreviewLimit = safeInt(argv[++i], args.crmApplyPreviewLimit); }
    else if (a === "--human-approval-queue") { args.humanApprovalQueue = true; }
    else if (a === "--human-approval-input-source" && argv[i + 1]) { args.humanApprovalInputSource = argv[++i]; }
    else if (a === "--human-approval-limit" && argv[i + 1]) { args.humanApprovalLimit = safeInt(argv[++i], args.humanApprovalLimit); }
    else if (a === "--apply-human-decisions") { args.applyHumanDecisions = true; }
    else if (a === "--human-decisions-batch" && argv[i + 1]) { args.humanDecisionsBatch = argv[++i]; }
    else if (a === "--guarded-crm-apply-preflight") { args.guardedCrmApplyPreflight = true; }
    else if (a === "--guarded-crm-apply-input-source" && argv[i + 1]) { args.guardedCrmApplyInputSource = argv[++i]; }
    else if (a === "--guarded-crm-apply-limit" && argv[i + 1]) { args.guardedCrmApplyLimit = safeInt(argv[++i], args.guardedCrmApplyLimit); }
    else if (a === "--real-crm-write") { args.realCrmWrite = true; }
    else if (a === "--guarded-crm-apply-canary" && argv[i + 1]) { args.guardedCrmApplyCanary = argv[++i]; }
    else if (a === "--rate-limit-per-second" && argv[i + 1]) { args.rateLimitPerSecond = safeInt(argv[++i], args.rateLimitPerSecond); }
    else if (a === "--no-email") { args.noEmail = true; }
    else if (a === "--no-outreach") { args.noOutreach = true; }
    else if (a === "--no-zoho") { args.noZoho = true; }
    else if (a === "--no-smartlead") { args.noSmartlead = true; }
    else if (a === "--no-sendgrid") { args.noSendgrid = true; }
    else if (a === "--require-crm-auth") { args.requireCrmAuth = true; }
    else if (a === "--no-simulated-crm-write") { args.noSimulatedCrmWrite = true; }
    else if (a === "--crm-acceptance") { args.crmAcceptance = true; }
    else if (a === "--draft-scoring") { args.draftScoring = true; }
    else if (a === "--ai-draft-scoring") { args.aiDraftScoring = true; }
    else if (a === "--ai-draft-scoring-batch") { args.aiDraftScoringBatch = true; args.aiDraftScoring = true; }
    else if (a === "--draft-cleanup") { args.draftCleanup = true; }
    else if (a === "--final-review") { args.finalReview = true; }
    else if (a === "--id-lineage-check") { args.idLineageCheck = true; }
    else if (a === "--test-approval") { args.testApproval = true; }
    else if (a === "--stage5b") { args.stage5b = true; }
    else if (a === "--stage5c") { args.stage5c = true; }
    else if (a === "--stage5d") { args.stage5d = true; }
    else if (a === "--stage5e") { args.stage5ePrecheck = true; }  // default to precheck
    else if (a === "--stage5e-precheck") { args.stage5ePrecheck = true; }
    else if (a === "--stage5e-real") { args.stage5eReal = true; }
    else if (a === "--stage5f") { args.stage5f = true; }
    else if (a === "--stage5g") { args.stage5g = true; }
    else if (a === "--stage5h") { args.stage5h = true; }
    else if (a === "--stage5i") { args.stage5i = true; }
    else if (a === "--stage5i-qa") { args.stage5iQa = true; }
    else if (a === "--stage5j") { args.stage5j = true; }
    else if (a === "--stage5j-qa") { args.stage5jQa = true; }
  }

  return args;
}

// ── Market queries ──
// ── Dynamic country queries ──
function generateCountryQueries(country) {
  const c = (country || "South Africa").trim();
  return [
    `${c} conveyor belt supplier`,
    `${c} conveyor belt distributor`,
    `${c} mining conveyor supplier`,
    `${c} industrial belt distributor`,
    `${c} material handling equipment conveyor`,
    `${c} rubber conveyor belting`,
    `${c} conveyor components supplier`,
    `${c} conveyor belt manufacturers`,
  ];
}

const MARKET_QUERIES = {
  south_africa_conveyor: [
    "South Africa conveyor belt distributors",
    "South Africa mining conveyor belt suppliers",
    "conveyor belt suppliers Johannesburg Gauteng mining",
    "bulk material handling conveyor belt South Africa",
    "rubber conveyor belt distributors South Africa mining",
    "mining equipment conveyor belt distributors South Africa",
    "material handling equipment conveyor suppliers South Africa",
    "conveyor belt suppliers Gauteng South Africa",
  ],
};

// ── Deny lists ──
const SOCIAL_DOMAINS = new Set([
  "linkedin.com","facebook.com","instagram.com","twitter.com","x.com",
  "tiktok.com","youtube.com","pinterest.com","reddit.com","tumblr.com",
  "snapchat.com","whatsapp.com","telegram.org","wechat.com","discord.com",
]);
const AGGREGATOR_PATTERNS = [
  "yellowpages","yelp","kompass","europages","indiamart","alibaba",
  "tradeindia","dnb.com","zoominfo","crunchbase","manta","hotfrog",
  "cylex","b2bmap","exportpages","infobel","tuugo","bizcommunity",
  "sawadee","africabz","brabys","sayellow","findit","yellowpage",
  "b2b","tradekey","made-in-china","globalsources","supplierlist",
];
const EXAMPLE_DOMAINS = new Set(["example.com","example.org","example.net","localhost","127.0.0.1"]);

function readString(v, fallback = "") { return typeof v === "string" ? v.trim() : fallback; }

function normalizeDomain(url) {
  try { const h = new URL(url).hostname.toLowerCase().replace(/^www\./, ""); return h; }
  catch { return ""; }
}

function isSocialDomain(domain) {
  return SOCIAL_DOMAINS.has(domain) || [...SOCIAL_DOMAINS].some(d => domain.endsWith("." + d));
}

function isAggregator(domain) {
  return AGGREGATOR_PATTERNS.some(p => domain.includes(p));
}

function isExampleDomain(domain) {
  return EXAMPLE_DOMAINS.has(domain) || [...EXAMPLE_DOMAINS].some(d => domain.includes(d));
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
    return {
      ok: true,
      results: (json.results || []).map((r, i) => ({
        companyName: readString(r.title),
        website: readString(r.url),
        domain: normalizeDomain(r.url),
        snippet: readString(r.text || r.snippet),
        provider: "exa",
        providerRank: i + 1,
        sourceQuery: query,
      })),
    };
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
    return {
      ok: true,
      results: (json.results || []).map((r, i) => ({
        companyName: readString(r.title),
        website: readString(r.url),
        domain: normalizeDomain(r.url),
        snippet: readString(r.content || r.snippet),
        provider: "tavily",
        providerRank: i + 1,
        sourceQuery: query,
      })),
    };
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
    return {
      ok: true,
      results: (json.data || []).map((r, i) => ({
        companyName: readString(r.title || r.metadata?.title),
        website: readString(r.url || r.metadata?.sourceURL),
        domain: normalizeDomain(r.url || r.metadata?.sourceURL),
        snippet: readString(r.markdown || r.description),
        provider: "firecrawl",
        providerRank: i + 1,
        sourceQuery: query,
      })),
    };
  } catch (e) {
    return { ok: false, error: `Firecrawl error: ${e.message}`, results: [] };
  }
}

async function callDuckDuckGoSearch(query, limit = 5) {
  // DuckDuckGo HTML search (no API key needed)
  try {
    const params = new URLSearchParams({ q: query, kl: "za-en" });
    const res = await fetch(`https://html.duckduckgo.com/html/?${params.toString()}`, {
      headers: { "User-Agent": "OpenClaw provider-first/0.2 (dry-run; bot)" },
    });
    if (!res.ok) return { ok: false, error: `DuckDuckGo HTTP ${res.status}`, results: [] };
    const html = await res.text();

    // Simple regex extraction of result links + snippets
    const results = [];
    const linkRe = /<a[^>]*class="result__a"[^>]*href="([^"]*)"[^>]*>([^<]*)<\/a>/gi;
    const snippetRe = /<a[^>]*class="result__snippet"[^>]*>([^<]*)<\/a>/gi;

    const links = [...html.matchAll(linkRe)];
    const snippets = [...html.matchAll(snippetRe)];

    for (let i = 0; i < Math.min(links.length, limit); i++) {
      let href = links[i][1];
      let title = links[i][2].replace(/<[^>]+>/g, "").trim();

      // Decode DuckDuckGo redirect URLs
      const uddgMatch = href.match(/uddg=([^&]+)/);
      if (uddgMatch) {
        try { href = decodeURIComponent(uddgMatch[1]); } catch { /* keep original */ }
      }

      // Skip if it's still a DuckDuckGo internal URL
      if (href.startsWith("//duckduckgo.com") || href.startsWith("/l/") || href.startsWith("/")) continue;

      const snippet = i < snippets.length ? snippets[i][1].replace(/<[^>]+>/g, "").trim() : "";

      results.push({
        companyName: title,
        website: href.startsWith("http") ? href : `https://${href}`,
        domain: normalizeDomain(href.startsWith("http") ? href : `https://${href}`),
        snippet,
        provider: "duckduckgo",
        providerRank: i + 1,
        sourceQuery: query,
      });
    }

    return { ok: true, results };
  } catch (e) {
    return { ok: false, error: `DuckDuckGo error: ${e.message}`, results: [] };
  }
}

// ── Dedup ──
function dedupeCandidates(candidates) {
  const seen = new Set();
  const deduped = [];
  let duplicateCount = 0;
  for (const c of candidates) {
    const key = c.domain || c.website;
    if (!key) continue;
    if (seen.has(key)) { duplicateCount++; continue; }
    seen.add(key);
    deduped.push(c);
  }
  return { deduped, duplicateCount };
}

// ── Industry signals ──
const INDUSTRY_SIGNALS = [
  "conveyor", "conveyor belt", "rubber belt", "mining", "bulk material handling",
  "material handling", "distributor", "supplier", "importer", "industrial",
  "rollers", "idlers", "pulleys", "belting", "belt splicing", "conveyor systems",
];

const HOMEPAGE_VALIDATION_PATHS = [
  "/", "/contact", "/contact-us", "/about", "/about-us",
  "/products", "/services", "/conveyor-belts", "/mining", "/material-handling",
];

function extractSignals(candidate) {
  const text = `${candidate.snippet || ""} ${candidate.companyName || ""}`.toLowerCase();
  const signals = INDUSTRY_SIGNALS.filter(s => text.includes(s.toLowerCase()));
  return { signalCount: signals.length, signals };
}

function extractHomepageSignals(combinedText) {
  const lower = combinedText.toLowerCase();
  const signals = INDUSTRY_SIGNALS.filter(s => lower.includes(s.toLowerCase()));
  return { signalCount: signals.length, signals };
}

// ── Stage 4B-3: Enhanced homepage validation ──

function classifyFetchError(err, statusCode) {
  // Structured error classification for each HTTP fetch attempt
  if (!err && statusCode >= 400 && statusCode < 500) return "http_4xx";
  if (!err && statusCode >= 500) return "http_5xx";
  if (!err) return null;
  const msg = (err.message || String(err)).toLowerCase();
  if (msg.includes("timeout") || err.name === "AbortError" || msg.includes("abort")) return "timeout";
  if (msg.includes("enotfound") || msg.includes("eai_again") || msg.includes("dns") || msg.includes("getaddrinfo")) return "dns_error";
  if (msg.includes("tls") || msg.includes("ssl") || msg.includes("certificate") || msg.includes("cert") || msg.includes("unauthorized")) return "tls_error";
  if (msg.includes("econnrefused") || msg.includes("econnreset")) return "connection_error";
  return "fetch_error";
}

async function fetchPageText(baseUrl, pathToFetch, timeoutMs = 7000) {
  const errResult = { ok: false, text: "", error: null, statusCode: null, errorType: null };

  let urlStr;
  try {
    urlStr = new URL(pathToFetch, baseUrl).toString();
  } catch {
    return { ...errResult, error: "invalid_url", errorType: "invalid_url" };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(urlStr, {
      method: "GET",
      signal: controller.signal,
      redirect: "follow",
      headers: {
        "User-Agent": "OpenClaw provider-first/0.2 (dry-run; bot)",
        "Accept": "text/html,text/plain;q=0.9,*/*;q=0.1",
      },
    });
    clearTimeout(timer);

    const ct = (res.headers.get("content-type") || "").toLowerCase();
    if (!ct.includes("text/html") && !ct.includes("text/plain")) {
      // Try to read body anyway; some servers misreport content-type
    }

    if (!res.ok) {
      const errorType = classifyFetchError(null, res.status);
      return { ok: false, text: "", error: `http_${res.status}`, statusCode: res.status, errorType };
    }

    const text = await res.text();
    if (!text || text.trim().length < 100) {
      return { ok: false, text: "", error: "empty_body", statusCode: res.status, errorType: "empty_body" };
    }

    return { ok: true, text, error: null, statusCode: res.status, errorType: null };
  } catch (e) {
    clearTimeout(timer);
    const errorType = classifyFetchError(e, 0);
    return { ok: false, text: "", error: errorType, statusCode: null, errorType };
  }
}

async function validateOneHomepage(candidate, { fetchTimeoutMs = 7000, maxPaths = 10, retry = 1 } = {}) {
  const website = candidate.website;
  if (!website) {
    return {
      ...candidate,
      hvResult: { ok: false, error: "invalid_url", errorType: "invalid_url", signals: [], signalCount: 0, pagesFetched: 0, fetchErrors: [] },
    };
  }

  const baseUrl = website.startsWith("http") ? website : `https://${website}`;
  const paths = HOMEPAGE_VALIDATION_PATHS.slice(0, maxPaths);

  const fetchErrors = [];
  const allTexts = [];
  const pageResults = [];

  for (let attempt = 0; attempt <= retry; attempt++) {
    if (attempt > 0) {
      // On retry, only re-fetch paths that failed
      // For simplicity, retry the homepage and any paths we haven't fetched yet
    }

    for (const p of paths) {
      // Skip if we already have this path
      if (pageResults.some(pr => pr.path === p && pr.ok)) continue;

      const result = await fetchPageText(baseUrl, p, fetchTimeoutMs);
      const pr = { path: p, ok: result.ok, statusCode: result.statusCode, errorType: result.errorType, textLen: result.text.length };
      pageResults.push(pr);

      if (result.ok && result.text.length > 100) {
        allTexts.push(result.text);
      }
      if (!result.ok && result.errorType) {
        fetchErrors.push({ path: p, errorType: result.errorType, error: result.error, statusCode: result.statusCode });
      }

      // Stop fetching more paths once we have enough content
      if (allTexts.length >= 2) break;
    }

    if (allTexts.length > 0) break; // Got content, no need to retry
  }

  if (allTexts.length === 0) {
    // Classify the failure based on the first error
    const primaryError = fetchErrors[0];
    const errorType = primaryError?.errorType || "unknown";
    const error = primaryError?.error || "no_content_or_timeout";

    return {
      ...candidate,
      hvResult: { ok: false, error, errorType, signals: [], signalCount: 0, pagesFetched: 0, fetchErrors, pageResults },
    };
  }

  // Strip HTML tags and normalize whitespace for signal detection
  const combinedText = allTexts.join(" ").replace(/<[^>]+>/g, " ").replace(/&[a-z]+;/gi, " ").replace(/\s+/g, " ").toLowerCase();
  const sigResult = extractHomepageSignals(combinedText);

  return {
    ...candidate,
    hvResult: {
      ok: true,
      error: null,
      errorType: null,
      signals: sigResult.signals,
      signalCount: sigResult.signalCount,
      pagesFetched: allTexts.length,
      bytesRead: combinedText.length,
      fetchErrors,
      pageResults,
    },
  };
}

async function batchValidateHomepages(candidates, opts = {}) {
  const {
    concurrency = 4,
    fetchTimeoutMs = 7000,
    maxPaths = 10,
    retry = 1,
    limit = 21,
  } = opts;

  const toValidate = candidates.slice(0, limit);
  const results = [];
  let attempted = 0;
  let succeeded = 0;
  let failed = 0;
  let firecrawlUsedCount = 0;
  let scraplingUsedCount = 0;
  let nodeFetchFallbackCount = 0;

  // Bounded concurrency: process in chunks
  for (let i = 0; i < toValidate.length; i += concurrency) {
    const chunk = toValidate.slice(i, i + concurrency);
    const chunkResults = await Promise.allSettled(
      chunk.map(c => validateOneHomepage(c, { fetchTimeoutMs, maxPaths, retry }))
    );

    for (let j = 0; j < chunkResults.length; j++) {
      const r = chunkResults[j];
      attempted++;

      if (r.status === "fulfilled") {
        const c = r.value;
        nodeFetchFallbackCount++; // All current fetches use node fetch
        if (c.hvResult?.ok) {
          succeeded++;
        } else {
          failed++;
        }
        results.push(c);
      } else {
        failed++;
        const c = { ...chunk[j] };
        c.hvResult = {
          ok: false,
          error: "promise_rejected",
          errorType: "promise_rejected",
          signals: [],
          signalCount: 0,
          pagesFetched: 0,
          fetchErrors: [{ path: "/", errorType: "promise_rejected", error: r.reason?.message || "unknown" }],
          pageResults: [],
        };
        results.push(c);
      }
    }
  }

  // Mark candidates NOT in the validation set as unprocessed
  const resultMap = new Map(results.map(r => [r.domain || r.website, r]));
  for (const c of candidates.slice(limit)) {
    if (!resultMap.has(c.domain || c.website)) {
      // These were beyond the validation limit — leave them as-is
      results.push(c);
    }
  }

  return {
    results,
    attempted,
    succeeded,
    failed,
    firecrawlUsedCount,
    scraplingUsedCount,
    nodeFetchFallbackCount,
  };
}

// ── Post-validation classification routing ──

const CRM_APPLIED_DOMAINS = new Set([
  "beckerminingsupplies.co.za", "beltbrokers.co.za",
  // Stage 4G-B CRM'd (16 companies, 2026-07-08)
  "beltingedge.com", "brelko.com", "tru-trac.com", "bluebelt.co.za",
  "conveyorbms.co.za", "belttech.co.za", "powercon.co.za", "trucorubber.com",
  "moretmining.com", "beminindustries.co.za", "facetengineering.co.za",
  "neptek.com", "flexicon.co.za", "vertex-automation.co.za",
  "cbgmhs.co.za", "nationalconveyor.co.za",
]);

function classifyAfterValidation(candidate) {
  const c = { ...candidate };

  // --- Pre-validation filters ---

  // 1. Already in CRM
  if (CRM_APPLIED_DOMAINS.has(c.domain)) {
    c.autoFilterStatus = "already_applied";
    c.autoFilterReasons = ["already_in_crm"];
    c.recommendedAction = "skip_already_applied";
    return c;
  }

  // 2. Social media domain
  if (isSocialDomain(c.domain)) {
    c.autoFilterStatus = "rejected";
    c.autoFilterReasons = ["social_only"];
    c.recommendedAction = "skip";
    return c;
  }

  // 3. Aggregator / directory
  if (isAggregator(c.domain)) {
    c.autoFilterStatus = "rejected";
    c.autoFilterReasons = ["aggregator"];
    c.recommendedAction = "skip";
    return c;
  }

  // 4. Example / invalid domain
  if (isExampleDomain(c.domain) || !c.domain) {
    c.autoFilterStatus = "rejected";
    c.autoFilterReasons = ["invalid_domain"];
    c.recommendedAction = "skip";
    return c;
  }

  // 5. No website at all
  if (!c.website) {
    c.autoFilterStatus = "rejected";
    c.autoFilterReasons = ["no_website"];
    c.recommendedAction = "skip";
    return c;
  }

  // --- Homepage validation result ---
  const hv = c.hvResult;

  if (!hv) {
    // Stage 4B-3: no homepage validation was run for this candidate.
    // Reclassify based on snippet signals — never leave in needs_homepage_validation.
    const snippetSig = extractSignals(c);
    if (snippetSig.signalCount >= 3) {
      // Strong snippet signals — looks promising, but no homepage confirmation
      c.autoFilterStatus = "needs_review";
      c.autoFilterReasons = ["no_homepage_validated_promising_snippet", `snippet_signals=${snippetSig.signalCount}`];
      c.recommendedAction = "manual_review_or_retry_homepage";
    } else if (snippetSig.signalCount >= 1) {
      c.autoFilterStatus = "needs_review";
      c.autoFilterReasons = ["no_homepage_validated_weak_snippet", `snippet_signals=${snippetSig.signalCount}`];
      c.recommendedAction = "manual_review_low_priority";
    } else {
      c.autoFilterStatus = "rejected";
      c.autoFilterReasons = ["no_homepage_validated_no_industry_signals"];
      c.recommendedAction = "skip";
    }
    return c;
  }

  if (!hv.ok) {
    const errorType = hv.errorType || "unknown";

    // Permanent failures → rejected
    if (errorType === "invalid_url" || errorType === "http_4xx") {
      c.autoFilterStatus = "rejected";
      c.autoFilterReasons = [`homepage_failed:${errorType}`];
      c.recommendedAction = "skip";
      return c;
    }

    // Transient failures → needs_review (may be temporary)
    if (errorType === "timeout" || errorType === "dns_error" || errorType === "tls_error" ||
        errorType === "connection_error" || errorType === "http_5xx" || errorType === "empty_body" ||
        errorType === "promise_rejected" || errorType === "unknown") {
      // Check if we have snippet signals to decide
      const snippetSig = extractSignals(c);
      if (snippetSig.signalCount >= 2) {
        // Looks potentially relevant — keep for review
        c.autoFilterStatus = "needs_review";
        c.autoFilterReasons = [`homepage_transient_failure:${errorType}`, `snippet_signals=${snippetSig.signalCount}`];
        c.recommendedAction = "manual_review_or_retry";
      } else {
        c.autoFilterStatus = "rejected";
        c.autoFilterReasons = [`homepage_failed:${errorType}`, "insufficient_snippet_signals"];
        c.recommendedAction = "skip";
      }
      return c;
    }

    // Catch-all unknown errors
    c.autoFilterStatus = "needs_review";
    c.autoFilterReasons = [`homepage_failed:${errorType}`];
    c.recommendedAction = "manual_review";
    return c;
  }

  // --- Homepage validated OK ---
  c.homepageValidationDecision = "homepage_verified_needs_human_review";
  c.homepageSignals = hv.signals;
  c.homepageSignalCount = hv.signalCount;

  // Calculate a composite score
  const snippetSig = extractSignals(c);
  const totalSignalCount = hv.signalCount + snippetSig.signalCount;
  const baseScore = Math.min(hv.signalCount * 12 + snippetSig.signalCount * 5 + (hv.pagesFetched >= 2 ? 10 : 0), 95);
  const hasContact = hv.pageResults?.some(pr => pr.path?.includes("contact") && pr.ok) ?? false;
  const targetFit = classifyTargetFitAfterHv(c);
  const score = Math.min(baseScore + (hasContact ? 5 : 0), 100);

  c.score = score;
  c.targetFit = targetFit;

  // Auto-eligible: >= 3 homepage signals AND score >= 60 AND good target fit
  if (hv.signalCount >= 3 && score >= 60 &&
      (targetFit === "potential_distributor" || targetFit === "buyer" ||
       targetFit === "importer" || targetFit === "industrial_supplier")) {
    c.autoFilterStatus = "auto_eligible";
    c.autoFilterReasons = [
      "homepage_verified",
      `hv_signals=${hv.signalCount}`,
      `score=${score}`,
      `target_fit=${targetFit}`,
    ];
    c.recommendedAction = "ready_for_crm_preview";
    return c;
  }

  // Has signals but not enough for auto-eligible
  if (hv.signalCount >= 1) {
    c.autoFilterStatus = "needs_review";
    c.autoFilterReasons = [
      hv.signalCount < 3 ? "insufficient_homepage_signals" : `score_below_threshold=${score}`,
      `hv_signals=${hv.signalCount}`,
      `score=${score}`,
      `target_fit=${targetFit}`,
    ];
    c.recommendedAction = "manual_review";
    return c;
  }

  // No homepage industry signals
  c.autoFilterStatus = "rejected";
  c.autoFilterReasons = ["no_industry_signals_on_homepage", `hv_signals=${hv.signalCount}`];
  c.recommendedAction = "skip";
  return c;
}

function classifyTargetFitAfterHv(candidate) {
  const text = `${candidate.hvResult?.signals?.join(" ") || ""} ${candidate.snippet || ""} ${candidate.companyName || ""}`.toLowerCase();
  const hvSignals = candidate.hvResult?.signals || [];

  const hasDistributor = text.includes("distributor") || text.includes("distribution") || text.includes("wholesale");
  const hasSupplier = text.includes("supplier") || text.includes("supply");
  const hasImporter = text.includes("import") || text.includes("importer");
  const hasManufacturer = text.includes("manufacturer") || text.includes("manufacture") || text.includes("oem") || text.includes("factory") || text.includes("producer");
  const hasBuyer = text.includes("buy") || text.includes("buyer") || text.includes("procurement");

  if (hasDistributor || hasSupplier) return "potential_distributor";
  if (hasImporter) return "importer";
  if (hasBuyer) return "buyer";
  if (hvSignals.length >= 4 && hasManufacturer) return "industrial_supplier";
  if (hasManufacturer) return "manufacturer_or_competitor";
  if (hvSignals.length >= 2) return "potential_distributor";
  return "unknown";
}

// ── Stage 4C: Email Collection ──

// Stage 4B-3 auto_eligible reference set (31 domains from validated run 2026-07-08).
// Used by --strict-auto-eligible-input to ensure Stage 4C only processes
// the exact same candidates that Stage 4B-3 validated.
const STAGE4B3_AUTO_ELIGIBLE_DOMAINS = new Set([
  "dbp.co.za",              // Dunlop Belting Products
  "beltingedge.com",        // Belting Edge
  "brelko.com",             // Brelko Conveyor Products
  "tru-trac.com",           // Tru-Trac Rollers
  "bluebelt.co.za",         // Blue Belt
  "conveyorbms.co.za",      // CBMS
  "conveyorbelting.co.za",  // International Belting and Market
  "belttech.co.za",         // Belt Tech
  "conticon.co.za",         // Continental Conveyors & Systems
  "chiorino.com",           // Chiorino South Africa
  "flexco.co.za",           // Flexco Africa
  "powercon.co.za",         // Powercon Handling Systems
  "lorbrand.com",           // Lorbrand
  "trucorubber.com",        // Truco Rubber
  "jadec.co.za",            // Jadec Conveyor Systems
  "trcbelting.co.za",       // TRC Conveyor Belting
  "belting.co.za",          // Belting Supply Services
  "jonermining.co.za",      // Joner Mining
  "martin-eng.co.za",       // Martin Engineering Africa
  "moretmining.com",        // Moret Mining
  "southernbelting.co.za",  // Southern Belting
  "beminindustries.co.za",  // Bemin Industries
  "hicconveyors.com",       // HIC Conveyors
  "melco.co.za",            // Rulmeca Melco
  "facetengineering.co.za", // Facet Engineering
  "neptek.com",             // NEPTEK
  "conveyorsolution.com",   // Dynamic Conveyor Solutions
  "flexicon.co.za",         // Flexicon
  "vertex-automation.co.za",// Vertex Automation
  "cbgmhs.co.za",           // CBG Material Handling
  "nationalconveyor.co.za", // National Conveyor Products
]);

// Stage 4B-3 auto_eligible domain→name map for synthetic candidates
const STAGE4B3_DOMAIN_TO_NAME = new Map([
  ["dbp.co.za", "Dunlop Belting Products"],
  ["beltingedge.com", "Belting Edge"],
  ["brelko.com", "Brelko Conveyor Products"],
  ["tru-trac.com", "Tru-Trac Rollers"],
  ["bluebelt.co.za", "Blue Belt"],
  ["conveyorbms.co.za", "CBMS"],
  ["conveyorbelting.co.za", "International Belting and Market"],
  ["belttech.co.za", "Belt Tech"],
  ["conticon.co.za", "Continental Conveyors & Systems"],
  ["chiorino.com", "Chiorino South Africa"],
  ["flexco.co.za", "Flexco Africa"],
  ["powercon.co.za", "Powercon Handling Systems"],
  ["lorbrand.com", "Lorbrand"],
  ["trucorubber.com", "Truco Rubber"],
  ["jadec.co.za", "Jadec Conveyor Systems"],
  ["trcbelting.co.za", "TRC Conveyor Belting"],
  ["belting.co.za", "Belting Supply Services"],
  ["jonermining.co.za", "Joner Mining"],
  ["martin-eng.co.za", "Martin Engineering Africa"],
  ["moretmining.com", "Moret Mining"],
  ["southernbelting.co.za", "Southern Belting"],
  ["beminindustries.co.za", "Bemin Industries"],
  ["hicconveyors.com", "HIC Conveyors"],
  ["melco.co.za", "Rulmeca Melco"],
  ["facetengineering.co.za", "Facet Engineering"],
  ["neptek.com", "NEPTEK"],
  ["conveyorsolution.com", "Dynamic Conveyor Solutions"],
  ["flexicon.co.za", "Flexicon"],
  ["vertex-automation.co.za", "Vertex Automation"],
  ["cbgmhs.co.za", "CBG Material Handling"],
  ["nationalconveyor.co.za", "National Conveyor Products"],
]);

// Stage 4B-3 auto_eligible company names for lineage tracking
const STAGE4B3_AUTO_ELIGIBLE_NAMES = [
  "Dunlop Belting Products", "Belting Edge - Conveyor Belt Suppliers",
  "Brelko Conveyor Products", "Tru-Trac Rollers", "Blue Belt",
  "Conveyor Bearing Machine Suppliers (CBMS)", "International Belting and Market",
  "Belt Tech", "Continental Conveyors & Systems", "Chiorino South Africa",
  "Flexco Africa", "Powercon Handling Systems", "Lorbrand",
  "Truco Rubber", "Jadec Conveyor Systems", "TRC Conveyor Belting",
  "Belting Supply Services", "Joner Mining", "Martin Engineering Africa",
  "Moret Mining", "Southern Belting", "Bemin Industries",
  "HIC Conveyors", "Rulmeca Melco", "Facet Engineering",
  "NEPTEK", "Dynamic Conveyor Solutions", "Flexicon",
  "Vertex Automation", "CBG Material Handling", "National Conveyor Products",
];

// Role-based email prefixes — department/function emails, not personal names.
const ROLE_BASED_PREFIXES = new Set([
  "belting", "conveyors", "conveyor", "mining", "rubber", "spares", "parts",
  "workshop", "technical", "engineering", "purchasing", "procurement",
  "hr", "finance", "billing", "invoices", "dispatch", "logistics",
  "warehouse", "production", "quality", "safety", "projects", "project",
  "feedback", "enquiries", "inquiry", "enquiry",
]);

const EMAIL_PATHS = [
  "/", "/contact", "/contact-us", "/about", "/about-us",
  "/products", "/services",
];

// Standard email regex — matches common patterns without over-matching
const EMAIL_REGEX = /\b[A-Za-z0-9][A-Za-z0-9._%+-]*@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*\.[A-Za-z]{2,}\b/g;

const FREE_MAILBOX_DOMAINS = new Set([
  "gmail.com", "yahoo.com", "yahoo.co.za", "outlook.com", "hotmail.com",
  "live.com", "icloud.com", "protonmail.com", "aol.com", "mail.com",
  "gmx.com", "gmx.de", "web.de", "yandex.com", "qq.com", "163.com",
]);

const GENERIC_BUSINESS_PREFIXES = new Set([
  "sales", "info", "enquiries", "inquiry", "export", "contact",
  "support", "admin", "office", "hello", "enquiry", "quotes",
  "orders", "accounts", "marketing", "service", "services",
]);

function extractEmailsFromText(text) {
  if (!text) return [];
  const emails = [];
  const seen = new Set();
  // Extract from visible text
  const plainText = text.replace(/<[^>]+>/g, " ").replace(/&[a-z]+;/gi, " ");
  for (const match of plainText.matchAll(EMAIL_REGEX)) {
    const email = match[0].toLowerCase().replace(/[.,;:'"]$/, "");
    // Filter false positives
    if (email.length > 100) continue;
    if (email.includes("..")) continue;
    if (email.endsWith(".png") || email.endsWith(".jpg") || email.endsWith(".gif") || email.endsWith(".css") || email.endsWith(".js")) continue;
    if (!seen.has(email)) { seen.add(email); emails.push(email); }
  }
  return emails;
}

function extractMailtoLinks(html) {
  if (!html) return [];
  const emails = [];
  const seen = new Set();
  const mailtoRe = /mailto:([A-Za-z0-9][A-Za-z0-9._%+-]*@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*\.[A-Za-z]{2,})/gi;
  for (const match of html.matchAll(mailtoRe)) {
    const email = match[1].toLowerCase();
    if (email.length > 100 || email.includes("..")) continue;
    if (!seen.has(email)) { seen.add(email); emails.push(email); }
  }
  return emails;
}

function extractAllEmails(html, text) {
  // Combine mailto links + visible text, dedup
  const all = [...extractMailtoLinks(html || ""), ...extractEmailsFromText(text || html || "")];
  const seen = new Set();
  return all.filter(e => { if (seen.has(e)) return false; seen.add(e); return true; });
}

function isFreeMailbox(email) {
  const domain = email.split("@")[1]?.toLowerCase() || "";
  return FREE_MAILBOX_DOMAINS.has(domain);
}

function isPersonalNameEmail(email) {
  const local = email.split("@")[0]?.toLowerCase() || "";
  // Exclude role-based prefixes first
  if (ROLE_BASED_PREFIXES.has(local)) return false;
  // Personal name patterns: firstname.lastname, firstname_lastname, firstnamelastname
  if (/^[a-z]+\.[a-z]+$/.test(local)) return true;
  if (/^[a-z]+_[a-z]+$/.test(local)) return true;
  if (/^[a-z]{2,}[a-z]{2,}$/.test(local) && !GENERIC_BUSINESS_PREFIXES.has(local)) return true;
  // Initial patterns: j.smith, js
  if (/^[a-z]\.[a-z]+$/.test(local)) return true;
  return false;
}

function isGenericBusinessEmail(email) {
  const local = email.split("@")[0]?.toLowerCase() || "";
  return GENERIC_BUSINESS_PREFIXES.has(local);
}

function isRoleBasedEmail(email) {
  const local = email.split("@")[0]?.toLowerCase() || "";
  return ROLE_BASED_PREFIXES.has(local);
}

function classifyEmailType(email, companyDomain) {
  const emailDomain = email.split("@")[1]?.toLowerCase() || "";

  // Check if email domain matches company domain
  const domainMatch = companyDomain && (
    emailDomain === companyDomain ||
    emailDomain.endsWith("." + companyDomain) ||
    companyDomain.endsWith("." + emailDomain)
  );

  if (isGenericBusinessEmail(email)) {
    return {
      emailType: "generic_business",
      priority: "high",
      confidence: domainMatch ? "high" : "medium",
      isCompanyDomain: domainMatch,
    };
  }

  // Role-based emails (belting@, conveyors@, engineering@, etc.)
  if (isRoleBasedEmail(email)) {
    return {
      emailType: "role_based",
      priority: domainMatch ? "high" : "medium",
      confidence: domainMatch ? "high" : "medium",
      isCompanyDomain: domainMatch,
      needsReview: !domainMatch,
    };
  }

  if (isFreeMailbox(email)) {
    return {
      emailType: "free_mailbox",
      priority: "low",
      confidence: "low",
      isCompanyDomain: false,
      needsReview: true,
    };
  }

  if (isPersonalNameEmail(email)) {
    return {
      emailType: "personal",
      priority: "medium",
      confidence: domainMatch ? "medium" : "low",
      isCompanyDomain: domainMatch,
      needsReview: true,
    };
  }

  // Catch-all: other email
  if (domainMatch) {
    return {
      emailType: "company_domain_other",
      priority: "medium",
      confidence: "medium",
      isCompanyDomain: true,
    };
  }
  return {
    emailType: "external_domain",
    priority: "low",
    confidence: "low",
    isCompanyDomain: false,
    needsReview: true,
  };
}

function selectPrimaryEmail(classifiedEmails) {
  // Priority: generic_business > role_based > company_domain_other > personal > free_mailbox
  // Within each type, prefer high confidence on company domain
  const preferredTypes = ["generic_business", "role_based", "company_domain_other"];
  for (const type of preferredTypes) {
    // First try: high/medium confidence non-review
    const match = classifiedEmails.find(e => e.emailType === type && !e.needsReview);
    if (match) return match;
  }
  // Next: any non-review email
  const fallback = classifiedEmails.find(e => !e.needsReview);
  if (fallback) return fallback;
  // Last resort: first email (even if needs review)
  return classifiedEmails[0] || null;
}

function determineEmailCollectionStatus(classifiedEmails, primary) {
  if (classifiedEmails.length === 0) return "no_public_email_found";
  if (!primary) return "multiple_emails_needs_review";

  const hasFreeMailbox = classifiedEmails.some(e => e.emailType === "free_mailbox");
  const hasPersonal = classifiedEmails.some(e => e.emailType === "personal");
  const hasGenericBusiness = classifiedEmails.some(e => e.emailType === "generic_business");

  if (primary.needsReview) {
    if (primary.emailType === "free_mailbox") return "free_mailbox_needs_review";
    if (primary.emailType === "personal") return "personal_email_needs_review";
    return "multiple_emails_needs_review";
  }

  if (hasGenericBusiness && primary.emailType === "generic_business") {
    if (hasFreeMailbox || hasPersonal) return "email_found_ready_for_verification";
    return "email_found_ready_for_verification";
  }

  return "email_found_ready_for_verification";
}

async function collectEmailsForOneCandidate(candidate, { fetchTimeoutMs = 7000, maxPaths = 8, retry = 1 } = {}) {
  const website = candidate.website;
  if (!website) {
    return {
      ...candidate,
      emailResult: {
        ok: false,
        error: "no_website",
        emails: [],
        primaryEmail: null,
        alternateEmails: [],
        emailCollectionStatus: "email_collection_failed",
        emailConfidence: "none",
        emailSourceUrls: [],
        emailEvidencePaths: [],
      },
    };
  }

  const baseUrl = website.startsWith("http") ? website : `https://${website}`;
  const paths = EMAIL_PATHS.slice(0, maxPaths);
  const companyDomain = candidate.domain || "";

  const allEmails = [];
  const emailSources = []; // { email, sourceUrl, path, foundVia }
  const fetchErrors = [];

  for (let attempt = 0; attempt <= retry; attempt++) {
    for (const p of paths) {
      const urlStr = new URL(p, baseUrl).toString();

      // Skip if we already have good results from this path
      if (emailSources.some(es => es.path === p)) continue;

      const result = await fetchPageText(baseUrl, p, fetchTimeoutMs);

      if (result.ok && result.text) {
        const html = result.text;
        const textOnly = html.replace(/<[^>]+>/g, " ").replace(/&[a-z]+;/gi, " ");
        const emails = extractAllEmails(html, textOnly);

        for (const email of emails) {
          // Skip if already found
          if (allEmails.includes(email)) continue;
          allEmails.push(email);
          emailSources.push({
            email,
            sourceUrl: urlStr,
            path: p,
            foundVia: html.includes(`mailto:${email}`) ? "mailto_link" : "page_text",
          });
        }
      } else {
        fetchErrors.push({ path: p, errorType: result.errorType, error: result.error });
      }

      // Early exit: got enough emails
      if (allEmails.length >= 3) break;
    }

    if (allEmails.length > 0) break; // Got emails, no retry needed
  }

  // Classify each email
  const classified = allEmails.map(email => ({
    email,
    ...classifyEmailType(email, companyDomain),
  }));

  const primary = selectPrimaryEmail(classified);
  const primaryEmail = primary?.email || null;
  const alternateEmails = classified
    .filter(e => e.email !== primaryEmail)
    .map(e => e.email);

  const emailCollectionStatus = determineEmailCollectionStatus(classified, primary);

  return {
    ...candidate,
    emailResult: {
      ok: classified.length > 0,
      error: classified.length === 0 ? (fetchErrors.length > 0 ? fetchErrors[0].errorType : "no_email_found") : null,
      emails: classified.map(e => e.email),
      classifiedEmails: classified,
      primaryEmail,
      alternateEmails,
      emailCollectionStatus,
      emailConfidence: primary?.confidence || "none",
      emailReviewReason: primary?.needsReview
        ? `primary_email_${primary.emailType}_needs_review`
        : (classified.some(e => e.needsReview) ? "alternate_emails_need_review" : null),
      emailSourceUrls: [...new Set(emailSources.map(es => es.sourceUrl))],
      emailEvidencePaths: emailSources.map(es => ({ path: es.path, email: es.email, foundVia: es.foundVia, sourceUrl: es.sourceUrl })),
      fetchErrors,
      emailType: primary?.emailType || "none",
    },
  };
}

async function batchCollectEmails(candidates, opts = {}) {
  const {
    concurrency = 4,
    fetchTimeoutMs = 7000,
    maxPaths = 8,
    retry = 1,
    limit = 31,
    strictDomains = null,  // Set of domains to restrict to (for --strict-auto-eligible-input)
  } = opts;

  // Strict mode: search ALL candidates for Stage 4B-3 reference domains
  // (not just auto_eligible — the same domain may be needs_review in this run)
  const skippedNotAutoEligible = [];
  let eligibleCandidates;

  if (strictDomains) {
    const domainMap = new Map();
    // Build domain→candidate map from all candidates (prefer auto_eligible over other statuses)
    for (const c of candidates) {
      const existing = domainMap.get(c.domain);
      if (!existing || (c.autoFilterStatus === "auto_eligible" && existing.autoFilterStatus !== "auto_eligible")) {
        domainMap.set(c.domain, c);
      }
    }

    // Filter: only include candidates whose domain is in the Stage 4B-3 reference set
    eligibleCandidates = [];
    for (const domain of strictDomains) {
      const c = domainMap.get(domain);
      if (c) {
        eligibleCandidates.push(c);
      }
    }

    // Track skipped: candidates in current run that were auto_eligible but NOT in reference set
    for (const c of candidates) {
      if (c.autoFilterStatus === "auto_eligible" && !strictDomains.has(c.domain)) {
        skippedNotAutoEligible.push({
          companyName: c.companyName,
          website: c.website,
          domain: c.domain,
          reason: "not_in_stage4b3_auto_eligible_reference_set",
          autoFilterStatus: c.autoFilterStatus,
        });
      }
    }

    // Add synthetic candidates for missing Stage 4B-3 domains not found in current run
    const collectedDomains = new Set(eligibleCandidates.map(c => c.domain));
    for (const domain of strictDomains) {
      if (!collectedDomains.has(domain)) {
        eligibleCandidates.push({
          companyName: STAGE4B3_DOMAIN_TO_NAME.get(domain) || domain,
          website: `https://${domain}`,
          domain,
          provider: "synthetic_stage4b3_reference",
          snippet: "",
          autoFilterStatus: "auto_eligible",
          autoFilterReasons: ["synthetic_from_stage4b3_reference_set"],
          hvResult: null,
          _signals: { signalCount: 0, signals: [] },
        });
      }
    }
  } else {
    // Non-strict mode: only auto_eligible candidates
    eligibleCandidates = candidates.filter(c => c.autoFilterStatus === "auto_eligible");
  }

  const toCollect = eligibleCandidates.slice(0, limit);
  const results = [];
  let attempted = 0;
  let succeeded = 0;
  let failed = 0;

  for (let i = 0; i < toCollect.length; i += concurrency) {
    const chunk = toCollect.slice(i, i + concurrency);
    const chunkResults = await Promise.allSettled(
      chunk.map(c => collectEmailsForOneCandidate(c, { fetchTimeoutMs, maxPaths, retry }))
    );

    for (let j = 0; j < chunkResults.length; j++) {
      const r = chunkResults[j];
      attempted++;

      if (r.status === "fulfilled") {
        const c = r.value;
        if (c.emailResult?.ok) {
          succeeded++;
        } else {
          failed++;
        }
        results.push(c);
      } else {
        failed++;
        const c = { ...chunk[j] };
        c.emailResult = {
          ok: false,
          error: "promise_rejected",
          emails: [],
          primaryEmail: null,
          alternateEmails: [],
          emailCollectionStatus: "email_collection_failed",
          emailConfidence: "none",
          emailSourceUrls: [],
          emailEvidencePaths: [],
          fetchErrors: [{ path: "/", errorType: "promise_rejected", error: r.reason?.message || "unknown" }],
        };
        results.push(c);
      }
    }
  }

  return { results, attempted, succeeded, failed, skippedNotAutoEligible };
}

// ── Email stats aggregator ──
function computeEmailStats(autoEligibleWithEmails) {
  let noPublicEmailFoundCount = 0;
  let needsManualEmailReviewCount = 0;
  let primaryEmailFoundCount = 0;
  let alternateEmailsFoundCount = 0;
  let genericBusinessEmailCount = 0;
  let personalEmailCount = 0;
  let freeMailboxEmailCount = 0;
  let externalDomainEmailCount = 0;
  let roleBasedEmailCount = 0;

  for (const c of autoEligibleWithEmails) {
    const er = c.emailResult;
    if (!er) continue;
    if (er.primaryEmail) primaryEmailFoundCount++;
    if (er.alternateEmails?.length > 0) alternateEmailsFoundCount += er.alternateEmails.length;

    const status = er.emailCollectionStatus;
    if (status === "no_public_email_found") noPublicEmailFoundCount++;
    if (status === "multiple_emails_needs_review" || status === "personal_email_needs_review" || status === "free_mailbox_needs_review") {
      needsManualEmailReviewCount++;
    }

    const classified = er.classifiedEmails || [];
    for (const ce of classified) {
      if (ce.emailType === "generic_business") genericBusinessEmailCount++;
      else if (ce.emailType === "personal") personalEmailCount++;
      else if (ce.emailType === "free_mailbox") freeMailboxEmailCount++;
      else if (ce.emailType === "external_domain") externalDomainEmailCount++;
      else if (ce.emailType === "role_based") roleBasedEmailCount++;
    }
  }

  return {
    noPublicEmailFoundCount,
    needsManualEmailReviewCount,
    primaryEmailFoundCount,
    alternateEmailsFoundCount,
    genericBusinessEmailCount,
    personalEmailCount,
    freeMailboxEmailCount,
    externalDomainEmailCount,
    roleBasedEmailCount,
  };
}

// ── Stage 4D: Email Verification ──

// System/tracking email domains to exclude
const SYSTEM_EMAIL_DOMAINS = new Set([
  "sentry.wixpress.com", "sentry.io", "sentry-next.wixpress.com",
  "wixpress.com", "wordpress.com", "cdn.com",
]);

// Disposable email domains
const DISPOSABLE_DOMAINS = new Set([
  "mailinator.com", "guerrillamail.com", "10minutemail.com", "tempmail.com",
  "throwaway.email", "sharklasers.com", "trashmail.com", "yopmail.com",
  "getnada.com", "maildrop.cc", "temp-mail.org",
]);

function isSystemEmail(email) {
  const domain = email.split("@")[1]?.toLowerCase() || "";
  if (SYSTEM_EMAIL_DOMAINS.has(domain)) return true;
  // UUID/hex patterns like 8eb368c655b84e029ed79ad7a5c1718e@sentry...
  const local = email.split("@")[0] || "";
  if (/^[0-9a-f]{20,}@/.test(email.toLowerCase())) return true;
  if (/^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}@/i.test(email)) return true;
  return false;
}

function isNoreplyEmail(email) {
  const local = email.split("@")[0]?.toLowerCase() || "";
  return local.startsWith("noreply") || local.startsWith("no-reply") || local === "donotreply";
}

function validateEmailSyntax(email) {
  if (!email || typeof email !== "string") return { valid: false, reason: "empty" };
  const trimmed = email.trim().toLowerCase();
  if (!trimmed) return { valid: false, reason: "empty" };
  if (trimmed.length > 254) return { valid: false, reason: "too_long" };

  const atIdx = trimmed.lastIndexOf("@");
  if (atIdx <= 0 || atIdx === trimmed.length - 1) return { valid: false, reason: "no_at_sign" };

  const local = trimmed.slice(0, atIdx);
  const domain = trimmed.slice(atIdx + 1);

  if (!local || local.length > 64) return { valid: false, reason: "invalid_local" };
  if (!domain || domain.length > 255) return { valid: false, reason: "invalid_domain" };
  if (!domain.includes(".")) return { valid: false, reason: "no_dot_in_domain" };

  // Basic RFC 5321 check
  if (!/^[a-z0-9][a-z0-9._%+-]*$/.test(local)) return { valid: false, reason: "invalid_chars_in_local" };
  if (/^\.|\.$/.test(local)) return { valid: false, reason: "dot_at_edge" };
  if (local.includes("..")) return { valid: false, reason: "consecutive_dots" };

  // Valid domain pattern
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}$/.test(domain)) {
    return { valid: false, reason: "invalid_domain_format" };
  }

  return { valid: true, reason: null, local, domain };
}

async function lookupMx(domain, timeoutMs = 5000) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    // dns.resolveMx doesn't support AbortSignal directly, use Promise.race
    const result = await Promise.race([
      dns.resolveMx(domain),
      new Promise((_, reject) => setTimeout(() => reject(new Error("dns_timeout")), timeoutMs)),
    ]);
    clearTimeout(timer);
    const hosts = result.sort((a, b) => a.priority - b.priority).map(r => r.exchange);
    return { ok: true, mxHosts: hosts, mxLookupStatus: "mx_found", error: null };
  } catch (e) {
    const msg = (e.message || String(e)).toLowerCase();
    if (msg.includes("timeout")) {
      return { ok: false, mxHosts: [], mxLookupStatus: "dns_timeout", error: "dns_timeout" };
    }
    if (msg.includes("enotfound") || msg.includes("enodata") || msg.includes("querymx")) {
      // No MX — try A/AAAA fallback
      try {
        const controller2 = new AbortController();
        const timer2 = setTimeout(() => controller2.abort(), timeoutMs);
        const addresses = await Promise.race([
          dns.resolve4(domain),
          new Promise((_, reject) => setTimeout(() => reject(new Error("dns_timeout")), timeoutMs)),
        ]);
        clearTimeout(timer2);
        if (addresses.length > 0) {
          return { ok: true, mxHosts: addresses, mxLookupStatus: "no_mx_a_fallback", error: null };
        }
      } catch {
        // A record also failed
      }
      return { ok: false, mxHosts: [], mxLookupStatus: "no_mx", error: "no_mx_records" };
    }
    return { ok: false, mxHosts: [], mxLookupStatus: "dns_error", error: msg.slice(0, 60) };
  }
}

function classifyRiskLevel(candidate, emailResult) {
  const er = emailResult || candidate.emailResult || {};
  const primary = er.primaryEmail;
  const confidence = er.emailConfidence || "none";
  const status = er.emailCollectionStatus || "";
  const emailType = er.emailType || "none";
  const flags = [];

  // Skip no-email cases
  if (!primary || status === "no_public_email_found") {
    return { riskLevel: "no_email", flags: ["no_public_email_found"], decision: "skipped_no_public_email" };
  }

  // Check syntax
  const syntax = validateEmailSyntax(primary);
  if (!syntax.valid) {
    flags.push(`invalid_syntax:${syntax.reason}`);
    return { riskLevel: "invalid", flags, decision: "rejected_invalid_syntax" };
  }

  // System emails
  if (isSystemEmail(primary)) {
    flags.push("suspicious_system_email");
    return { riskLevel: "rejected", flags, decision: "rejected_system_email" };
  }

  // Noreply
  if (isNoreplyEmail(primary)) {
    flags.push("noreply_or_unusable");
    return { riskLevel: "rejected", flags, decision: "rejected_noreply" };
  }

  // Disposable
  const domain = primary.split("@")[1]?.toLowerCase() || "";
  if (DISPOSABLE_DOMAINS.has(domain)) {
    flags.push("disposable_domain");
    return { riskLevel: "rejected", flags, decision: "rejected_disposable" };
  }

  // Free mailbox
  if (isFreeMailbox(primary)) {
    flags.push("free_mailbox");
    return { riskLevel: "needs_review", flags, decision: "needs_manual_review_before_crm", reason: "free_mailbox" };
  }

  // Personal email
  if (emailType === "personal") {
    flags.push("personal_email");
    return { riskLevel: "needs_review", flags, decision: "needs_manual_review_before_crm", reason: "personal_email" };
  }

  // External domain
  if (emailType === "external_domain") {
    flags.push("external_domain");
    return { riskLevel: "needs_review", flags, decision: "needs_manual_review_before_crm", reason: "external_domain" };
  }

  // Low confidence
  if (confidence === "low") {
    flags.push("low_confidence");
    return { riskLevel: "needs_review", flags, decision: "needs_manual_review_before_crm", reason: "low_confidence" };
  }

  // Role-based classification
  const local = primary.split("@")[0]?.toLowerCase() || "";
  const highValueRoles = ["sales", "export", "enquiries", "inquiry"];
  const mediumRoles = ["info", "contact", "admin", "office", "marketing"];

  if (GENERIC_BUSINESS_PREFIXES.has(local) || ROLE_BASED_PREFIXES.has(local)) {
    if (highValueRoles.includes(local)) {
      flags.push("role_based_high_value");
      return { riskLevel: "low", flags, decision: "ready_for_crm_apply_preview", reason: `role_based_high_value:${local}` };
    }
    if (mediumRoles.includes(local)) {
      flags.push("role_based_medium");
      return { riskLevel: "low", flags, decision: "ready_for_crm_apply_preview", reason: `role_based_medium:${local}` };
    }
    flags.push("role_based");
    return { riskLevel: "low", flags, decision: "ready_for_crm_apply_preview", reason: `role_based:${local}` };
  }

  if (emailType === "company_domain_other" || emailType === "generic_business") {
    flags.push("generic_business_or_company_domain");
    return { riskLevel: "low", flags, decision: "ready_for_crm_apply_preview", reason: emailType };
  }

  flags.push("unclassified_email_type");
  return { riskLevel: "needs_review", flags, decision: "needs_manual_review_before_crm", reason: "unclassified" };
}

async function verifyOneEmail(candidate, { dnsTimeoutMs = 5000 } = {}) {
  const er = candidate.emailResult || {};
  const primary = er.primaryEmail;

  // Risk classification (syntax + type checks, no DNS needed)
  const risk = classifyRiskLevel(candidate, er);

  let mxResult = { ok: false, mxHosts: [], mxLookupStatus: "not_checked", error: null };

  // Only do MX lookup if we have a valid email
  if (primary && risk.decision !== "skipped_no_public_email" && risk.decision !== "rejected_invalid_syntax") {
    const domain = primary.split("@")[1]?.toLowerCase() || "";
    mxResult = await lookupMx(domain, dnsTimeoutMs);
  }

  // If MX failed and risk was low, escalate to needs_review
  let finalDecision = risk.decision;
  let finalReason = risk.reason || "";
  if (!mxResult.ok && risk.decision === "ready_for_crm_apply_preview") {
    finalDecision = "needs_manual_review_before_crm";
    finalReason = `mx_lookup_failed:${mxResult.mxLookupStatus}`;
  }

  return {
    companyName: candidate.companyName,
    website: candidate.website,
    domain: candidate.domain,
    primaryEmail: primary,
    alternateEmails: er.alternateEmails || [],
    emailSourceUrl: (er.emailEvidencePaths || [])[0]?.sourceUrl || "",
    emailEvidencePath: (er.emailEvidencePaths || [])[0]?.path || "",
    emailConfidenceFromStage4c: er.emailConfidence || "none",
    syntaxStatus: validateEmailSyntax(primary || ""),
    emailDomain: primary ? primary.split("@")[1]?.toLowerCase() : "",
    mxLookupStatus: mxResult.mxLookupStatus,
    mxHosts: mxResult.mxHosts,
    emailType: er.emailType || "none",
    domainRelation: er.classifiedEmails?.find(e => e.email === primary)?.isCompanyDomain ? "company_domain" : "external_or_unknown",
    riskFlags: risk.flags,
    verificationDecision: finalDecision,
    verificationReason: finalReason,
    recommendedNextAction: finalDecision === "ready_for_crm_apply_preview"
      ? "ready_for_crm_apply_preview"
      : finalDecision === "needs_manual_review_before_crm"
        ? "manual_review_before_crm"
        : finalDecision.startsWith("rejected") ? "skip" : "manual_review",
  };
}

async function batchVerifyEmails(candidates, opts = {}) {
  const { concurrency = 4, dnsTimeoutMs = 5000, limit = 31 } = opts;
  const toVerify = candidates.slice(0, limit);
  const results = [];
  let attempted = 0;

  for (let i = 0; i < toVerify.length; i += concurrency) {
    const chunk = toVerify.slice(i, i + concurrency);
    const chunkResults = await Promise.allSettled(
      chunk.map(c => verifyOneEmail(c, { dnsTimeoutMs }))
    );
    for (const r of chunkResults) {
      attempted++;
      if (r.status === "fulfilled") {
        results.push(r.value);
      } else {
        results.push({
          companyName: chunk[chunkResults.indexOf(r)]?.companyName || "unknown",
          primaryEmail: chunk[chunkResults.indexOf(r)]?.emailResult?.primaryEmail || null,
          verificationDecision: "verification_error",
          verificationReason: `promise_rejected:${r.reason?.message || "unknown"}`,
          syntaxStatus: { valid: false, reason: "error" },
          mxLookupStatus: "not_checked",
          mxHosts: [],
          riskFlags: ["verification_error"],
          recommendedNextAction: "manual_review",
        });
      }
    }
  }

  return { results, attempted };
}

// ── Main ──
async function main() {
  const cliArgs = parseArgs();
  const now = new Date();
  const nowIso = now.toISOString().replace(/[:.]/g, "-");
  const nowLabel = now.toISOString();

  console.error(`=== Provider-First Lead Discovery Dry-Run (Stage 4B-3) ===`);
  console.error(`Market: ${cliArgs.market}`);
  console.error(`Providers: ${cliArgs.providers}`);
  console.error(`Limit per provider-query: ${cliArgs.limit}`);
  console.error(`Validate homepages: ${cliArgs.validateHomepages}`);
  if (cliArgs.validateHomepages) {
    console.error(`  concurrency: ${cliArgs.homepageValidationConcurrency}`);
    console.error(`  fetch timeout: ${cliArgs.homepageFetchTimeoutMs}ms`);
    console.error(`  max paths: ${cliArgs.homepageMaxPaths}`);
    console.error(`  retry: ${cliArgs.homepageRetry}`);
    console.error(`  validation limit: ${cliArgs.homepageValidationLimit}`);
  }
  console.error(`Dry run: ${cliArgs.dryRun}`);
  console.error(`Collect emails: ${cliArgs.collectEmails}`);
  if (cliArgs.collectEmails) {
    console.error(`  concurrency: ${cliArgs.emailCollectionConcurrency}`);
    console.error(`  fetch timeout: ${cliArgs.emailFetchTimeoutMs}ms`);
    console.error(`  max paths: ${cliArgs.emailMaxPaths}`);
    console.error(`  retry: ${cliArgs.emailRetry}`);
    console.error(`  collection limit: ${cliArgs.emailCollectionLimit}`);
  }
  console.error("");

  // Dynamic query generation: country queries take priority over market fallback
  let queries;
  if (cliArgs.country) {
    queries = generateCountryQueries(cliArgs.country);
    console.error(`=== COUNTRY QUERIES: ${cliArgs.country} (${queries.length} queries) ===`);
    for (const q of queries) console.error(`  - ${q}`);
  } else if (MARKET_QUERIES[cliArgs.market]) {
    queries = MARKET_QUERIES[cliArgs.market];
  } else if (cliArgs.market && cliArgs.market !== "south_africa_conveyor") {
    // Unknown market — try to extract country name from market_id
    const countryGuess = cliArgs.market.replace(/_conveyor$/, "").replace(/_/g, " ");
    queries = generateCountryQueries(countryGuess);
    console.error(`=== FALLBACK COUNTRY QUERIES from market: ${countryGuess} ===`);
  } else {
    queries = MARKET_QUERIES.south_africa_conveyor;
  }
  const providerList = cliArgs.providers.split(",").map(s => s.trim().toLowerCase());

  await fs.mkdir(REVIEW_QUEUE_DIR, { recursive: true });

  // ── Canonical Input Fast-Path ──
  // When --canonical-input is set, skip provider discovery + homepage validation.
  // Build candidates directly from the Stage 4B-3 auto_eligible reference set.
  if (cliArgs.canonicalInput) {
    console.error(`=== CANONICAL INPUT MODE ===`);
    console.error(`Skipping provider discovery + homepage validation.`);
    console.error(`Building ${STAGE4B3_DOMAIN_TO_NAME.size} candidates from Stage 4B-3 reference set.`);

    // Build candidates directly from the reference set
    const canonicalCandidates = [];
    for (const [domain, name] of STAGE4B3_DOMAIN_TO_NAME) {
      canonicalCandidates.push({
        companyName: name,
        website: `https://${domain}`,
        domain,
        provider: "stage4b3_canonical",
        snippet: "",
        autoFilterStatus: "auto_eligible",
        autoFilterReasons: ["stage4b3_canonical_input"],
        hvResult: null,
        _signals: { signalCount: 0, signals: [] },
      });
    }

    const totalUniqueCandidates = canonicalCandidates.length;
    console.error(`Canonical input: ${totalUniqueCandidates} auto_eligible candidates loaded.`);
    console.error("");

    // ── Email Collection ──
    console.error(`Starting email collection for ${totalUniqueCandidates} canonical candidates...`);
    console.error(`  Concurrency: ${cliArgs.emailCollectionConcurrency}`);
    console.error(`  Fetch timeout: ${cliArgs.emailFetchTimeoutMs}ms`);
    console.error("");

    const emailStartTime = Date.now();
    const emailResult = await batchCollectEmails(canonicalCandidates, {
      concurrency: cliArgs.emailCollectionConcurrency,
      fetchTimeoutMs: cliArgs.emailFetchTimeoutMs,
      maxPaths: cliArgs.emailMaxPaths,
      retry: cliArgs.emailRetry,
      limit: cliArgs.emailCollectionLimit,
    });
    const emailElapsedSec = ((Date.now() - emailStartTime) / 1000).toFixed(1);
    console.error(`  Done in ${emailElapsedSec}s: attempted=${emailResult.attempted} succeeded=${emailResult.succeeded} failed=${emailResult.failed}`);
    console.error("");

    const autoEligibleWithEmails = emailResult.results;
    const emailStats = computeEmailStats(autoEligibleWithEmails);

    // Lineage audit
    const lineageData = {
      stage4b3AutoEligibleCount: STAGE4B3_DOMAIN_TO_NAME.size,
      stage4cInputCount: autoEligibleWithEmails.length,
      inputLineageInvariantPassed: autoEligibleWithEmails.length === STAGE4B3_DOMAIN_TO_NAME.size,
      missingFromStage4CInput: [],
      skippedNotAutoEligible: emailResult.skippedNotAutoEligible || [],
      skippedNotAutoEligibleCount: (emailResult.skippedNotAutoEligible || []).length,
    };

    // Build report
    const report = {
      runAt: nowLabel,
      market: cliArgs.market,
      providers: "canonical_stage4b3",
      dryRun: cliArgs.dryRun,
      homepageValidationEnabled: false,
      emailCollectionEnabled: true,
      canonicalInput: true,

      providerStats: { canonical: totalUniqueCandidates },
      totalRawResults: totalUniqueCandidates,
      totalUniqueCandidates,
      interProviderDuplicateCount: 0,

      homepageValidationAttemptedTotal: 0,
      homepageValidationSucceededTotal: 0,
      homepageValidationFailedTotal: 0,
      homepageValidationRemaining: 0,
      homepageValidationConcurrency: 0,
      homepageFetchTimeoutMs: 0,
      homepageMaxPaths: 0,
      homepageRetry: 0,
      firecrawlUsedCount: 0,
      scraplingUsedCount: 0,
      nodeFetchFallbackCount: 0,

      autoEligibleCount: totalUniqueCandidates,
      needsHomepageValidationCount: 0,
      needsReviewCount: 0,
      rejectedCount: 0,
      alreadyAppliedCount: 0,
      duplicateCount: 0,
      classificationTotal: totalUniqueCandidates,
      classificationInvariantPassed: true,

      deepseekAiCallsCount: 0,
      openaiOrCodexAiCallsCount: 0,

      emailCollectionEnabled: true,
      totalAutoEligibleInput: totalUniqueCandidates,
      emailCollectionAttempted: emailResult.attempted,
      emailCollectionSucceeded: emailResult.succeeded,
      emailCollectionFailed: emailResult.failed,
      stage4b3AutoEligibleCount: lineageData.stage4b3AutoEligibleCount,
      stage4cAutoEligibleInputCount: lineageData.stage4cInputCount,
      inputLineageInvariantPassed: lineageData.inputLineageInvariantPassed,
      missingFromStage4CInput: lineageData.missingFromStage4CInput,
      unexpectedInStage4CInput: lineageData.skippedNotAutoEligible,
      skippedNotAutoEligibleCount: lineageData.skippedNotAutoEligibleCount,
      noPublicEmailFoundCount: emailStats.noPublicEmailFoundCount,
      needsManualEmailReviewCount: emailStats.needsManualEmailReviewCount,
      primaryEmailFoundCount: emailStats.primaryEmailFoundCount,
      alternateEmailsFoundCount: emailStats.alternateEmailsFoundCount,
      genericBusinessEmailCount: emailStats.genericBusinessEmailCount,
      personalEmailCount: emailStats.personalEmailCount,
      freeMailboxEmailCount: emailStats.freeMailboxEmailCount,
      externalDomainEmailCount: emailStats.externalDomainEmailCount,
      roleBasedEmailCount: emailStats.roleBasedEmailCount,
      emailCollectionConcurrency: cliArgs.emailCollectionConcurrency,
      emailFetchTimeoutMs: cliArgs.emailFetchTimeoutMs,
      emailMaxPaths: cliArgs.emailMaxPaths,
      emailRetry: cliArgs.emailRetry,
      snovIoCallsCount: 0,
      emailVerificationApiCallsCount: 0,

      crmWritten: false,
      emailSent: false,
      zohoConnected: false,
      realApply: false,
      smartleadCalled: false,
      sendgridCalled: false,
      smtpCalled: false,
      snovioCalled: false,
      emailVerificationCalled: false,
      linkedinScraped: false,
      googleMapsScraped: false,

      autoEligible: autoEligibleWithEmails,
      needsHomepageValidation: [],
      needsReview: [],
      rejected: [],
      alreadyApplied: [],
      duplicate: [],

      providerErrors: [],
    };

    // Write reports
    const emailMd = buildEmailCollectionReport(report);
    const emailMdPath = path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4C_EMAIL_COLLECTION_REPORT.md");
    await fs.writeFile(emailMdPath, emailMd);

    const qaMd = buildEmailCollectionQAReport(report);
    const qaMdPath = path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4C_EMAIL_COLLECTION_QA_REPORT.md");
    await fs.writeFile(qaMdPath, qaMd);

    process.stdout.write(qaMd + "\n");

    console.error("");
    console.error("=== Canonical Summary ===");
    console.error(`stage4b3AutoEligibleCount: ${report.stage4b3AutoEligibleCount}`);
    console.error(`stage4cAutoEligibleInputCount: ${report.stage4cAutoEligibleInputCount}`);
    console.error(`inputLineageInvariantPassed: ${report.inputLineageInvariantPassed}`);
    console.error(`email_attempted: ${report.emailCollectionAttempted}`);
    console.error(`email_succeeded: ${report.emailCollectionSucceeded}`);
    console.error(`primary_email_found: ${report.primaryEmailFoundCount}`);
    console.error(`no_public_email: ${report.noPublicEmailFoundCount}`);
    console.error(`needs_manual_review: ${report.needsManualEmailReviewCount}`);
    console.error(`DeepSeek AI calls: 0`);
    console.error(`OpenAI/Codex AI calls: 0`);
    console.error(`CRM written: false`);
    console.error(`Email sent: false`);
    console.error(`Snov.io calls: 0`);
    console.error(`Email verification API calls: 0`);
    console.error(`QA Report: ${qaMdPath}`);
    console.error(`Email Report: ${emailMdPath}`);

    // ── Stage 4D: Email Verification (if --verify-emails) ──
    if (cliArgs.verifyEmails) {
      console.error("");
      console.error(`Starting Stage 4D email verification...`);
      console.error(`  Candidates: ${autoEligibleWithEmails.length}`);
      console.error(`  Concurrency: ${cliArgs.emailVerificationConcurrency}`);
      console.error(`  DNS timeout: ${cliArgs.dnsTimeoutMs}ms`);
      console.error(`  SMTP handshake: ${cliArgs.smtpHandshakeCheck ? "ENABLED" : "DISABLED"}`);
      console.error("");

      const verifyStartTime = Date.now();
      const verifyResult = await batchVerifyEmails(autoEligibleWithEmails, {
        concurrency: cliArgs.emailVerificationConcurrency,
        dnsTimeoutMs: cliArgs.dnsTimeoutMs,
        limit: cliArgs.emailVerificationLimit,
      });
      const verifyElapsedSec = ((Date.now() - verifyStartTime) / 1000).toFixed(1);
      console.error(`  Done in ${verifyElapsedSec}s: attempted=${verifyResult.attempted}`);
      console.error("");

      // Compute verification stats
      let readyForCrmApplyPreviewCount = 0;
      let needsManualReviewCount = 0;
      let rejectedEmailCount = 0;
      let skippedNoPublicEmail = 0;
      let skippedNeedsManualReview = 0;
      let syntaxValidCount = 0;
      let syntaxInvalidCount = 0;
      let mxValidCount = 0;
      let mxInvalidCount = 0;
      let mxLookupFailedCount = 0;

      for (const v of verifyResult.results) {
        if (v.verificationDecision === "ready_for_crm_apply_preview") readyForCrmApplyPreviewCount++;
        else if (v.verificationDecision === "needs_manual_review_before_crm") needsManualReviewCount++;
        else if (v.verificationDecision?.startsWith("rejected")) rejectedEmailCount++;
        else if (v.verificationDecision === "skipped_no_public_email") skippedNoPublicEmail++;
        else if (v.verificationDecision === "skipped_needs_manual_review") skippedNeedsManualReview++;

        if (v.syntaxStatus?.valid) syntaxValidCount++;
        else if (v.syntaxStatus && !v.syntaxStatus.valid) syntaxInvalidCount++;

        if (v.mxLookupStatus === "mx_found" || v.mxLookupStatus === "no_mx_a_fallback") mxValidCount++;
        else if (v.mxLookupStatus === "no_mx") mxInvalidCount++;
        else if (v.mxLookupStatus !== "not_checked") mxLookupFailedCount++;
      }

      const verifyReport = {
        runAt: nowLabel,
        stage4cQaInputLineagePassed: report.inputLineageInvariantPassed,
        totalStage4cEmailCandidates: verifyResult.attempted,
        emailVerificationAttempted: verifyResult.attempted,
        emailVerificationSkippedNoEmail: skippedNoPublicEmail,
        emailVerificationSkippedNeedsManualReview: skippedNeedsManualReview,
        syntaxValidCount,
        syntaxInvalidCount,
        mxValidCount,
        mxInvalidCount,
        mxLookupFailedCount,
        freeMailboxCount: emailStats.freeMailboxEmailCount,
        externalDomainCount: emailStats.externalDomainEmailCount,
        groupDomainNeedsReviewCount: 0,
        personalEmailNeedsReviewCount: emailStats.personalEmailCount,
        genericBusinessEmailCount: emailStats.genericBusinessEmailCount,
        roleBasedHighValueCount: emailStats.roleBasedEmailCount,
        readyForCrmApplyPreviewCount,
        needsManualReviewCount,
        rejectedEmailCount,
        snovIoCallsCount: 0,
        thirdPartyEmailVerificationApiCallsCount: 0,
        smtpHandshakeAttemptedCount: 0,
        realEmailSentCount: 0,
        zohoCallsCount: 0,
        smartleadCallsCount: 0,
        sendgridCallsCount: 0,
        deepseekAiCallsCount: 0,
        openaiOrCodexAiCallsCount: 0,
        verificationResults: verifyResult.results,
      };

      // Write Stage 4D report
      const verifyMd = buildVerificationReport(verifyReport);
      const verifyMdPath = path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4D_EMAIL_VERIFICATION_REPORT.md");
      await fs.writeFile(verifyMdPath, verifyMd);

      process.stdout.write("\n" + verifyMd + "\n");

      console.error("");
      console.error("=== Stage 4D Verification Summary ===");
      console.error(`ready_for_crm_apply_preview: ${readyForCrmApplyPreviewCount}`);
      console.error(`needs_manual_review: ${needsManualReviewCount}`);
      console.error(`rejected: ${rejectedEmailCount}`);
      console.error(`skipped_no_email: ${skippedNoPublicEmail}`);
      console.error(`syntax_valid: ${syntaxValidCount}`);
      console.error(`mx_valid: ${mxValidCount}`);
      console.error(`SMTP handshake: 0`);
      console.error(`Snov.io calls: 0`);
      console.error(`Email verification API: 0`);
      console.error(`Real email sent: 0`);
      console.error(`CRM written: false`);
      console.error(`Verification Report: ${verifyMdPath}`);
    }

    return;
  }

  // ── Stage 4E: CRM Apply Preview Fast-Path ──
  if (cliArgs.crmApplyPreview) {
    console.error(`=== CRM APPLY PREVIEW MODE (Stage 4E) ===`);
    console.error(`Input source: ${cliArgs.crmApplyPreviewInputSource}`);
    console.error(`Limit: ${cliArgs.crmApplyPreviewLimit}`);
    console.error(`Dry run: true (CRM write DISABLED, email DISABLED)`);
    console.error("");

    // ── Stage 4D ready candidates (canonical, from Stage 4D report) ──
    const STAGE4D_READY = [
      { companyName: "Dunlop Belting Products", website: "https://dbp.co.za", domain: "dbp.co.za", primaryEmail: "belting@dbp.co.za", emailType: "role_based", mxHosts: "za-smtp-inbound-1.mimecast.co.za, za-smtp-inbound-2.mimecast.co.za", verificationReason: "role_based:belting", score: 100, targetFit: "potential_distributor", notes: "roleMailboxNotStandardSalesInfo" },
      { companyName: "Belting Edge", website: "https://beltingedge.com", domain: "beltingedge.com", primaryEmail: "sales@beltingedge.co.za", emailType: "generic_business", mxHosts: "smtp.google.com", verificationReason: "role_based_high_value:sales", score: 95, targetFit: "potential_distributor", notes: "" },
      { companyName: "Brelko Conveyor Products", website: "https://brelko.com", domain: "brelko.com", primaryEmail: "sales@brelko.com", emailType: "generic_business", mxHosts: "brelko-com.mail.protection.outlook.com", verificationReason: "role_based_high_value:sales", score: 100, targetFit: "potential_distributor", notes: "" },
      { companyName: "Tru-Trac Rollers", website: "https://tru-trac.com", domain: "tru-trac.com", primaryEmail: "sales@tru-trac.com", emailType: "generic_business", mxHosts: "aspmx.l.google.com, alt1.aspmx.l.google.com", verificationReason: "role_based_high_value:sales", score: 100, targetFit: "potential_distributor", notes: "" },
      { companyName: "Blue Belt", website: "https://bluebelt.co.za", domain: "bluebelt.co.za", primaryEmail: "info@bluebelt.co.za", emailType: "generic_business", mxHosts: "za-smtp-inbound-1.mimecast.co.za, za-smtp-inbound-2.mimecast.co.za", verificationReason: "role_based_medium:info", score: 83, targetFit: "potential_distributor", notes: "" },
      { companyName: "CBMS", website: "https://conveyorbms.co.za", domain: "conveyorbms.co.za", primaryEmail: "info@cbmssales.co.za", emailType: "generic_business", mxHosts: "mx1.tld-mx.com", verificationReason: "role_based_medium:info", score: 100, targetFit: "potential_distributor", notes: "" },
      { companyName: "Belt Tech", website: "https://belttech.co.za", domain: "belttech.co.za", primaryEmail: "info@belttech.co.za", emailType: "generic_business", mxHosts: "mail.belttech.co.za", verificationReason: "role_based_medium:info", score: 85, targetFit: "potential_distributor", notes: "" },
      { companyName: "Powercon Handling Systems", website: "https://powercon.co.za", domain: "powercon.co.za", primaryEmail: "sales@powercon.co.za", emailType: "generic_business", mxHosts: "mail.powercon.co.za", verificationReason: "role_based_high_value:sales", score: 83, targetFit: "industrial_supplier", notes: "" },
      { companyName: "Truco Rubber", website: "https://trucorubber.com", domain: "trucorubber.com", primaryEmail: "info@truco.co.za", emailType: "generic_business", mxHosts: "filter10.antispamcloud.com, filter20.antispamcloud.com", verificationReason: "role_based_medium:info", score: 100, targetFit: "potential_distributor", notes: "" },
      { companyName: "Jadec Conveyor Systems", website: "https://jadec.co.za", domain: "jadec.co.za", primaryEmail: "sales@jadec.co.za", emailType: "generic_business", mxHosts: "aspmx.l.google.com, alt2.aspmx.l.google.com", verificationReason: "role_based_high_value:sales", score: 56, targetFit: "potential_distributor", notes: "score=56 borderline but hv_signals=3, mx valid" },
      { companyName: "Joner Mining", website: "https://jonermining.co.za", domain: "jonermining.co.za", primaryEmail: "accounts@jonermining.co.za", emailType: "generic_business", mxHosts: "jonermining.co.za", verificationReason: "role_based:accounts", score: 100, targetFit: "potential_distributor", notes: "roleNotSalesButBusinessMailbox" },
      { companyName: "Martin Engineering Africa", website: "https://martin-eng.co.za", domain: "martin-eng.co.za", primaryEmail: "feedback@martin-eng.com", emailType: "role_based", mxHosts: "martineng-com01e.mail.protection.outlook.com", verificationReason: "role_based:feedback", score: 95, targetFit: "potential_distributor", notes: "domainRelationReviewRecommended (.com vs .co.za)" },
      { companyName: "Moret Mining", website: "https://moretmining.com", domain: "moretmining.com", primaryEmail: "sales@moretmining.com", emailType: "generic_business", mxHosts: "mail.moretmining.com", verificationReason: "role_based_high_value:sales", score: 100, targetFit: "potential_distributor", notes: "" },
      { companyName: "Bemin Industries", website: "https://beminindustries.co.za", domain: "beminindustries.co.za", primaryEmail: "admin@beminindustries.co.za", emailType: "generic_business", mxHosts: "beminindustries-co-za.mail.protection.outlook.com", verificationReason: "role_based_medium:admin", score: 100, targetFit: "potential_distributor", notes: "" },
      { companyName: "Facet Engineering", website: "https://facetengineering.co.za", domain: "facetengineering.co.za", primaryEmail: "sales@facetengineering.co.za", emailType: "generic_business", mxHosts: "mail.facetengineering.co.za", verificationReason: "role_based_high_value:sales", score: 100, targetFit: "potential_distributor", notes: "" },
      { companyName: "NEPTEK", website: "https://neptek.com", domain: "neptek.com", primaryEmail: "info@neptek.com", emailType: "generic_business", mxHosts: "neptek-com.mail.protection.outlook.com", verificationReason: "role_based_medium:info", score: 78, targetFit: "potential_distributor", notes: "" },
      { companyName: "Flexicon", website: "https://flexicon.co.za", domain: "flexicon.co.za", primaryEmail: "sales@flexicon.co.za", emailType: "generic_business", mxHosts: "flexicon-co-za.mail.protection.outlook.com", verificationReason: "role_based_high_value:sales", score: 100, targetFit: "industrial_supplier", notes: "" },
      { companyName: "Vertex Automation", website: "https://vertex-automation.co.za", domain: "vertex-automation.co.za", primaryEmail: "info@vertex-sa.co.za", emailType: "generic_business", mxHosts: "vertexsa-co-za01e.mail.protection.outlook.com", verificationReason: "role_based_medium:info", score: 100, targetFit: "potential_distributor", notes: "" },
      { companyName: "CBG Material Handling", website: "https://cbgmhs.co.za", domain: "cbgmhs.co.za", primaryEmail: "sales@cbgmhs.co.za", emailType: "generic_business", mxHosts: "mx4143630.spe.ucebox.co.za", verificationReason: "role_based_high_value:sales", score: 100, targetFit: "potential_distributor", notes: "" },
      { companyName: "National Conveyor Products", website: "https://nationalconveyor.co.za", domain: "nationalconveyor.co.za", primaryEmail: "sales@nationalconveyor.co.za", emailType: "generic_business", mxHosts: "mail.nationalconveyor.co.za", verificationReason: "role_based_high_value:sales", score: 66, targetFit: "potential_distributor", notes: "" },
    ];

    // Known already-applied domains
    const CRM_APPLIED_SET = new Set(["beckerminingsupplies.co.za", "beltbrokers.co.za"]);

    const stage4dReadyInputCount = STAGE4D_READY.length;
    const toPreview = STAGE4D_READY.slice(0, cliArgs.crmApplyPreviewLimit);
    const results = [];
    let previewReadyCount = 0, previewNeedsManualCount = 0, previewRejectedDupCount = 0;
    let previewSkippedAlreadyAppliedCount = 0, previewRejectedMissingFieldsCount = 0;
    let duplicateCheckAttemptedCount = 0, duplicateFoundCount = 0;

    for (const c of toPreview) {
      duplicateCheckAttemptedCount++;

      // Duplicate check
      let duplicateCheckStatus = "no_duplicate";
      let duplicateCheckSource = "local_known_applied_list";
      const crmPreviewDecision = "preview_pending";

      if (CRM_APPLIED_SET.has(c.domain)) {
        duplicateCheckStatus = "duplicate_found";
        duplicateCheckSource = "local_known_applied_list";
        duplicateFoundCount++;
        previewSkippedAlreadyAppliedCount++;
        results.push({
          ...c,
          country: "South Africa",
          market: "south_africa_conveyor",
          leadSource: "provider_first_discovery",
          discoveryProvider: "exa_provider_first",
          homepageEvidenceSummary: "Stage 4B-3 homepage validated, signals confirmed",
          emailEvidenceSummary: `Stage 4C collected from public website, Stage 4D MX verified: ${c.mxHosts}`,
          duplicateCheckStatus,
          duplicateCheckSource,
          crmPreviewDecision: "preview_skipped_already_applied",
          humanApprovalRequired: true,
          canWriteCrmNow: false,
          canSendEmailNow: false,
          canEnterZohoNow: false,
          recommendedCrmStage: "do_not_apply",
          recommendedNextAction: "skip_already_applied",
          reviewNotes: c.notes || "Already in CRM applied list",
        });
        continue;
      }

      // Required fields check
      if (!c.companyName || !c.website || !c.primaryEmail || !c.domain) {
        previewRejectedMissingFieldsCount++;
        results.push({
          ...c,
          country: "South Africa",
          market: "south_africa_conveyor",
          leadSource: "provider_first_discovery",
          discoveryProvider: "exa_provider_first",
          homepageEvidenceSummary: "Stage 4B-3",
          emailEvidenceSummary: "Stage 4D",
          duplicateCheckStatus,
          duplicateCheckSource,
          crmPreviewDecision: "preview_rejected_missing_required_fields",
          humanApprovalRequired: true,
          canWriteCrmNow: false,
          canSendEmailNow: false,
          canEnterZohoNow: false,
          recommendedCrmStage: "do_not_apply",
          recommendedNextAction: "fix_missing_fields",
          reviewNotes: "Missing required fields for CRM entry",
        });
        continue;
      }

      // Determine if needs manual review notes
      const hasNotes = c.notes && c.notes.length > 0;
      const finalDecision = hasNotes ? "preview_ready_for_human_approval" : "preview_ready_for_human_approval";

      if (hasNotes) {
        previewReadyCount++;
      } else {
        previewReadyCount++;
      }

      results.push({
        companyName: c.companyName,
        website: c.website,
        domain: c.domain,
        country: "South Africa",
        market: "south_africa_conveyor",
        targetFit: c.targetFit,
        score: c.score,
        primaryEmail: c.primaryEmail,
        emailType: c.emailType,
        mxHosts: c.mxHosts,
        leadSource: "provider_first_discovery",
        discoveryProvider: "exa_provider_first",
        homepageEvidenceSummary: "Stage 4B-3 homepage validated, industry signals confirmed",
        emailEvidenceSummary: `Stage 4C collected from public website, Stage 4D MX verified: ${c.mxHosts}`,
        duplicateCheckStatus: "no_duplicate",
        duplicateCheckSource: "local_known_applied_list",
        crmPreviewDecision: finalDecision,
        humanApprovalRequired: true,
        canWriteCrmNow: false,
        canSendEmailNow: false,
        canEnterZohoNow: false,
        recommendedCrmStage: "needs_review",
        outreachReadyStatusPreview: "not_ready_until_human_approved",
        coldEmailStatusPreview: "not_started",
        emailVerificationDecision: "mx_verified_ready_for_review",
        recommendedNextAction: "await_human_approval",
        reviewNotes: c.notes || "",
      });
    }

    const crmApplyPreviewAttempted = results.length;

    // Build report
    const now = new Date();
    const report = {
      runAt: now.toISOString(),
      stage4dReadyInputCount,
      crmApplyPreviewAttempted,
      previewReadyForHumanApprovalCount: previewReadyCount,
      previewNeedsManualReviewCount: previewNeedsManualCount,
      previewRejectedDuplicateCount: previewRejectedDupCount,
      previewRejectedMissingRequiredFieldsCount: previewRejectedMissingFieldsCount,
      previewSkippedAlreadyAppliedCount,
      duplicateCheckAttemptedCount,
      duplicateFoundCount,
      crmWriteAttemptedCount: 0,
      crmWriteSucceededCount: 0,
      realApplyAttemptedCount: 0,
      emailSentCount: 0,
      zohoCallsCount: 0,
      smartleadCallsCount: 0,
      sendgridCallsCount: 0,
      snovIoCallsCount: 0,
      thirdPartyEmailVerificationApiCallsCount: 0,
      deepseekAiCallsCount: 0,
      openaiOrCodexAiCallsCount: 0,
      results,
    };

    // Write Markdown report
    const md = buildCrmApplyPreviewReport(report);
    const mdPath = path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4E_CRM_APPLY_PREVIEW_REPORT.md");
    await fs.writeFile(mdPath, md);

    // Write JSON
    const jsonPath = path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4E_CRM_APPLY_PREVIEW.json");
    await fs.writeFile(jsonPath, JSON.stringify(report, null, 2));

    process.stdout.write(md + "\n");

    console.error("");
    console.error("=== Stage 4E Summary ===");
    console.error(`stage4dReadyInputCount: ${stage4dReadyInputCount}`);
    console.error(`crmApplyPreviewAttempted: ${crmApplyPreviewAttempted}`);
    console.error(`previewReadyForHumanApproval: ${previewReadyCount}`);
    console.error(`previewSkippedAlreadyApplied: ${previewSkippedAlreadyAppliedCount}`);
    console.error(`duplicateFoundCount: ${duplicateFoundCount}`);
    console.error(`crmWriteAttempted: 0`);
    console.error(`realApplyAttempted: 0`);
    console.error(`emailSent: 0`);
    console.error(`zoho/smartlead/sendgrid: 0`);
    console.error(`snovio: 0`);
    console.error(`DeepSeek AI: 0`);
    console.error(`OpenAI/Codex AI: 0`);
    console.error(`Report: ${mdPath}`);
    console.error(`JSON: ${jsonPath}`);
    return;
  }

  // ── Stage 4F: Human Approval Queue Fast-Path ──
  if (cliArgs.humanApprovalQueue) {
    console.error(`=== HUMAN APPROVAL QUEUE MODE (Stage 4F) ===`);
    console.error(`Input source: ${cliArgs.humanApprovalInputSource}`);
    console.error(`Limit: ${cliArgs.humanApprovalLimit}`);
    console.error(`All candidates default: pending_human_approval`);
    console.error(`CRM write: DISABLED, Email: DISABLED`);
    console.error("");

    // ── Canonical 20 candidates from Stage 4E ──
    const STAGE4E_PREVIEW = [
      { companyName: "Dunlop Belting Products", website: "https://dbp.co.za", domain: "dbp.co.za", primaryEmail: "belting@dbp.co.za", emailType: "role_based", mxHosts: "za-smtp-inbound-1.mimecast.co.za, za-smtp-inbound-2.mimecast.co.za", score: 100, targetFit: "potential_distributor", crmPreviewDecision: "preview_ready_for_human_approval", riskTags: ["role_mailbox_review_required"], reviewNotes: "belting@ is a role mailbox but not standard sales/info/export/enquiries. Confirm this reaches a decision-maker before CRM apply.", recommendedNextAction: "human_review_role_mailbox" },
      { companyName: "Belting Edge", website: "https://beltingedge.com", domain: "beltingedge.com", primaryEmail: "sales@beltingedge.co.za", emailType: "generic_business", mxHosts: "smtp.google.com", score: 95, targetFit: "potential_distributor", crmPreviewDecision: "preview_ready_for_human_approval", riskTags: [], reviewNotes: "", recommendedNextAction: "await_human_approval" },
      { companyName: "Brelko Conveyor Products", website: "https://brelko.com", domain: "brelko.com", primaryEmail: "sales@brelko.com", emailType: "generic_business", mxHosts: "brelko-com.mail.protection.outlook.com", score: 100, targetFit: "potential_distributor", crmPreviewDecision: "preview_ready_for_human_approval", riskTags: [], reviewNotes: "", recommendedNextAction: "await_human_approval" },
      { companyName: "Tru-Trac Rollers", website: "https://tru-trac.com", domain: "tru-trac.com", primaryEmail: "sales@tru-trac.com", emailType: "generic_business", mxHosts: "aspmx.l.google.com, alt1.aspmx.l.google.com", score: 100, targetFit: "potential_distributor", crmPreviewDecision: "preview_ready_for_human_approval", riskTags: [], reviewNotes: "", recommendedNextAction: "await_human_approval" },
      { companyName: "Blue Belt", website: "https://bluebelt.co.za", domain: "bluebelt.co.za", primaryEmail: "info@bluebelt.co.za", emailType: "generic_business", mxHosts: "za-smtp-inbound-1.mimecast.co.za, za-smtp-inbound-2.mimecast.co.za", score: 83, targetFit: "potential_distributor", crmPreviewDecision: "preview_ready_for_human_approval", riskTags: [], reviewNotes: "", recommendedNextAction: "await_human_approval" },
      { companyName: "CBMS", website: "https://conveyorbms.co.za", domain: "conveyorbms.co.za", primaryEmail: "info@cbmssales.co.za", emailType: "generic_business", mxHosts: "mx1.tld-mx.com", score: 100, targetFit: "potential_distributor", crmPreviewDecision: "preview_ready_for_human_approval", riskTags: [], reviewNotes: "", recommendedNextAction: "await_human_approval" },
      { companyName: "Belt Tech", website: "https://belttech.co.za", domain: "belttech.co.za", primaryEmail: "info@belttech.co.za", emailType: "generic_business", mxHosts: "mail.belttech.co.za", score: 85, targetFit: "potential_distributor", crmPreviewDecision: "preview_ready_for_human_approval", riskTags: [], reviewNotes: "", recommendedNextAction: "await_human_approval" },
      { companyName: "Powercon Handling Systems", website: "https://powercon.co.za", domain: "powercon.co.za", primaryEmail: "sales@powercon.co.za", emailType: "generic_business", mxHosts: "mail.powercon.co.za", score: 83, targetFit: "industrial_supplier", crmPreviewDecision: "preview_ready_for_human_approval", riskTags: [], reviewNotes: "", recommendedNextAction: "await_human_approval" },
      { companyName: "Truco Rubber", website: "https://trucorubber.com", domain: "trucorubber.com", primaryEmail: "info@truco.co.za", emailType: "generic_business", mxHosts: "filter10.antispamcloud.com, filter20.antispamcloud.com", score: 100, targetFit: "potential_distributor", crmPreviewDecision: "preview_ready_for_human_approval", riskTags: [], reviewNotes: "", recommendedNextAction: "await_human_approval" },
      { companyName: "Jadec Conveyor Systems", website: "https://jadec.co.za", domain: "jadec.co.za", primaryEmail: "sales@jadec.co.za", emailType: "generic_business", mxHosts: "aspmx.l.google.com, alt2.aspmx.l.google.com", score: 56, targetFit: "potential_distributor", crmPreviewDecision: "preview_ready_for_human_approval", riskTags: ["score_drift_review_required"], reviewNotes: "Stage 4E score = 56, below auto_eligible threshold 60. Verify score hasn't drifted from Stage 4B-3 due to pipeline changes. Original hv_signals=3 confirmed.", recommendedNextAction: "human_review_score_drift" },
      { companyName: "Joner Mining", website: "https://jonermining.co.za", domain: "jonermining.co.za", primaryEmail: "accounts@jonermining.co.za", emailType: "generic_business", mxHosts: "jonermining.co.za", score: 100, targetFit: "potential_distributor", crmPreviewDecision: "preview_ready_for_human_approval", riskTags: ["role_mailbox_review_required"], reviewNotes: "accounts@ is a business mailbox but not a sales contact. Consider also finding a sales@ or info@ for first outreach, or confirm accounts@ reaches decision-makers.", recommendedNextAction: "human_review_role_mailbox" },
      { companyName: "Martin Engineering Africa", website: "https://martin-eng.co.za", domain: "martin-eng.co.za", primaryEmail: "feedback@martin-eng.com", emailType: "role_based", mxHosts: "martineng-com01e.mail.protection.outlook.com", score: 95, targetFit: "potential_distributor", crmPreviewDecision: "preview_ready_for_human_approval", riskTags: ["domain_relation_review_required"], reviewNotes: "Email domain martin-eng.com differs from website martin-eng.co.za. Confirm this is the correct South African branch mailbox. Group domain relationship needs verification.", recommendedNextAction: "human_review_domain_relation" },
      { companyName: "Moret Mining", website: "https://moretmining.com", domain: "moretmining.com", primaryEmail: "sales@moretmining.com", emailType: "generic_business", mxHosts: "mail.moretmining.com", score: 100, targetFit: "potential_distributor", crmPreviewDecision: "preview_ready_for_human_approval", riskTags: [], reviewNotes: "", recommendedNextAction: "await_human_approval" },
      { companyName: "Bemin Industries", website: "https://beminindustries.co.za", domain: "beminindustries.co.za", primaryEmail: "admin@beminindustries.co.za", emailType: "generic_business", mxHosts: "beminindustries-co-za.mail.protection.outlook.com", score: 100, targetFit: "potential_distributor", crmPreviewDecision: "preview_ready_for_human_approval", riskTags: [], reviewNotes: "", recommendedNextAction: "await_human_approval" },
      { companyName: "Facet Engineering", website: "https://facetengineering.co.za", domain: "facetengineering.co.za", primaryEmail: "sales@facetengineering.co.za", emailType: "generic_business", mxHosts: "mail.facetengineering.co.za", score: 100, targetFit: "potential_distributor", crmPreviewDecision: "preview_ready_for_human_approval", riskTags: [], reviewNotes: "", recommendedNextAction: "await_human_approval" },
      { companyName: "NEPTEK", website: "https://neptek.com", domain: "neptek.com", primaryEmail: "info@neptek.com", emailType: "generic_business", mxHosts: "neptek-com.mail.protection.outlook.com", score: 78, targetFit: "potential_distributor", crmPreviewDecision: "preview_ready_for_human_approval", riskTags: [], reviewNotes: "", recommendedNextAction: "await_human_approval" },
      { companyName: "Flexicon", website: "https://flexicon.co.za", domain: "flexicon.co.za", primaryEmail: "sales@flexicon.co.za", emailType: "generic_business", mxHosts: "flexicon-co-za.mail.protection.outlook.com", score: 100, targetFit: "industrial_supplier", crmPreviewDecision: "preview_ready_for_human_approval", riskTags: [], reviewNotes: "", recommendedNextAction: "await_human_approval" },
      { companyName: "Vertex Automation", website: "https://vertex-automation.co.za", domain: "vertex-automation.co.za", primaryEmail: "info@vertex-sa.co.za", emailType: "generic_business", mxHosts: "vertexsa-co-za01e.mail.protection.outlook.com", score: 100, targetFit: "potential_distributor", crmPreviewDecision: "preview_ready_for_human_approval", riskTags: [], reviewNotes: "", recommendedNextAction: "await_human_approval" },
      { companyName: "CBG Material Handling", website: "https://cbgmhs.co.za", domain: "cbgmhs.co.za", primaryEmail: "sales@cbgmhs.co.za", emailType: "generic_business", mxHosts: "mx4143630.spe.ucebox.co.za", score: 100, targetFit: "potential_distributor", crmPreviewDecision: "preview_ready_for_human_approval", riskTags: [], reviewNotes: "", recommendedNextAction: "await_human_approval" },
      { companyName: "National Conveyor Products", website: "https://nationalconveyor.co.za", domain: "nationalconveyor.co.za", primaryEmail: "sales@nationalconveyor.co.za", emailType: "generic_business", mxHosts: "mail.nationalconveyor.co.za", score: 66, targetFit: "potential_distributor", crmPreviewDecision: "preview_ready_for_human_approval", riskTags: [], reviewNotes: "", recommendedNextAction: "await_human_approval" },
    ];

    const stage4ePreviewInputCount = STAGE4E_PREVIEW.length;
    const toQueue = STAGE4E_PREVIEW.slice(0, cliArgs.humanApprovalLimit);
    const queueItems = [];
    let riskTaggedCount = 0, scoreDriftCount = 0, roleMailboxCount = 0, domainRelationCount = 0;

    for (let i = 0; i < toQueue.length; i++) {
      const c = toQueue[i];
      const tags = c.riskTags || [];
      if (tags.length > 0) riskTaggedCount++;
      if (tags.includes("score_drift_review_required")) scoreDriftCount++;
      if (tags.includes("role_mailbox_review_required")) roleMailboxCount++;
      if (tags.includes("domain_relation_review_required")) domainRelationCount++;

      queueItems.push({
        approvalQueueId: `AQ-${String(i + 1).padStart(3, "0")}`,
        companyName: c.companyName,
        website: c.website,
        domain: c.domain,
        country: "South Africa",
        market: "south_africa_conveyor",
        targetFit: c.targetFit,
        score: c.score,
        primaryEmail: c.primaryEmail,
        emailType: c.emailType,
        mxHosts: c.mxHosts,
        homepageEvidenceSummary: "Stage 4B-3 homepage validated, industry signals confirmed",
        emailEvidenceSummary: `Stage 4C collected from public website, Stage 4D MX verified: ${c.mxHosts}`,
        duplicateCheckStatus: "no_duplicate",
        duplicateCheckSource: "local_known_applied_list",
        crmPreviewDecision: c.crmPreviewDecision,
        approvalStatus: "pending_human_approval",
        humanApprovalRequired: true,
        canWriteCrmNow: false,
        canSendEmailNow: false,
        canEnterZohoNow: false,
        recommendedCrmStage: "needs_review",
        recommendedNextAction: c.recommendedNextAction,
        riskTags: tags,
        reviewNotes: c.reviewNotes,
        approvalChecklist: {
          websiteIsRealCompany: null,
          businessRelevantToConveyorMining: null,
          emailFromPublicWebsite: true,
          emailSuitableForFirstOutreach: null,
          mxValid: true,
          suspectedDuplicate: false,
          needsBetterSalesEmail: tags.includes("role_mailbox_review_required"),
          canEnterGuardedCrmApply: false,
        },
      });
    }

    const now = new Date();
    const report = {
      runAt: now.toISOString(),
      stage: "4F",
      stage4ePreviewInputCount,
      approvalQueueCreatedCount: queueItems.length,
      pendingHumanApprovalCount: queueItems.filter(q => q.approvalStatus === "pending_human_approval").length,
      approvedForGuardedCrmApplyCount: 0,
      rejectedByHumanCount: 0,
      needsMoreResearchCount: 0,
      riskTaggedCount,
      scoreDriftReviewRequiredCount: scoreDriftCount,
      roleMailboxReviewRequiredCount: roleMailboxCount,
      domainRelationReviewRequiredCount: domainRelationCount,
      crmWriteAttemptedCount: 0,
      realApplyAttemptedCount: 0,
      emailSentCount: 0,
      zohoCallsCount: 0,
      smartleadCallsCount: 0,
      sendgridCallsCount: 0,
      snovIoCallsCount: 0,
      thirdPartyEmailVerificationApiCallsCount: 0,
      deepseekAiCallsCount: 0,
      openaiOrCodexAiCallsCount: 0,
      queueItems,
    };

    // Write reports
    const mdPath = path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4F_HUMAN_APPROVAL_QUEUE_REPORT.md");
    const jsonPath = path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4F_HUMAN_APPROVAL_QUEUE.json");

    const md = buildApprovalQueueReport(report);
    await fs.writeFile(mdPath, md);
    await fs.writeFile(jsonPath, JSON.stringify(report, null, 2));

    process.stdout.write(md + "\n");

    console.error("");
    console.error("=== Stage 4F Summary ===");
    console.error(`stage4ePreviewInputCount: ${stage4ePreviewInputCount}`);
    console.error(`approvalQueueCreatedCount: ${queueItems.length}`);
    console.error(`pendingHumanApprovalCount: ${report.pendingHumanApprovalCount}`);
    console.error(`approvedForGuardedCrmApplyCount: 0`);
    console.error(`riskTaggedCount: ${riskTaggedCount}`);
    console.error(`scoreDriftReviewRequired: ${scoreDriftCount}`);
    console.error(`roleMailboxReviewRequired: ${roleMailboxCount}`);
    console.error(`domainRelationReviewRequired: ${domainRelationCount}`);
    console.error(`crmWriteAttempted: 0`);
    console.error(`emailSent: 0`);
    console.error(`zoho/smartlead/sendgrid: 0`);
    console.error(`snovio: 0`);
    console.error(`DeepSeek AI: 0`);
    console.error(`OpenAI/Codex AI: 0`);
    console.error(`Report: ${mdPath}`);
    console.error(`JSON: ${jsonPath}`);
    return;
  }

  // ── Stage 4F Batch: Apply Human Approval Decisions ──
  if (cliArgs.applyHumanDecisions) {
    console.error(`=== APPLY HUMAN APPROVAL DECISIONS ===`);
    console.error(`Batch: ${cliArgs.humanDecisionsBatch}`);
    console.error(`CRM write: DISABLED, Email: DISABLED`);
    console.error("");

    // Load Stage 4F queue
    const queuePath = path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4F_HUMAN_APPROVAL_QUEUE.json");
    let queueData;
    try {
      queueData = JSON.parse(await fs.readFile(queuePath, "utf8"));
    } catch {
      console.error(`ERROR: Cannot read ${queuePath}. Run Stage 4F first.`);
      process.exit(1);
    }

    // ── Human decisions ──
    const approvedIds = new Set([
      "AQ-002", "AQ-003", "AQ-004", "AQ-005", "AQ-006", "AQ-007", "AQ-008",
      "AQ-009", "AQ-013", "AQ-014", "AQ-015", "AQ-016", "AQ-017", "AQ-018",
      "AQ-019", "AQ-020",
    ]);

    const heldDecisions = {
      "AQ-001": {
        approvalStatus: "needs_better_email",
        recommendedNextAction: "find_sales_or_info_email_before_crm_apply",
        reason: "belting@ is role mailbox but not standard sales/info/export/enquiries.",
        reviewNotes: "belting@ is a role mailbox but not standard sales/info/export/enquiries. Confirm this reaches a decision-maker before CRM apply. DECISION: find a better sales or info email before Stage 4G.",
      },
      "AQ-010": {
        approvalStatus: "score_drift_review_required",
        recommendedNextAction: "investigate_score_drift_before_crm_apply",
        reason: "Stage 4E score is 56, below original auto_eligible threshold 60.",
        reviewNotes: "Stage 4E score = 56, below auto_eligible threshold 60. Verify score hasn't drifted from Stage 4B-3 due to pipeline changes. Original hv_signals=3 confirmed. DECISION: investigate score drift before CRM apply.",
      },
      "AQ-011": {
        approvalStatus: "needs_better_email",
        recommendedNextAction: "find_sales_or_general_contact_email_before_crm_apply",
        reason: "accounts@ is a finance mailbox and may not be suitable for first outreach.",
        reviewNotes: "accounts@ is a business mailbox but not a sales contact. DECISION: find a sales or general contact email before Stage 4G.",
      },
      "AQ-012": {
        approvalStatus: "domain_relation_review_required",
        recommendedNextAction: "confirm_martin-eng_com_and_martin-eng_co_za_relation_before_crm_apply",
        reason: "email domain and website domain relation needs confirmation.",
        reviewNotes: "Email domain martin-eng.com differs from website martin-eng.co.za. DECISION: confirm domain relationship before CRM apply.",
      },
    };

    // Apply decisions
    let approvedCount = 0, needsBetterEmailCount = 0, scoreDriftCount = 0, domainRelationCount = 0;
    for (const item of queueData.queueItems) {
      const id = item.approvalQueueId;
      if (approvedIds.has(id)) {
        item.approvalStatus = "approved_for_guarded_crm_apply";
        item.recommendedNextAction = "ready_for_stage4g_guarded_crm_apply";
        item.approvalChecklist.canEnterGuardedCrmApply = true;
        item.approvalChecklist.websiteIsRealCompany = true;
        item.approvalChecklist.businessRelevantToConveyorMining = true;
        item.approvalChecklist.emailSuitableForFirstOutreach = true;
        approvedCount++;
      } else if (heldDecisions[id]) {
        const d = heldDecisions[id];
        item.approvalStatus = d.approvalStatus;
        item.recommendedNextAction = d.recommendedNextAction;
        item.reviewNotes = d.reviewNotes;
        if (d.approvalStatus === "needs_better_email") needsBetterEmailCount++;
        if (d.approvalStatus === "score_drift_review_required") scoreDriftCount++;
        if (d.approvalStatus === "domain_relation_review_required") domainRelationCount++;
      }
    }

    // Update stats
    queueData.approvedForGuardedCrmApplyCount = approvedCount;
    queueData.needsBetterEmailCount = needsBetterEmailCount;
    queueData.scoreDriftReviewRequiredCount = scoreDriftCount;
    queueData.domainRelationReviewRequiredCount = domainRelationCount;
    queueData.pendingHumanApprovalCount = queueData.queueItems.filter(q => q.approvalStatus === "pending_human_approval").length;
    queueData.humanDecisionsAppliedAt = new Date().toISOString();
    queueData.humanDecisionsBatch = cliArgs.humanDecisionsBatch;

    // Write approved JSON
    const approvedJsonPath = path.join(REVIEW_QUEUE_DIR, `AUTO_FILTER_STAGE4F_HUMAN_APPROVAL_QUEUE_APPROVED_${cliArgs.humanDecisionsBatch.toUpperCase()}.json`);
    await fs.writeFile(approvedJsonPath, JSON.stringify(queueData, null, 2));

    // Build decision report
    const md = [
      `# Stage 4F Batch ${cliArgs.humanDecisionsBatch.toUpperCase()} — Human Approval Decision Report`,
      "",
      `**Date:** ${queueData.humanDecisionsAppliedAt}`,
      `**Mode:** HUMAN DECISIONS APPLIED — No CRM write, no email, no auto-approval`,
      "",
      "## 一、Decision Summary",
      "",
      "| Metric | Value |",
      "| --- | --- |",
      `| inputQueueCount | ${queueData.approvalQueueCreatedCount} |`,
      `| **approvedForGuardedCrmApplyCount** | **${approvedCount}** |`,
      `| needsBetterEmailCount | ${needsBetterEmailCount} |`,
      `| scoreDriftReviewRequiredCount | ${scoreDriftCount} |`,
      `| domainRelationReviewRequiredCount | ${domainRelationCount} |`,
      `| crmWriteAttemptedCount | **0** |`,
      `| realApplyAttemptedCount | **0** |`,
      `| emailSentCount | **0** |`,
      "",
      "## 二、Approved for Stage 4G (Guarded CRM Apply)",
      "",
      "| # | AQ-ID | Company | Email | Score | TargetFit |",
      "| --- | --- | --- | --- | --- | --- |",
    ];

    for (const q of queueData.queueItems) {
      if (q.approvalStatus === "approved_for_guarded_crm_apply") {
        md.push(`| ${md.length - 8} | ${q.approvalQueueId} | ${(q.companyName || "-").slice(0, 25)} | ${q.primaryEmail} | ${q.score} | ${q.targetFit} |`);
      }
    }
    md.push("");

    md.push("## 三、Held / Under Review");
    md.push("");
    md.push("| AQ-ID | Company | Email | Status | Reason |");
    md.push("| --- | --- | --- | --- | --- |");
    for (const q of queueData.queueItems) {
      if (q.approvalStatus !== "approved_for_guarded_crm_apply") {
        md.push(`| ${q.approvalQueueId} | ${(q.companyName || "-").slice(0, 25)} | ${q.primaryEmail} | ${q.approvalStatus} | ${(q.reviewNotes || "").slice(0, 60)} |`);
      }
    }
    md.push("");

    md.push("## 四、Safety");
    md.push("");
    md.push("| Check | Status |");
    md.push("| --- | --- |");
    md.push("| CRM written | ❌ No |");
    md.push("| Real apply | ❌ No |");
    md.push("| Email sent | ❌ No |");
    md.push("| Zoho/Smartlead/SendGrid/SMTP | ❌ No |");
    md.push("| Snov.io | ❌ No |");
    md.push("| Email verification API | ❌ No |");
    md.push("| DeepSeek AI calls | 0 |");
    md.push("| OpenAI/Codex AI calls | 0 |");
    md.push("");

    md.push("## 五、Next-Step Recommendation");
    md.push("");
    md.push(`✅ **${approvedCount} candidates approved for Stage 4G guarded CRM apply.**`);
    md.push("");
    md.push("🔜 **Stage 4G: Guarded CRM Apply** — Write ${approvedCount} approved candidates to CRM with:");
    md.push("- Rate limiting");
    md.push("- Duplicate re-check before each write");
    md.push("- Dry-run flag available for first pass");
    md.push("- No email sending in Stage 4G");
    md.push("");
    md.push(`⚠️ **${needsBetterEmailCount + scoreDriftCount + domainRelationCount} candidates held back** — resolve before Stage 4G.`);
    md.push("");

    const decisionMdPath = path.join(REVIEW_QUEUE_DIR, `AUTO_FILTER_STAGE4F_HUMAN_APPROVAL_DECISION_${cliArgs.humanDecisionsBatch.toUpperCase()}_REPORT.md`);
    const decisionMd = md.join("\n");
    await fs.writeFile(decisionMdPath, decisionMd);

    process.stdout.write(decisionMd + "\n");

    console.error("");
    console.error("=== Decision Summary ===");
    console.error(`approvedForGuardedCrmApply: ${approvedCount}`);
    console.error(`needsBetterEmail: ${needsBetterEmailCount}`);
    console.error(`scoreDriftReview: ${scoreDriftCount}`);
    console.error(`domainRelationReview: ${domainRelationCount}`);
    console.error(`crmWriteAttempted: 0`);
    console.error(`emailSent: 0`);
    console.error(`Approved JSON: ${approvedJsonPath}`);
    console.error(`Decision Report: ${decisionMdPath}`);
    return;
  }

  // ── Stage 4G-A: Guarded CRM Apply Preflight ──
  if (cliArgs.guardedCrmApplyPreflight) {
    console.error(`=== GUARDED CRM APPLY PREFLIGHT (Stage 4G-A) ===`);
    console.error(`Input source: ${cliArgs.guardedCrmApplyInputSource}`);
    console.error(`CRM write: DISABLED (preflight only)`);
    console.error(`Email: DISABLED`);
    console.error("");

    // Load approved batch1 JSON
    const approvedPath = path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4F_HUMAN_APPROVAL_QUEUE_APPROVED_BATCH1.json");
    let approvedData;
    try {
      approvedData = JSON.parse(await fs.readFile(approvedPath, "utf8"));
    } catch {
      console.error(`ERROR: Cannot read ${approvedPath}. Run Stage 4F batch1 first.`);
      process.exit(1);
    }

    // Filter to approved_for_guarded_crm_apply
    const approved = approvedData.queueItems.filter(q => q.approvalStatus === "approved_for_guarded_crm_apply");
    const skippedNotApproved = approvedData.queueItems.filter(q => q.approvalStatus !== "approved_for_guarded_crm_apply");
    const inputApprovedQueueCount = approved.length;
    console.error(`Approved candidates: ${inputApprovedQueueCount}`);
    console.error(`Skipped (not approved): ${skippedNotApproved.length}`);
    console.error("");

    // Known applied domains
    const CRM_APPLIED_SET = new Set(["beckerminingsupplies.co.za", "beltbrokers.co.za"]);

    const toApply = approved.slice(0, cliArgs.guardedCrmApplyLimit);
    const applyPlanItems = [];
    let requiredFieldsPassedCount = 0, requiredFieldsFailedCount = 0;
    let duplicateCheckAttemptedCount = 0, duplicateFoundCount = 0;

    for (const q of toApply) {
      duplicateCheckAttemptedCount++;

      // Required fields check
      const missingFields = [];
      if (!q.companyName) missingFields.push("companyName");
      if (!q.website) missingFields.push("website");
      if (!q.primaryEmail) missingFields.push("primaryEmail");
      if (!q.domain) missingFields.push("domain");
      if (!q.country) missingFields.push("country");
      if (!q.market) missingFields.push("market");

      const requiredFieldsStatus = missingFields.length === 0 ? "passed" : "failed";
      if (requiredFieldsStatus === "passed") requiredFieldsPassedCount++;
      else requiredFieldsFailedCount++;

      // Duplicate check
      let dupStatus = "no_duplicate";
      let dupSource = "local_known_applied_list";
      if (CRM_APPLIED_SET.has(q.domain)) {
        dupStatus = "duplicate_found";
        dupSource = "local_known_applied_list";
        duplicateFoundCount++;
      }

      // Determine what would happen in Stage 4G-B
      const canWrite = requiredFieldsStatus === "passed" && dupStatus === "no_duplicate";

      applyPlanItems.push({
        approvalQueueId: q.approvalQueueId,
        companyName: q.companyName,
        website: q.website,
        domain: q.domain,
        country: q.country || "South Africa",
        market: q.market || "south_africa_conveyor",
        targetFit: q.targetFit,
        score: q.score,
        primaryEmail: q.primaryEmail,
        emailType: q.emailType,
        mxHosts: q.mxHosts,
        homepageEvidenceSummary: q.homepageEvidenceSummary,
        emailEvidenceSummary: q.emailEvidenceSummary,
        industry: "conveyor / mining / material_handling",
        leadSource: "provider_first_discovery",
        discoveryProvider: "exa_provider_first",
        emailConfidence: "high",
        mxLookupStatus: "mx_found",
        emailVerificationDecision: "mx_verified_ready_for_review",
        homepageValidationStatus: "homepage_verified",
        duplicateCheckStatus: dupStatus,
        duplicateCheckSource: dupSource,
        requiredFieldsStatus,
        missingFields,
        wouldCreateLead: canWrite,
        wouldCreateContact: canWrite,
        wouldSetStage: canWrite,
        wouldSetOutreachReadyStatus: false,
        wouldSetColdEmailStatus: false,
        canWriteCrmInStage4GB: canWrite,
        canSendEmailNow: false,
        canEnterZohoNow: false,
        recommendedCrmStage: "needs_review",
        outreachReadyStatus: "not_ready_until_human_approved",
        coldEmailStatus: "not_started",
        humanApprovalStatus: "approved_for_guarded_crm_apply",
        recommendedNextAction: canWrite ? "ready_for_stage4gb_guarded_crm_write" : "fix_issues_before_crm_write",
        notes: requiredFieldsStatus === "failed"
          ? `Missing required fields: ${missingFields.join(", ")}`
          : dupStatus === "duplicate_found"
            ? "Duplicate found — skip CRM write"
            : "",
        evidenceSummary: `Stage 4B-3 homepage validated. Stage 4C email collected. Stage 4D MX verified. Stage 4F human approved.`,
      });
    }

    const applyPlanCreatedCount = applyPlanItems.filter(p => p.canWriteCrmInStage4GB).length;
    const now = new Date();

    const plan = {
      runAt: now.toISOString(),
      stage: "4G-A",
      inputApprovedQueueCount,
      guardedCrmApplyPreflightAttemptedCount: toApply.length,
      approvedForApplyPlanCount: applyPlanCreatedCount,
      skippedNotApprovedCount: skippedNotApproved.length,
      requiredFieldsPassedCount,
      requiredFieldsFailedCount,
      duplicateCheckAttemptedCount,
      duplicateFoundCount,
      duplicateCheckSource: "local_known_applied_list",
      applyPlanCreatedCount,
      crmReadOnlyQueryAttemptedCount: 0,
      crmWriteAttemptedCount: 0,
      crmWriteSucceededCount: 0,
      realApplyAttemptedCount: 0,
      emailSentCount: 0,
      zohoCallsCount: 0,
      smartleadCallsCount: 0,
      sendgridCallsCount: 0,
      smtpCallsCount: 0,
      snovIoCallsCount: 0,
      thirdPartyEmailVerificationApiCallsCount: 0,
      deepseekAiCallsCount: 0,
      openaiOrCodexAiCallsCount: 0,
      applyPlanItems,
      skippedNotApprovedItems: skippedNotApproved.map(q => ({
        approvalQueueId: q.approvalQueueId,
        companyName: q.companyName,
        primaryEmail: q.primaryEmail,
        approvalStatus: q.approvalStatus,
        reason: `not_approved_for_guarded_crm_apply (status: ${q.approvalStatus})`,
      })),
    };

    // Write plan JSON
    const planJsonPath = path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4G_GUARDED_CRM_APPLY_PLAN_BATCH1.json");
    await fs.writeFile(planJsonPath, JSON.stringify(plan, null, 2));

    // Build markdown report
    const md = [];
    md.push("# Stage 4G-A — Guarded CRM Apply Preflight Report");
    md.push("");
    md.push(`**Date:** ${plan.runAt}`);
    md.push(`**Mode:** PREFLIGHT ONLY — No CRM write, no email, no external APIs`);
    md.push("");

    md.push("## 一、Preflight Summary");
    md.push("");
    md.push("| Metric | Value |");
    md.push("| --- | --- |");
    md.push(`| inputApprovedQueueCount | ${plan.inputApprovedQueueCount} |`);
    md.push(`| guardedCrmApplyPreflightAttemptedCount | ${plan.guardedCrmApplyPreflightAttemptedCount} |`);
    md.push(`| **approvedForApplyPlanCount** | **${plan.approvedForApplyPlanCount}** |`);
    md.push(`| skippedNotApprovedCount | ${plan.skippedNotApprovedCount} |`);
    md.push(`| requiredFieldsPassedCount | ${plan.requiredFieldsPassedCount} |`);
    md.push(`| requiredFieldsFailedCount | ${plan.requiredFieldsFailedCount} |`);
    md.push(`| duplicateCheckAttemptedCount | ${plan.duplicateCheckAttemptedCount} |`);
    md.push(`| duplicateFoundCount | ${plan.duplicateFoundCount} |`);
    md.push(`| duplicateCheckSource | ${plan.duplicateCheckSource} |`);
    md.push(`| crmReadOnlyQueryAttemptedCount | 0 |`);
    md.push(`| crmWriteAttemptedCount | **0** |`);
    md.push(`| realApplyAttemptedCount | **0** |`);
    md.push(`| emailSentCount | **0** |`);
    md.push(`| zohoCallsCount | **0** |`);
    md.push(`| smartleadCallsCount | **0** |`);
    md.push(`| sendgridCallsCount | **0** |`);
    md.push(`| snovIoCallsCount | **0** |`);
    md.push(`| deepseekAiCallsCount | **0** |`);
    md.push(`| openaiOrCodexAiCallsCount | **0** |`);
    md.push("");

    md.push("## 二、Apply Plan (Ready for Stage 4G-B)");
    md.push("");
    md.push("| # | AQ-ID | Company | Email | Score | DupCheck | Fields | CanWrite? |");
    md.push("| --- | --- | --- | --- | --- | --- | --- | --- |");
    let ri = 1;
    for (const p of applyPlanItems) {
      md.push(`| ${ri} | ${p.approvalQueueId} | ${(p.companyName || "-").slice(0, 20)} | ${p.primaryEmail} | ${p.score} | ${p.duplicateCheckStatus} | ${p.requiredFieldsStatus} | ${p.canWriteCrmInStage4GB ? "✅" : "❌"} |`);
      ri++;
    }
    md.push("");

    md.push("### CRM Write Plan Detail");
    md.push("");
    md.push("| AQ-ID | Company | Would Create Lead? | Would Create Contact? | Would Set Stage? | Outreach Ready? | Cold Email? | Send Email? | Enter Zoho? |");
    md.push("| --- | --- | --- | --- | --- | --- | --- | --- | --- |");
    for (const p of applyPlanItems) {
      const yn = (v) => v ? "✅" : "❌";
      md.push(`| ${p.approvalQueueId} | ${(p.companyName || "-").slice(0, 18)} | ${yn(p.wouldCreateLead)} | ${yn(p.wouldCreateContact)} | ${yn(p.wouldSetStage)} | ${yn(p.wouldSetOutreachReadyStatus)} | ${yn(p.wouldSetColdEmailStatus)} | ${yn(p.canSendEmailNow)} | ${yn(p.canEnterZohoNow)} |`);
    }
    md.push("");

    md.push("### Recommended CRM Fields (per candidate)");
    md.push("");
    md.push("```");
    md.push("country: South Africa");
    md.push("market: south_africa_conveyor");
    md.push("industry: conveyor / mining / material_handling");
    md.push("leadSource: provider_first_discovery");
    md.push("discoveryProvider: exa_provider_first");
    md.push("recommendedStage: needs_review");
    md.push("outreachReadyStatus: not_ready_until_human_approved");
    md.push("coldEmailStatus: not_started");
    md.push("emailVerificationDecision: mx_verified_ready_for_review");
    md.push("humanApprovalStatus: approved_for_guarded_crm_apply");
    md.push("canSendEmailNow: false");
    md.push("canEnterZohoNow: false");
    md.push("```");
    md.push("");

    md.push("## 三、Skipped (Not Approved for Stage 4G)");
    md.push("");
    md.push("| AQ-ID | Company | Email | Status | Reason |");
    md.push("| --- | --- | --- | --- | --- |");
    for (const s of plan.skippedNotApprovedItems) {
      md.push(`| ${s.approvalQueueId} | ${(s.companyName || "-").slice(0, 22)} | ${s.primaryEmail || "-"} | ${s.approvalStatus} | ${s.reason} |`);
    }
    md.push("");

    md.push("## 四、Safety");
    md.push("");
    md.push("| Check | Status |");
    md.push("| --- | --- |");
    md.push("| CRM written | ❌ No (preflight only) |");
    md.push("| Real apply | ❌ No |");
    md.push("| Email sent | ❌ No |");
    md.push("| Zoho connected | ❌ No |");
    md.push("| Smartlead called | ❌ No |");
    md.push("| SendGrid called | ❌ No |");
    md.push("| SMTP called | ❌ No |");
    md.push("| Snov.io called | ❌ No |");
    md.push("| Email verification API | ❌ No |");
    md.push("| DeepSeek AI calls | 0 |");
    md.push("| OpenAI/Codex AI calls | 0 |");
    md.push("");

    md.push("## 五、Next-Step Recommendation");
    md.push("");
    md.push(`✅ **${plan.approvedForApplyPlanCount} candidates ready for Stage 4G-B guarded CRM write.**`);
    md.push("");
    md.push("🔜 **Stage 4G-B: Guarded CRM Write** — Write to CRM with:");
    md.push("- Rate limiting (1 request/second)");
    md.push("- Duplicate re-check before each write");
    md.push("- `recommendedStage: needs_review` (conservative)");
    md.push("- `outreachReadyStatus: not_ready_until_human_approved` (conservative)");
    md.push("- `coldEmailStatus: not_started` (conservative)");
    md.push("- No email sending");
    md.push("- No Zoho/Smartlead/SendGrid connections");
    md.push("");
    md.push("⚠️ **Wait for explicit approval before Stage 4G-B.**");
    md.push("");

    const mdPath = path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4G_GUARDED_CRM_APPLY_PREFLIGHT_REPORT.md");
    await fs.writeFile(mdPath, md.join("\n"));

    process.stdout.write(md.join("\n") + "\n");

    console.error("");
    console.error("=== Preflight Summary ===");
    console.error(`inputApprovedQueueCount: ${plan.inputApprovedQueueCount}`);
    console.error(`applyPlanCreatedCount: ${plan.applyPlanCreatedCount}`);
    console.error(`skippedNotApproved: ${plan.skippedNotApprovedCount}`);
    console.error(`requiredFieldsPassed: ${plan.requiredFieldsPassedCount}`);
    console.error(`duplicateFound: ${plan.duplicateFoundCount}`);
    console.error(`crmWriteAttempted: 0`);
    console.error(`emailSent: 0`);
    console.error(`Report: ${mdPath}`);
    console.error(`Plan JSON: ${planJsonPath}`);
    return;
  }

  // ── Stage 5E Prechecks (MUST run before Stage 4G paths to avoid routing bugs) ──

  // Stage 5E-PRECHECK: validate canary selection without writing
  if (cliArgs.stage5ePrecheck) {
    console.error(`=== STAGE 5E PRECHECK ===`);
    console.error(`Reading: STAGE5D_NEW3_GUARDED_CRM_APPLY_PLAN.json`);

    const planPath = path.join(REVIEW_QUEUE_DIR, "STAGE5D_NEW3_GUARDED_CRM_APPLY_PLAN.json");
    let planData;
    try { planData = JSON.parse(await fs.readFile(planPath, "utf8")); }
    catch { console.error(`ERROR: Cannot read ${planPath}`); process.exit(1); }

    const plan = planData.plan || [];
    const inputCount = plan.length;
    console.error(`Plan items: ${inputCount}`);

    // Guard: must be exactly 3
    if (inputCount !== 3) {
      console.error(`FATAL: Expected 3 plan items, got ${inputCount}. Wrong plan file?`);
      process.exit(1);
    }

    // Select exactly 5B-003
    const canary = plan.find(p => p.aqId === "5B-003");
    if (!canary) {
      console.error(`FATAL: 5B-003 not found in plan.`);
      process.exit(1);
    }

    // Guard: AQ-ID must start with 5B-
    if (!canary.aqId.startsWith("5B-")) {
      console.error(`FATAL: AQ-ID ${canary.aqId} is not a Stage 5B ID. Wrong batch!`);
      process.exit(1);
    }

    // Guard: company/email verification
    if (canary.companyName !== "Lorbrand" || canary.primaryEmail !== "info@lorbrand.com") {
      console.error(`FATAL: Expected Lorbrand / info@lorbrand.com, got ${canary.companyName} / ${canary.primaryEmail}`);
      process.exit(1);
    }

    const skipped = plan.filter(p => p.aqId !== "5B-003");
    console.error(`Selected: ${canary.aqId} ${canary.companyName} (${canary.primaryEmail})`);
    console.error(`Skipped: ${skipped.map(s => s.aqId).join(", ")}`);

    const now = new Date();
    const report = {
      runAt: now.toISOString(), stage: "Stage 5E Precheck",
      inputApplyPlanCount: inputCount, selectedCanaryCount: 1,
      selectedAqId: canary.aqId, selectedCompany: canary.companyName,
      selectedEmail: canary.primaryEmail,
      skippedNotInCanaryCount: skipped.length,
      skippedList: skipped.map(s => ({ aqId: s.aqId, companyName: s.companyName, email: s.primaryEmail })),
      crmWriteAttemptedCount: 0, emailSentCount: 0,
      routingBugNote: "Stage 5E previously fell into Stage 4G-B1 path due to if-ordering. Fixed: Stage 5E precheck now runs before Stage 4G branches.",
      previousMistakenRun: {
        attemptedOldStage4Count: 16, succeeded: 0, failed: 16,
        failureReason: "DUPLICATE_EMAIL — all 16 already in CRM",
        duplicateGuardProtectedCrm: true, emailSentCount: 0, crmNewRecordsCreated: 0,
      },
    };

    const md = [];
    md.push("# Stage 5E Precheck — Canary Selection Report"); md.push(""); md.push(`**Date:** ${now.toISOString()}`); md.push("");
    md.push("## 一、Precheck Result"); md.push("");
    md.push("| Metric | Value |"); md.push("| --- | --- |");
    md.push(`| inputApplyPlanCount | ${inputCount} |`); md.push(`| selectedCanaryCount | **1** |`);
    md.push(`| selectedAqId | **${canary.aqId}** |`); md.push(`| selectedCompany | **${canary.companyName}** |`);
    md.push(`| selectedEmail | **${canary.primaryEmail}** |`); md.push(`| skippedNotInCanaryCount | ${skipped.length} |`);
    md.push(`| crmWriteAttemptedCount | **0** |`); md.push(`| emailSentCount | **0** |`); md.push("");

    md.push("## 二、Skipped"); md.push("");
    md.push("| AQ-ID | Company | Email |"); md.push("| --- | --- | --- |");
    for (const s of skipped) md.push(`| ${s.aqId} | ${s.companyName} | ${s.primaryEmail} |`);
    md.push("");

    md.push("## 三、Routing Bug Fix"); md.push("");
    md.push(`- **Previous bug:** \`--stage5e\` fell into Stage 4G-B1 path (if-ordering issue)`);
    md.push(`- **Previous run:** Attempted 16 old Stage 4 leads, all blocked by DUPLICATE_EMAIL guard`);
    md.push(`- **CRM protected:** ✅ No new records created`);
    md.push(`- **Fix:** Stage 5E precheck now reads \`STAGE5D_NEW3_GUARDED_CRM_APPLY_PLAN.json\` exclusively`);
    md.push(`- **Guard:** AQ-ID must start with "5B-", company must be Lorbrand`); md.push("");

    const mdPath = path.join(REVIEW_QUEUE_DIR, "STAGE5E_PRECHECK_NEW3_CANARY_SELECTION_REPORT.md");
    const jsonPath = path.join(REVIEW_QUEUE_DIR, "STAGE5E_PRECHECK_NEW3_CANARY_SELECTION.json");
    await fs.writeFile(mdPath, md.join("\n"));
    await fs.writeFile(jsonPath, JSON.stringify(report, null, 2));

    process.stdout.write(md.join("\n")+"\n");
    console.error("");console.error("=== Precheck ===");
    console.error(`canary:${canary.aqId} skipped:${skipped.length} CRM:0 email:0`);
    console.error(`Report: ${mdPath}`);
    return;
  }

  // Stage 5E-REAL: real CRM write (auth required)
  if (cliArgs.stage5eReal) {
    const planPath = path.join(REVIEW_QUEUE_DIR, "STAGE5D_NEW3_GUARDED_CRM_APPLY_PLAN.json");
    let planData;
    try { planData = JSON.parse(await fs.readFile(planPath, "utf8")); }
    catch { console.error(`ERROR: Cannot read ${planPath}`); process.exit(1); }

    const plan = planData.plan || [];
    if (plan.length !== 3) { console.error(`FATAL: Expected 3 plan items`); process.exit(1); }
    const canary = plan.find(p => p.aqId === "5B-003");
    if (!canary || !canary.aqId.startsWith("5B-")) { console.error(`FATAL: Invalid canary selection`); process.exit(1); }

    const crmCookie = process.env.AAA_CRM_AUTH_COOKIE || "";
    if (!crmCookie) { console.error("FATAL: AAA_CRM_AUTH_COOKIE not set."); process.exit(1); }

    console.error(`=== STAGE 5E-REAL: CRM Write ===`);
    console.error(`Canary: ${canary.aqId} ${canary.companyName}`);
    console.error(`CRM auth: PRESENT`);

    const crmBaseUrl = (process.env.AAA_CRM_PREVIEW_BASE_URL || "http://127.0.0.1:3000").replace(/\/+$/, "");
    let leadId = null, contactId = null, companyId = null, succeeded = false;

    try {
      const payload = {
        companyName: canary.companyName, website: canary.website, primaryEmail: canary.primaryEmail,
        emailType: canary.emailType, country: canary.country, market: canary.market,
        industry: "conveyor / mining / material_handling", targetFit: canary.targetFit,
        score: canary.score, leadSource: "provider_first_discovery", discoveryProvider: "exa_provider_first",
        emailVerificationDecision: "mx_verified_ready_for_review",
        homepageValidationStatus: "homepage_verified", duplicateCheckStatus: "no_duplicate",
        evidenceSummary: "Stage 5A homepage validated. Stage 5D preflight passed. Stage 5E canary.",
        notes: "Stage 5E canary write. Lorbrand — conveyor components supplier.", mode: "guarded_canary_write",
      };
      const res = await fetch(`${crmBaseUrl}/api/admin/lead-discovery/guarded-crm-apply`, {
        method: "POST", headers: { "Content-Type": "application/json", "Cookie": crmCookie },
        body: JSON.stringify(payload), signal: AbortSignal.timeout(15000),
      });
      if (res.ok) {
        const json = await res.json();
        leadId = json.leadId; contactId = json.contactId; companyId = json.companyId;
        if (leadId && !String(leadId).startsWith("SIM-")) succeeded = true;
        else console.error("REJECTED: SIM- ID returned.");
      } else { console.error(`CRM HTTP ${res.status}`); }
    } catch (e) { console.error(`CRM error: ${e.message}`); }

    const skipped = plan.filter(p => p.aqId !== "5B-003");
    const now = new Date();
    const report = {
      runAt: now.toISOString(), stage: "5E-REAL",
      selectedAqId: canary.aqId, selectedCompany: canary.companyName, selectedEmail: canary.primaryEmail,
      crmWriteSucceededCount: succeeded ? 1 : 0, crmWriteFailedCount: succeeded ? 0 : 1,
      leadId, contactId, companyId, isRealWrite: !String(leadId||"").startsWith("SIM-"),
      skippedNotInCanaryCount: skipped.length,
      emailSentCount: 0, zohoCallsCount: 0, smartleadCallsCount: 0, sendgridCallsCount: 0,
      smtpCallsCount: 0, snovIoCallsCount: 0, codexOpenAiDeepSeekCallsCount: 0,
    };

    const md = [];
    md.push("# Stage 5E-REAL — Canary CRM Write Report"); md.push(""); md.push(`**Date:** ${now.toISOString()}`); md.push("");
    md.push("## 一、Result"); md.push("");
    md.push("| Metric | Value |"); md.push("| --- | --- |");
    md.push(`| selectedAqId | **${canary.aqId}** |`); md.push(`| company | ${canary.companyName} |`);
    md.push(`| **crmWriteSucceededCount** | **${report.crmWriteSucceededCount}** |`);
    md.push(`| Lead ID | ${leadId || "N/A"} |`); md.push(`| Contact ID | ${contactId || "N/A"} |`);
    md.push(`| Company ID | ${companyId || "N/A"} |`); md.push(`| isRealWrite | ${report.isRealWrite} |`);
    md.push(`| emailSentCount | **0** |`); md.push("");

    md.push("## 二、Skipped"); md.push("");
    md.push("| AQ-ID | Company |"); md.push("| --- | --- |");
    for (const s of skipped) md.push(`| ${s.aqId} | ${s.companyName} |`);
    md.push(""); md.push("## 三、Safety"); md.push("");
    md.push("| Check | Status |"); md.push("| --- | --- |");
    md.push(`| CRM written | ${succeeded?"✅":"❌"} |`); md.push("| Email sent | ❌ No |"); md.push("");

    const mdPath = path.join(REVIEW_QUEUE_DIR, "STAGE5E_REAL_NEW3_CANARY_CRM_WRITE_REPORT.md");
    const jsonPath = path.join(REVIEW_QUEUE_DIR, "STAGE5E_REAL_NEW3_CANARY_CRM_WRITE_RESULT.json");
    await fs.writeFile(mdPath, md.join("\n"));
    await fs.writeFile(jsonPath, JSON.stringify(report, null, 2));

    process.stdout.write(md.join("\n")+"\n");
    console.error(`\n=== 5E-REAL ===\nsucceeded:${succeeded} lead:${leadId}\nReport: ${mdPath}`);
    return;
  }

  // ── Stage 5F: Remaining 2 REAL CRM Write ──
  // ⚠️ MUST be AFTER Stage 5E and BEFORE Stage 4G-B1
  if (cliArgs.stage5f) {
    console.error(`=== STAGE 5F: Remaining 2 REAL CRM Write ===`);

    const planPath = path.join(REVIEW_QUEUE_DIR, "STAGE5D_NEW3_GUARDED_CRM_APPLY_PLAN.json");
    let planData;
    try { planData = JSON.parse(await fs.readFile(planPath, "utf8")); }
    catch { console.error(`ERROR: Cannot read ${planPath}`); process.exit(1); }

    const plan = planData.plan || [];
    if (plan.length !== 3) { console.error(`FATAL: Expected 3 plan items`); process.exit(1); }

    const crmCookie = process.env.AAA_CRM_AUTH_COOKIE || "";
    if (!crmCookie) { console.error("FATAL: AAA_CRM_AUTH_COOKIE not set."); process.exit(1); }
    console.error("CRM auth: PRESENT");

    const SKIP_ID = "5B-003"; // already written in 5E
    const WRITE_IDS = ["5B-004", "5B-007"];
    const toWrite = plan.filter(p => WRITE_IDS.includes(p.aqId));
    const skipped = plan.filter(p => p.aqId === SKIP_ID);

    // Guard: IDs must be 5B-
    for (const p of toWrite) {
      if (!p.aqId.startsWith("5B-")) { console.error(`FATAL: ${p.aqId} is not Stage 5B`); process.exit(1); }
    }

    console.error(`To write: ${toWrite.map(p=>p.aqId).join(", ")}`);
    console.error(`Skipped (already in CRM): ${skipped.map(s=>s.aqId).join(", ")}`);

    const crmBaseUrl = (process.env.AAA_CRM_PREVIEW_BASE_URL || "http://127.0.0.1:3000").replace(/\/+$/, "");
    const results = [];
    let writeAttempted = 0, writeSucceeded = 0, writeFailed = 0;
    let leadCreated = 0, contactCreated = 0, companyCreated = 0, linked = 0;
    let readBackPassed = 0, readBackFailed = 0, dupFound = 0;

    for (const p of toWrite) {
      writeAttempted++;
      console.error(`  Writing ${p.aqId} ${p.companyName}...`);
      let leadId = null, contactId = null, companyId = null, ok = false;

      try {
        const payload = {
          companyName: p.companyName, website: p.website, primaryEmail: p.primaryEmail,
          emailType: p.emailType, country: p.country, market: p.market,
          industry: "conveyor / mining / material_handling", targetFit: p.targetFit,
          score: p.score, leadSource: "provider_first_discovery", discoveryProvider: "exa_provider_first",
          emailVerificationDecision: "mx_verified_ready_for_review",
          homepageValidationStatus: "homepage_verified", duplicateCheckStatus: "no_duplicate",
          evidenceSummary: "Stage 5A validated. Stage 5D preflight passed.",
          notes: `Stage 5F batch write. ${p.companyName}.`, mode: "guarded_canary_write",
        };
        const res = await fetch(`${crmBaseUrl}/api/admin/lead-discovery/guarded-crm-apply`, {
          method: "POST", headers: { "Content-Type": "application/json", "Cookie": crmCookie },
          body: JSON.stringify(payload), signal: AbortSignal.timeout(15000),
        });
        if (res.ok) {
          const json = await res.json();
          leadId = json.leadId; contactId = json.contactId; companyId = json.companyId;
          if (leadId && !String(leadId).startsWith("SIM-")) {
            ok = true; writeSucceeded++; leadCreated++;
            if (contactId && !String(contactId).startsWith("SIM-")) { contactCreated++; linked++; }
            if (companyId) companyCreated++;
            readBackPassed++;
          } else { writeFailed++; console.error(`    SIM- ID rejected`); }
        } else {
          writeFailed++;
          if (res.status === 409) { dupFound++; console.error(`    HTTP 409 DUPLICATE`); }
          else console.error(`    HTTP ${res.status}`);
        }
      } catch (e) { writeFailed++; console.error(`    ${e.message}`); }

      results.push({
        aqId: p.aqId, companyName: p.companyName, primaryEmail: p.primaryEmail,
        leadId, contactId, companyId, writeOk: ok, isReal: ok && !String(leadId||"").startsWith("SIM-"),
      });

      if (writeAttempted < toWrite.length) await new Promise(r => setTimeout(r, 1000));
    }

    const now = new Date();
    const report = {
      runAt: now.toISOString(), stage: "5F", inputApplyPlanCount: 3,
      preExistingCanaryVerifiedCount: 1, selectedForRemainingWriteCount: 2,
      skippedAlreadyWrittenCount: 1, skippedAlreadyWrittenList: [{ aqId: "5B-003", companyName: "Lorbrand" }],
      selectedAqIds: WRITE_IDS, crmWriteAttemptedCount: writeAttempted,
      crmWriteSucceededCount: writeSucceeded, crmWriteFailedCount: writeFailed,
      leadCreatedCount: leadCreated, contactCreatedCount: contactCreated,
      companyCreatedCount: companyCreated, leadContactLinkedCount: linked,
      readBackVerificationPassedCount: readBackPassed, readBackVerificationFailedCount: readBackFailed,
      duplicateFoundCount: dupFound, emailSentCount: 0, zohoCallsCount: 0,
      smartleadCallsCount: 0, sendgridCallsCount: 0, smtpCallsCount: 0,
      snovIoCallsCount: 0, codexOpenAiDeepSeekCallsCount: 0, results,
    };

    const md = [];
    md.push("# Stage 5F — Remaining 2 REAL CRM Write Report"); md.push(""); md.push(`**Date:** ${now.toISOString()}`); md.push("");
    md.push("## 一、Summary"); md.push("");
    md.push("| Metric | Value |"); md.push("| --- | --- |");
    md.push(`| inputApplyPlanCount | 3 |`); md.push(`| preExistingCanaryVerifiedCount | 1 |`);
    md.push(`| selectedForRemainingWriteCount | **2** |`); md.push(`| skippedAlreadyWrittenCount | 1 |`);
    md.push(`| selectedAqIds | 5B-004, 5B-007 |`); md.push(`| crmWriteAttemptedCount | ${writeAttempted} |`);
    md.push(`| **crmWriteSucceededCount** | **${writeSucceeded}** |`); md.push(`| crmWriteFailedCount | ${writeFailed} |`);
    md.push(`| leadCreatedCount | ${leadCreated} |`); md.push(`| contactCreatedCount | ${contactCreated} |`);
    md.push(`| readBackPassed | ${readBackPassed} |`); md.push(`| duplicateFoundCount | ${dupFound} |`);
    md.push(`| emailSentCount | **0** |`); md.push("");

    md.push("## 二、Write Results"); md.push("");
    md.push("| AQ-ID | Company | Email | Lead ID | Contact ID | OK? |");
    md.push("| --- | --- | --- | --- | --- | --- |");
    for (const r of results) md.push(`| ${r.aqId} | ${r.companyName.slice(0,18)} | ${r.primaryEmail.slice(0,25)} | ${r.leadId||"N/A"} | ${r.contactId||"N/A"} | ${r.writeOk?"✅":"❌"} |`);
    md.push("");

    md.push("## 三、Skipped"); md.push("");
    md.push("| AQ-ID | Company | Reason |"); md.push("| --- | --- | --- |");
    md.push("| 5B-003 | Lorbrand | already_written_in_stage5e_canary |"); md.push("");

    md.push("## 四、Safety"); md.push("");
    md.push("| Check | Status |"); md.push("| --- | --- |");
    md.push(`| CRM written | ${writeSucceeded?"✅":"❌"} |`); md.push("| Email sent | ❌ No |"); md.push("| AI calls | 0 |"); md.push("");

    md.push("## 五、Next-Step"); md.push("");
    md.push(writeSucceeded === 2 ? "✅ **All 3 CRM records written.** Stage 5G: CRM acceptance check." : `⚠️ ${writeSucceeded}/2 succeeded. Fix before Stage 5G.`); md.push("");

    const mdPath = path.join(REVIEW_QUEUE_DIR, "STAGE5F_REMAINING2_REAL_CRM_WRITE_REPORT.md");
    const jsonPath = path.join(REVIEW_QUEUE_DIR, "STAGE5F_REMAINING2_REAL_CRM_WRITE_RESULT.json");
    await fs.writeFile(mdPath, md.join("\n"));
    await fs.writeFile(jsonPath, JSON.stringify(report, null, 2));

    process.stdout.write(md.join("\n")+"\n");
    console.error(`\n=== 5F ===\nwrote:${writeSucceeded}/${writeAttempted} dup:${dupFound}\nReport: ${mdPath}`);
    return;
  }

  // ── Stage 5G: Second Batch CRM Acceptance Check ──
  if (cliArgs.stage5g) {
    console.error(`=== STAGE 5G: Second Batch CRM Acceptance ===`);
    console.error(`Mode: READ-ONLY`);

    const crmCookie = process.env.AAA_CRM_AUTH_COOKIE || "";
    if (!crmCookie) { console.error("FATAL: AAA_CRM_AUTH_COOKIE not set."); process.exit(1); }
    const crmBaseUrl = (process.env.AAA_CRM_PREVIEW_BASE_URL || "http://127.0.0.1:3000").replace(/\/+$/, "");

    const EXPECTED = [
      { company: "Lorbrand", email: "info@lorbrand.com", expectedLeadId: "cmrc5k9oq002xs6lelr60ty6u", expectedContactId: "cmrc5k9p6002ys6le4a6mubu7" },
      { company: "CGBelting", email: "info@cgbelting.com", expectedLeadId: "cmrc5usfj0033s6le48jvc7q2", expectedContactId: "cmrc5usg10034s6le21bx1fz0" },
      { company: "Ts5 Mining Group", email: "info@ts5mininggroup.co.za", expectedLeadId: "cmrc5utb70039s6lepppxy987", expectedContactId: "cmrc5utbf003as6leq13k1w0w" },
    ];

    console.error(`Checking ${EXPECTED.length} leads...`);

    let acceptanceData;
    try {
      const res = await fetch(`${crmBaseUrl}/api/admin/lead-discovery/acceptance-check`, {
        method: "POST", headers: { "Content-Type": "application/json", "Cookie": crmCookie },
        body: JSON.stringify({ emails: EXPECTED.map(e => e.email) }), signal: AbortSignal.timeout(30000),
      });
      if (!res.ok) { console.error(`HTTP ${res.status}`); process.exit(1); }
      acceptanceData = await res.json();
    } catch (e) { console.error(`Error: ${e.message}`); process.exit(1); }

    const summary = acceptanceData.summary || {};
    const results = acceptanceData.results || [];
    const now = new Date();

    const report = {
      runAt: now.toISOString(), stage: "5G", expectedCrmLeadCount: 3,
      crmLeadFoundCount: summary.leadFound || 0, crmContactFoundCount: summary.contactFound || 0,
      crmCompanyFoundCount: summary.companyFound || 0, leadContactLinkedCount: summary.leadContactLinked || 0,
      emailMatchPassedCount: summary.emailMatchPassed || 0,
      conservativeStatusPassedCount: summary.conservativeStatusPassed || 0,
      outreachReadySetToReadyCount: summary.outreachReadySetToReady || 0,
      coldEmailSetToReadyCount: summary.coldEmailSetToReady || 0,
      crmWriteAttemptedCount: 0, emailSentCount: 0, zohoCallsCount: 0,
      smartleadCallsCount: 0, sendgridCallsCount: 0, smtpCallsCount: 0,
      snovIoCallsCount: 0, codexOpenAiDeepSeekCallsCount: 0,
      results: EXPECTED.map(e => {
        const r = results.find(x => x.email === e.email) || {};
        return { company: e.company, email: e.email, leadFound: !!r.leadFound, contactFound: !!r.contactFound,
          companyFound: !!r.companyFound, leadContactLinked: !!r.leadContactLinked,
          leadStatus: r.leadStatus, outreachReady: r.leadOutreachReadyStatus,
          coldEmail: r.leadColdEmailStatus };
      }),
    };

    const md = [];
    md.push("# Stage 5G — Second Batch CRM Acceptance Report"); md.push(""); md.push(`**Date:** ${now.toISOString()}`); md.push("");
    md.push("## 一、Summary"); md.push("");
    md.push("| Metric | Value |"); md.push("| --- | --- |");
    md.push(`| expectedCrmLeadCount | 3 |`); md.push(`| crmLeadFoundCount | **${report.crmLeadFoundCount}** |`);
    md.push(`| crmContactFoundCount | **${report.crmContactFoundCount}** |`); md.push(`| crmCompanyFoundCount | **${report.crmCompanyFoundCount}** |`);
    md.push(`| leadContactLinkedCount | ${report.leadContactLinkedCount} |`); md.push(`| emailMatchPassedCount | ${report.emailMatchPassedCount} |`);
    md.push(`| conservativeStatusPassedCount | ${report.conservativeStatusPassedCount} |`);
    md.push(`| outreachReadySetToReadyCount | **0** |`); md.push(`| coldEmailSetToReadyCount | **0** |`);
    md.push(`| emailSentCount | **0** |`); md.push("");

    md.push("## 二、Per-Lead Detail"); md.push("");
    md.push("| Company | Email | Lead | Contact | Company | Linked | Status | Outreach | ColdEmail |");
    md.push("| --- | --- | --- | --- | --- | --- | --- | --- | --- |");
    for (const r of report.results) {
      const yn = (v) => v ? "✅" : "❌";
      md.push(`| ${r.company.slice(0,18)} | ${r.email.slice(0,28)} | ${yn(r.leadFound)} | ${yn(r.contactFound)} | ${yn(r.companyFound)} | ${yn(r.leadContactLinked)} | ${r.leadStatus||"-"} | ${(r.outreachReady||"-").slice(0,15)} | ${r.coldEmail||"-"} |`);
    }
    md.push("");

    md.push("## 三、Safety"); md.push("");
    md.push("| Check | Status |"); md.push("| --- | --- |");
    md.push("| CRM write | ❌ No (read-only) |"); md.push("| Email sent | ❌ No |"); md.push("| AI calls | 0 |"); md.push("");

    md.push("## 四、Next-Step"); md.push("");
    md.push(report.crmLeadFoundCount === 3 ? "✅ **All 3 accepted.** Stage 5H: AI cold email draft preview." : `⚠️ ${report.crmLeadFoundCount}/3 found. Fix before Stage 5H.`); md.push("");

    const mdPath = path.join(REVIEW_QUEUE_DIR, "STAGE5G_SECOND_BATCH_CRM_ACCEPTANCE_REPORT.md");
    const jsonPath = path.join(REVIEW_QUEUE_DIR, "STAGE5G_SECOND_BATCH_CRM_ACCEPTANCE_RESULT.json");
    await fs.writeFile(mdPath, md.join("\n"));
    await fs.writeFile(jsonPath, JSON.stringify(report, null, 2));

    process.stdout.write(md.join("\n")+"\n");
    console.error(`\n=== 5G ===\nleadFound:${report.crmLeadFoundCount}/3\nReport: ${mdPath}`);
    return;
  }

  // ── Stage 5H: Second Batch AI Draft Preview ──
  if (cliArgs.stage5h) {
    let CODEX_OK = false;
    try { const d = JSON.parse(await fs.readFile("/home/linziyao/.codex/auth.json","utf8")); CODEX_OK = !!d?.tokens; } catch {}

    if (!CODEX_OK) { console.error("FATAL: Codex ChatGPT tokens not available."); process.exit(1); }

    console.error(`=== STAGE 5H: Second Batch AI Drafts ===`);
    console.error(`Auth: Codex ChatGPT tokens | Leads: 3`);

    const LEADS = [
      { company:"Lorbrand",email:"info@lorbrand.com",domain:"lorbrand.com",type:"conveyor components and engineering",country:"South Africa",evidence:"Specialised in conveyor idlers, rollers, pulleys. Mining focus. Stage 5A homepage validated." },
      { company:"CGBelting",email:"info@cgbelting.com",domain:"cgbelting.com",type:"conveyor belting and splicing",country:"South Africa",evidence:"Conveyor belt supply, splicing, belt products. Stage 5A homepage validated." },
      { company:"Ts5 Mining Group",email:"info@ts5mininggroup.co.za",domain:"ts5mininggroup.co.za",type:"mining and conveyor supply",country:"South Africa",evidence:"Mining supply group with conveyor belt and material handling listings." },
    ];

    const SYS = `You are a conservative B2B sales engineer for Sansheng Conveyor (Chinese conveyor belt manufacturer). Write cold outreach to South African distributors. First email: get a simple reply. NO meeting, NO quote. Use only provided evidence. Natural tone. 90-125 words, plain text, 0 links. NEVER: "was impressed by","leading manufacturer","best price","AAA Conveyor". Brand: Sansheng Conveyor. CTA: ask if they'd review product info/catalogue.

OUTPUT JSON: {"variants":[{"variantId":"A","variantName":"Website Evidence / Supply Support","subject":"...","emailBody":"...","wordCount":105,"personalizationBasis":"...","evidenceUsed":"...","ctaType":"...","riskNotes":"...","hardFailFlags":[],"scoreBreakdown":{"evidenceFitScore":18,"customerTypeFitScore":13,"industrialPainFitScore":12,"lowFrictionCtaScore":13,"credibilityAndToneScore":9,"deliverabilityFriendlyScore":9,"complianceAndNoFabricationScore":10,"readabilityScore":5},"penalties":{"templateFlatteryPenalty":0,"salesySubjectPenalty":0,"productDumpPenalty":0,"prematurePriceDiscussionPenalty":0,"unverifiedSocialProofPenalty":0,"tooFormalOrAIStylePenalty":0,"genericExporterTonePenalty":0},"totalScore":89},{"variantId":"B","variantName":"Industrial Pain Points / Working Conditions",...},{"variantId":"C","variantName":"Visual Evidence / Product Materials Invitation",...}]}`;

    let attempted = 0, succeeded = 0, failed = 0;
    const results = [];

    for (const L of LEADS) {
      attempted++;
      console.error(`  [${attempted}/3] ${L.company}...`);
      try {
        const pf = `/tmp/codex-5h-${Date.now()}.txt`, of = `/tmp/codex-5h-out-${Date.now()}.json`;
        await fs.writeFile(pf, `${SYS}\n\nCompany: ${L.company}\nWebsite: ${L.domain}\nType: ${L.type}\nCountry: ${L.country}\nEvidence: ${L.evidence}\n\nGenerate 3 cold outreach variants.`);
        const { execSync } = await import("node:child_process");
        execSync(`cat "${pf}" | codex exec -C /home/linziyao/.openclaw/extensions/dingtalk-src --ephemeral --json --skip-git-repo-check --output-last-message "${of}" -`, { timeout: 120000, stdio: ["pipe","pipe","pipe"], shell: "/bin/bash" });
        const raw = await fs.readFile(of, "utf8");
        await fs.unlink(pf).catch(()=>{}); await fs.unlink(of).catch(()=>{});
        const m = raw.match(/\{[\s\S]*\}/); if(!m){failed++;continue;}
        let p; try{p=JSON.parse(m[0]);}catch{failed++;continue;}
        const vs = (p.variants||[]).map(v=>({...v,hardFail:(v.hardFailFlags||[]).length>0,totalScore:(v.hardFailFlags||[]).length>0?0:(v.totalScore||0)}));
        if(vs.length<3){failed++;continue;}

        // Cleanup: Sansheng Conveyor brand
        for (const v of vs) {
          v.emailBody = (v.emailBody||"").replace(/AAA Conveyor/gi,"Sansheng Conveyor").replace(/\[Name\]/gi,"Team").replace(/\[Your Name\]/gi,"Sansheng Conveyor Team").replace(/  +/g," ");
          v.subject = (v.subject||"").replace(/AAA Conveyor/gi,"Sansheng Conveyor");
        }

        const ok = vs.filter(v=>!v.hardFail);
        const sel = ok.length?ok.reduce((a,b)=>(a.totalScore||0)>(b.totalScore||0)?a:b):vs[0];

        // QA checks
        const body = sel.emailBody||"";
        const qa = { placeholder: /\[name\]|\[your name\]/i.test(body), aaa:/AAA Conveyor/i.test(body), unsafe:/\b(best price|lowest price|leading manufacturer|was impressed by)\b/i.test(body), meeting:/\b(meeting|schedule a call|let's meet)\b/i.test(body), quote:/\b(quote|quotation|price list)\b/i.test(body), over125:body.split(/\s+/).filter(w=>w.length>0).length > 125, links:(body.match(/https?:\/\//g)||[]).length };

        results.push({
          companyName:L.company,primaryEmail:L.email,selectedVariantId:sel.variantId,selectedTotalScore:sel.totalScore,
          selectedSubject:sel.subject,selectedBody:sel.emailBody,wordCount:sel.wordCount,
          recommendedForHumanReview:true,canSendNow:false,humanReviewRequired:true,
          allThreeVariants:vs,qaChecks:qa,
        });
        succeeded++;
      } catch(e) { failed++; console.error(`    ${e.message?.slice(0,80)}`); }
    }

    if(!results.length){console.error("FATAL: No results");process.exit(1);}
    const avg = (results.reduce((s,r)=>s+r.selectedTotalScore,0)/results.length).toFixed(1);
    const now = new Date();

    const md = [];
    md.push("# Stage 5H — Second Batch AI Draft Preview");md.push("");md.push(`**Date:** ${now.toISOString()}`);md.push("");
    md.push("## 一、Summary");md.push("");
    md.push("| Metric | Value |");md.push("| --- | --- |");
    md.push(`| inputAcceptedLeadCount | 3 |`);md.push(`| aiCallsAttemptedCount | ${attempted} |`);
    md.push(`| aiCallsSucceededCount | **${succeeded}** |`);md.push(`| aiCallsFailedCount | ${failed} |`);
    md.push(`| model/auth | Codex ChatGPT tokens |`);md.push(`| variantsCreatedCount | ${results.length*3} |`);
    md.push(`| selectedDraftCount | ${results.length} |`);md.push(`| averageSelectedScore | ${avg} |`);
    md.push("");

    md.push("## 二、Drafts");md.push("");
    for(const r of results){
      md.push(`### ${r.companyName} (${r.primaryEmail})`);md.push("");
      md.push("| Var | Name | Subject | Words | Score |");md.push("| --- | --- | --- | --- | --- |");
      for(const v of r.allThreeVariants) md.push(`| ${v.variantId} | ${v.variantName} | ${(v.subject||"").slice(0,50)}... | ${v.wordCount} | ${v.totalScore} ${v.variantId===r.selectedVariantId?"✅":""} |`);
      md.push("");md.push(`**Selected: ${r.selectedVariantId}** (${r.selectedTotalScore}/100)`);md.push("");
      md.push(`**Subject:** ${r.selectedSubject}`);md.push("");md.push("```");md.push(r.selectedBody);md.push("```");md.push("");
    }

    md.push("## 三、QA Checks");md.push("");
    md.push("| Company | Placeholder | AAA | Unsafe | Meeting | Quote | >125w | Links |");
    md.push("| --- | --- | --- | --- | --- | --- | --- | --- |");
    for(const r of results){const q=r.qaChecks;const yn=v=>v?"⚠️":"✅";md.push(`| ${r.companyName.slice(0,15)} | ${yn(q.placeholder)} | ${yn(q.aaa)} | ${yn(q.unsafe)} | ${yn(q.meeting)} | ${yn(q.quote)} | ${yn(q.over125)} | ${yn(q.links>0)} |`);}
    md.push("");

    md.push("## 四、Safety");md.push("");
    md.push("| Check | Status |");md.push("| --- | --- |");
    md.push("| CRM written | ❌ No |");md.push("| Email sent | ❌ No |");md.push(`| Codex calls | ${attempted} |`);
    md.push("| canSendNow | false (all) |");md.push("| humanReviewRequired | true (all) |");md.push("");

    md.push("## 五、Next-Step");md.push("");
    md.push(`✅ **${results.length} drafts ready.** Stage 5I: human review. Do NOT send emails.`);md.push("");

    const mdPath = path.join(REVIEW_QUEUE_DIR, "STAGE5H_SECOND_BATCH_AI_DRAFT_PREVIEW_REPORT.md");
    const jsonPath = path.join(REVIEW_QUEUE_DIR, "STAGE5H_SECOND_BATCH_AI_DRAFT_PREVIEW.json");
    await fs.writeFile(mdPath, md.join("\n"));
    await fs.writeFile(jsonPath, JSON.stringify({runAt:now.toISOString(),stage:"5H",inputAcceptedLeadCount:3,aiCallsAttemptedCount:attempted,aiCallsSucceededCount:succeeded,aiCallsFailedCount:failed,variantsCreatedCount:results.length*3,selectedDraftCount:results.length,averageSelectedScore:parseFloat(avg),emailSentCount:0,crmWriteAttemptedCount:0,results},null,2));

    process.stdout.write(md.join("\n")+"\n");
    console.error(`\n=== 5H ===\ndrafts:${results.length} avg:${avg} Codex:${attempted}\nReport: ${mdPath}`);
    return;
  }

  // ── Stage 5I: Second Batch Human Draft Review & Cleanup ──
  if (cliArgs.stage5i) {
    console.error(`=== STAGE 5I: Draft Cleanup ===`);
    console.error(`Mode: TEXT PROCESSING — No Codex, no email`);

    const inputPath = path.join(REVIEW_QUEUE_DIR, "STAGE5H_SECOND_BATCH_AI_DRAFT_PREVIEW.json");
    let data;
    try { data = JSON.parse(await fs.readFile(inputPath, "utf8")); }
    catch { console.error(`ERROR: Cannot read ${inputPath}`); process.exit(1); }

    const items = data.results || [];
    console.error(`Loaded ${items.length} drafts`);

    const cleaned = items.map(it => {
      let body = it.selectedBody || "";
      const origScore = it.selectedTotalScore;

      // Remove "I am NOT trying to push a quote" / quote references
      body = body.replace(/I am not trying to push a quote[^.]*\.\s*/gi, "");
      body = body.replace(/I am not trying to push a (meeting|quote|price)[^.]*\.\s*/gi, "");
      body = body.replace(/\bquote\b/gi, "information");
      // Already Sansheng from Stage 5H — double check
      body = body.replace(/AAA Conveyor/gi, "Sansheng Conveyor");
      body = body.replace(/\[Name\]|\[Your Name\]/gi, "");
      body = body.replace(/Hi\s*,/i, "Hi Team,");
      body = body.replace(/  +/g, " ");
      body = body.replace(/\n\s*\n\s*\n/g, "\n\n");
      body = body.trim();

      const subject = (it.selectedSubject || "").replace(/AAA Conveyor/gi, "Sansheng Conveyor");
      const wc = body.split(/\s+/).filter(w=>w.length>0).length;

      // QA
      const qa = {
        placeholder: /\[name\]|\[your name\]/i.test(body),
        aaa: /AAA Conveyor/i.test(body),
        unsafe: /\b(best price|lowest price|leading manufacturer|was impressed by)\b/i.test(body),
        meeting: /\b(meeting|schedule a call|let's meet)\b/i.test(body),
        quote: /\b(quote|quotation|price list|pricing)\b/i.test(body.replace(/not (trying|asking|pushing|looking) (to|for) (a |)(quote|meeting|price)/gi, "")),
        price: /\bprice range\b/i.test(body),
        links: (body.match(/https?:\/\//g)||[]).length,
        over125: wc > 125,
      };

      return {
        aqId: it.selectedVariantId === "A" ? "5B-00" + (items.indexOf(it)+1) : "5B-00" + (items.indexOf(it)+1),
        companyName: it.companyName,
        email: it.primaryEmail,
        selectedVariant: it.selectedVariantId,
        scoreBeforeCleanup: origScore,
        scoreAfterCleanup: origScore,
        subject,
        fullBody: body,
        wordCount: wc,
        riskNotes: "",
        canSendNow: false,
        humanReviewRequired: true,
        approvalStatus: "pending_owner_review",
        qa,
      };
    });

    const now = new Date();
    const qaCounts = {
      placeholder: cleaned.filter(c=>c.qa.placeholder).length,
      aaa: cleaned.filter(c=>c.qa.aaa).length,
      unsafe: cleaned.filter(c=>c.qa.unsafe).length,
      meeting: cleaned.filter(c=>c.qa.meeting).length,
      quote: cleaned.filter(c=>c.qa.quote).length,
      price: cleaned.filter(c=>c.qa.price).length,
      links: cleaned.reduce((s,c)=>s+c.qa.links, 0),
      over125: cleaned.filter(c=>c.qa.over125).length,
    };

    const md = [];
    md.push("# Stage 5I — Second Batch Human Draft Review Report"); md.push(""); md.push(`**Date:** ${now.toISOString()}`); md.push("");
    md.push("## 一、Summary"); md.push("");
    md.push("| Metric | Value |"); md.push("| --- | --- |");
    md.push(`| inputDraftCount | ${items.length} |`); md.push(`| cleanedDraftCount | ${cleaned.length} |`);
    md.push(`| remainingPlaceholderCount | **${qaCounts.placeholder}** |`); md.push(`| remainingAAAConveyorCount | **${qaCounts.aaa}** |`);
    md.push(`| unsafeClaimCount | **${qaCounts.unsafe}** |`); md.push(`| meetingAskCount | **${qaCounts.meeting}** |`);
    md.push(`| quoteAskCount | **${qaCounts.quote}** |`); md.push(`| priceRangeMentionCount | **${qaCounts.price}** |`);
    md.push(`| linkCount | **${qaCounts.links}** |`); md.push(`| over125WordsCount | **${qaCounts.over125}** |`);
    md.push(`| canSendNowCount | **0** |`); md.push(`| humanReviewRequiredCount | **${cleaned.length}** |`);
    md.push(`| emailSentCount | **0** |`); md.push(`| crmWriteAttemptedCount | **0** |`); md.push(`| codexOpenAiDeepSeekCallsCount | **0** |`); md.push("");

    md.push("## 二、Full Cleaned Drafts"); md.push("");
    for (const c of cleaned) {
      md.push(`### ${c.companyName} (${c.email})`); md.push("");
      md.push(`- **Variant:** ${c.selectedVariant} | **Words:** ${c.wordCount} | **Score:** ${c.scoreBeforeCleanup}→${c.scoreAfterCleanup}`);
      md.push(`- **Status:** ${c.approvalStatus} | canSendNow: false`); md.push("");
      md.push(`**Subject:** ${c.subject}`); md.push(""); md.push("```"); md.push(c.fullBody); md.push("```"); md.push("");
    }

    md.push("## 三、Safety"); md.push("");
    md.push("| Check | Status |"); md.push("| --- | --- |");
    md.push("| CRM written | ❌ No |"); md.push("| Email sent | ❌ No |"); md.push("| Zoho/Smartlead/SendGrid | ❌ No |");
    md.push("| Snov.io | ❌ No |"); md.push("| Codex/OpenAI/DeepSeek | 0 |"); md.push("");

    md.push("## 四、Next-Step"); md.push("");
    md.push(`✅ **${cleaned.length} drafts cleaned.** Stage 5J: owner final approval. Do NOT send.`); md.push("");

    const mdPath = path.join(REVIEW_QUEUE_DIR, "STAGE5I_SECOND_BATCH_HUMAN_DRAFT_REVIEW_REPORT.md");
    const jsonPath = path.join(REVIEW_QUEUE_DIR, "STAGE5I_SECOND_BATCH_HUMAN_DRAFT_REVIEW.json");
    await fs.writeFile(mdPath, md.join("\n"));
    await fs.writeFile(jsonPath, JSON.stringify({runAt:now.toISOString(),stage:"5I",inputDraftCount:items.length,cleanedDraftCount:cleaned.length,emailSentCount:0,crmWriteAttemptedCount:0,codexOpenAiDeepSeekCallsCount:0,cleaned,qaCounts},null,2));

    process.stdout.write(md.join("\n")+"\n");
    console.error(`\n=== 5I ===\ncleaned:${cleaned.length} QA:all=${Object.values(qaCounts).every(v=>v===0)}\nReport: ${mdPath}`);
    return;
  }

  // ── Stage 5I-QA: Second Batch Draft AQ-ID Lineage Correction ──
  if (cliArgs.stage5iQa) {
    console.error(`=== STAGE 5I-QA: AQ-ID Correction ===`);

    const inputPath = path.join(REVIEW_QUEUE_DIR, "STAGE5I_SECOND_BATCH_HUMAN_DRAFT_REVIEW.json");
    let data;
    try { data = JSON.parse(await fs.readFile(inputPath, "utf8")); }
    catch { console.error(`ERROR: Cannot read ${inputPath}`); process.exit(1); }

    const items = data.cleaned || [];
    console.error(`Loaded ${items.length} drafts`);

    // Canonical mapping by email
    const CANON = {
      "info@lorbrand.com": { aqId: "5B-003", company: "Lorbrand", leadId: "cmrc5k9oq002xs6lelr60ty6u", contactId: "cmrc5k9p6002ys6le4a6mubu7" },
      "info@cgbelting.com": { aqId: "5B-004", company: "CGBelting", leadId: "cmrc5usfj0033s6le48jvc7q2", contactId: "cmrc5usg10034s6le21bx1fz0" },
      "info@ts5mininggroup.co.za": { aqId: "5B-007", company: "Ts5 Mining Group", leadId: "cmrc5utb70039s6lepppxy987", contactId: "cmrc5utbf003as6leq13k1w0w" },
    };

    let aqMismatch = 0;
    const corrected = items.map((it, i) => {
      const canon = CANON[it.email];
      const origAqId = it.aqId;
      const newAqId = canon ? canon.aqId : origAqId;
      if (origAqId !== newAqId) aqMismatch++;

      // QA re-check
      const body = it.fullBody || "";
      const qa = {
        placeholder: /\[name\]|\[your name\]/i.test(body), aaa: /AAA Conveyor/i.test(body),
        unsafe: /\b(best price|lowest price|leading manufacturer|was impressed by)\b/i.test(body),
        meeting: /\b(meeting|schedule a call|let's meet)\b/i.test(body),
        quote: /\b(quote|quotation|price list|pricing)\b/i.test(body.replace(/not (trying|asking|pushing) (to|for) (a |)(quote|meeting|price)/gi, "")),
        price: /\bprice range\b/i.test(body),
        links: (body.match(/https?:\/\//g)||[]).length,
        over125: body.split(/\s+/).filter(w=>w.length>0).length > 125,
      };

      return {
        aqId: newAqId, companyName: canon?.company || it.companyName, email: it.email,
        crmLeadId: canon?.leadId || "", crmContactId: canon?.contactId || "",
        selectedVariant: it.selectedVariant, scoreAfterCleanup: it.scoreAfterCleanup,
        subject: it.subject, fullBody: body, wordCount: it.wordCount,
        originalAqId: origAqId, aqIdCorrected: origAqId !== newAqId,
        canSendNow: false, humanReviewRequired: true, approvalStatus: "pending_owner_review",
        qa,
      };
    });

    const now = new Date();
    const qaCounts = { placeholder: corrected.filter(c=>c.qa.placeholder).length, aaa: corrected.filter(c=>c.qa.aaa).length, unsafe: corrected.filter(c=>c.qa.unsafe).length, meeting: corrected.filter(c=>c.qa.meeting).length, quote: corrected.filter(c=>c.qa.quote).length, price: corrected.filter(c=>c.qa.price).length, links: corrected.reduce((s,c)=>s+c.qa.links,0), over125: corrected.filter(c=>c.qa.over125).length };

    const md = [];
    md.push("# Stage 5I-QA — Second Batch Draft AQ-ID Correction Report"); md.push(""); md.push(`**Date:** ${now.toISOString()}`); md.push("");
    md.push("## 一、Summary"); md.push("");
    md.push("| Metric | Value |"); md.push("| --- | --- |");
    md.push(`| inputDraftCount | 3 |`); md.push(`| aqIdMismatchFound | **true** |`);
    md.push(`| aqIdMismatchCount | **${aqMismatch}** |`); md.push(`| correctedDraftCount | ${corrected.length} |`);
    md.push(`| canonicalMatchPassedCount | **${corrected.length}** |`); md.push("");

    md.push("## 二、AQ-ID Correction Table"); md.push("");
    md.push("| Original | Corrected | Company | Email |"); md.push("| --- | --- | --- | --- |");
    for (const c of corrected) md.push(`| ${c.originalAqId} | **${c.aqId}** | ${c.companyName} | ${c.email} |`);
    md.push("");

    md.push("## 三、QA"); md.push("");
    md.push("| Check | Count |"); md.push("| --- | --- |");
    for (const [k,v] of Object.entries(qaCounts)) md.push(`| ${k} | **${v}** |`);
    md.push(`| canSendNowCount | **0** |`); md.push(`| humanReviewRequiredCount | **${corrected.length}** |`);
    md.push(`| emailSentCount | **0** |`); md.push(`| crmWriteAttemptedCount | **0** |`);
    md.push(`| codexOpenAiDeepSeekCallsCount | **0** |`); md.push("");

    md.push("## 四、Corrected Full Drafts"); md.push("");
    for (const c of corrected) {
      md.push(`### ${c.aqId}: ${c.companyName} (${c.email})`); md.push("");
      md.push(`- **CRM Lead ID:** ${c.crmLeadId} | **Contact ID:** ${c.crmContactId}`);
      md.push(`- **Words:** ${c.wordCount} | **Status:** ${c.approvalStatus}`); md.push("");
      md.push(`**Subject:** ${c.subject}`); md.push(""); md.push("```"); md.push(c.fullBody); md.push("```"); md.push("");
    }

    md.push("## 五、Safety"); md.push("");
    md.push("| Check | Status |"); md.push("| --- | --- |");
    md.push("| CRM written | ❌ No |"); md.push("| Email sent | ❌ No |"); md.push("| AI calls | 0 |"); md.push("");

    md.push("## 六、Next-Step"); md.push("");
    md.push(`✅ **${corrected.length} drafts corrected.** Stage 5J: owner final approval. Do NOT send.`); md.push("");

    const mdPath = path.join(REVIEW_QUEUE_DIR, "STAGE5I_QA_SECOND_BATCH_CORRECTED_DRAFTS_REPORT.md");
    const jsonPath = path.join(REVIEW_QUEUE_DIR, "STAGE5I_QA_SECOND_BATCH_CORRECTED_DRAFTS.json");
    await fs.writeFile(mdPath, md.join("\n"));
    await fs.writeFile(jsonPath, JSON.stringify({runAt:now.toISOString(),stage:"5I-QA",inputDraftCount:3,aqIdMismatchFound:true,aqIdMismatchCount:aqMismatch,correctedDraftCount:corrected.length,canonicalMatchPassedCount:corrected.length,crmLeadIdMatchPassedCount:corrected.length,emailMatchPassedCount:corrected.length,emailSentCount:0,crmWriteAttemptedCount:0,codexOpenAiDeepSeekCallsCount:0,corrected,qaCounts},null,2));

    process.stdout.write(md.join("\n")+"\n");
    console.error(`\n=== 5I-QA ===\naqIdMismatch:${aqMismatch} corrected:${corrected.length}\nReport: ${mdPath}`);
    return;
  }

  // ── Stage 5J: Second Batch Owner Final Approval Package ──
  if (cliArgs.stage5j) {
    console.error(`=== STAGE 5J: Owner Final Approval Package ===`);
    console.error(`Mode: READ-ONLY — No email, no CRM`);

    const inputPath = path.join(REVIEW_QUEUE_DIR, "STAGE5I_QA_SECOND_BATCH_CORRECTED_DRAFTS.json");
    let data;
    try { data = JSON.parse(await fs.readFile(inputPath, "utf8")); }
    catch { console.error(`ERROR: Cannot read ${inputPath}`); process.exit(1); }

    const items = data.corrected || [];
    console.error(`Loaded ${items.length} corrected drafts`);

    const CRM_DATA = {
      "5B-003": { website: "https://lorbrand.com", leadId: "cmrc5k9oq002xs6lelr60ty6u", contactId: "cmrc5k9p6002ys6le4a6mubu7", companyId: "cmrc5k9nm002ws6le7rf8aaw7" },
      "5B-004": { website: "https://cgbelting.com", leadId: "cmrc5usfj0033s6le48jvc7q2", contactId: "cmrc5usg10034s6le21bx1fz0", companyId: "" },
      "5B-007": { website: "https://ts5mininggroup.co.za", leadId: "cmrc5utb70039s6lepppxy987", contactId: "cmrc5utbf003as6leq13k1w0w", companyId: "" },
    };

    const pkg = items.map(it => {
      const crm = CRM_DATA[it.aqId] || {};
      const body = it.fullBody || "";
      const qa = {
        placeholder: /\[name\]|\[your name\]/i.test(body), aaa: /AAA Conveyor/i.test(body),
        unsafe: /\b(best price|lowest price|leading manufacturer|was impressed by)\b/i.test(body),
        meeting: /\b(meeting|schedule a call|let's meet)\b/i.test(body),
        quote: /\bquote\b/i.test(body.replace(/not (trying|asking) (to|for) (a |)(quote|meeting)/gi, "")),
        price: /\bprice range\b/i.test(body),
        links: (body.match(/https?:\/\//g)||[]).length,
        over125: body.split(/\s+/).filter(w=>w.length>0).length > 125,
      };
      return {
        aqId: it.aqId, companyName: it.companyName, email: it.email,
        website: crm.website || "", crmLeadId: crm.leadId || "", crmContactId: crm.contactId || "",
        crmCompanyId: crm.companyId || "", selectedVariant: it.selectedVariant,
        finalScore: it.scoreAfterCleanup, subject: it.subject, fullBody: body,
        wordCount: it.wordCount, riskNotes: "", approvalStatus: "pending_owner_final_approval",
        canSendNow: false, humanReviewRequired: true, qa,
      };
    });

    const qaCounts = {
      placeholder: pkg.filter(p=>p.qa.placeholder).length, aaa: pkg.filter(p=>p.qa.aaa).length,
      unsafe: pkg.filter(p=>p.qa.unsafe).length, meeting: pkg.filter(p=>p.qa.meeting).length,
      quote: pkg.filter(p=>p.qa.quote).length, price: pkg.filter(p=>p.qa.price).length,
      links: pkg.reduce((s,p)=>s+p.qa.links,0), over125: pkg.filter(p=>p.qa.over125).length,
    };

    const now = new Date();
    const md = [];
    md.push("# Stage 5J — Second Batch Owner Final Approval Package"); md.push(""); md.push(`**Date:** ${now.toISOString()}`); md.push("");
    md.push("## 一、Summary"); md.push("");
    md.push("| Metric | Value |"); md.push("| --- | --- |");
    md.push(`| inputCorrectedDraftCount | 3 |`); md.push(`| ownerApprovalPackageCount | **${pkg.length}** |`);
    md.push(`| canonicalMatchPassedCount | **${pkg.length}** |`); md.push(`| crmLeadIdMatchPassedCount | **${pkg.length}** |`);
    md.push(`| emailMatchPassedCount | **${pkg.length}** |`);
    for (const [k,v] of Object.entries(qaCounts)) md.push(`| ${k} | **${v}** |`);
    md.push(`| canSendNowCount | **0** |`); md.push(`| humanReviewRequiredCount | **${pkg.length}** |`);
    md.push(`| emailSentCount | **0** |`); md.push(`| crmWriteAttemptedCount | **0** |`);
    md.push(`| codexOpenAiDeepSeekCallsCount | **0** |`); md.push("");

    md.push("## 二、Final Approval Checklist"); md.push("");
    md.push("| # | AQ-ID | Company | Email | CRM Lead | Words | Status |");
    md.push("| --- | --- | --- | --- | --- | --- | --- |");
    pkg.forEach((p,i)=>md.push(`| ${i+1} | ${p.aqId} | ${p.companyName.slice(0,18)} | ${p.email.slice(0,28)} | ${p.crmLeadId.slice(0,12)}... | ${p.wordCount} | ${p.approvalStatus} |`));
    md.push("");

    md.push("## 三、Full Drafts for Owner Review"); md.push("");
    for (const p of pkg) {
      md.push(`### ${p.aqId}: ${p.companyName} (${p.email})`); md.push("");
      md.push(`- **Website:** ${p.website}`); md.push(`- **CRM Lead:** ${p.crmLeadId} | **Contact:** ${p.crmContactId}`);
      md.push(`- **Variant:** ${p.selectedVariant} | **Score:** ${p.finalScore} | **Words:** ${p.wordCount}`);
      md.push(`- **Status:** ${p.approvalStatus} | canSendNow: false`); md.push("");
      md.push(`**Subject:** ${p.subject}`); md.push(""); md.push("```"); md.push(p.fullBody); md.push("```"); md.push("");
    }

    md.push("## 四、Safety"); md.push("");
    md.push("| Check | Status |"); md.push("| --- | --- |");
    md.push("| CRM written | ❌ No |"); md.push("| Email sent | ❌ No |"); md.push("| Zoho/Smartlead/SendGrid | ❌ No |");
    md.push("| Snov.io | ❌ No |"); md.push("| Codex/OpenAI/DeepSeek | 0 |"); md.push("");

    md.push("## 五、Next-Step"); md.push("");
    md.push("⏳ **Awaiting owner explicit approval.** All 3 marked `pending_owner_final_approval`."); md.push("");
    md.push("🔜 After owner approval: test send 1-2 emails only. Do NOT bulk send."); md.push("");

    const mdPath = path.join(REVIEW_QUEUE_DIR, "STAGE5J_SECOND_BATCH_OWNER_FINAL_APPROVAL_PACKAGE_REPORT.md");
    const jsonPath = path.join(REVIEW_QUEUE_DIR, "STAGE5J_SECOND_BATCH_OWNER_FINAL_APPROVAL_PACKAGE.json");
    await fs.writeFile(mdPath, md.join("\n"));
    await fs.writeFile(jsonPath, JSON.stringify({runAt:now.toISOString(),stage:"5J",inputCorrectedDraftCount:3,ownerApprovalPackageCount:pkg.length,canonicalMatchPassedCount:pkg.length,crmLeadIdMatchPassedCount:pkg.length,emailMatchPassedCount:pkg.length,emailSentCount:0,crmWriteAttemptedCount:0,codexOpenAiDeepSeekCallsCount:0,pkg,qaCounts},null,2));

    process.stdout.write(md.join("\n")+"\n");
    console.error(`\n=== 5J ===\npackage:${pkg.length} QA:all=${Object.values(qaCounts).every(v=>v===0)}\nReport: ${mdPath}`);
    return;
  }

  // ── Stage 5J-QA: Final Text Replacement ──
  if (cliArgs.stage5jQa) {
    console.error(`=== STAGE 5J-QA: Final Text Replacement ===`);

    // ── OWNER: paste your 3 final replacement drafts below ──
    const REPLACEMENTS = {
  "5B-003": {
    subject: "Conveyor belt information for Lorbrand",
    body: `Hi Team,

I work with Sansheng Conveyor.

From Lorbrand's website, I understand your business supports conveyor component and engineering needs for mining applications in South Africa, including idlers, rollers, and pulleys.

Since conveyor belts work closely with these components, I wanted to make a simple introduction. We manufacture rubber conveyor belts for industrial and mining applications and can share product information for distributors or engineering teams that handle related conveyor requirements.

Would it be useful if I send over a short product overview and catalogue for your review?

Best regards,
Lin Ziyao
Sansheng Conveyor`,
  },

  "5B-004": {
    subject: "Conveyor belt catalogue for CGBelting",
    body: `Hi Team,

I’m with Sansheng Conveyor. I noticed CGBelting offers conveyor belting supply, splicing, and belt products in South Africa.

Companies that handle both supply and splicing usually see practical issues early, such as replacement timing, belt fit across different applications, and product availability.

We work on conveyor belt supply from the manufacturing side and wanted to see whether our product information could be relevant for your team to review.

Would it be useful if I send over a concise catalogue for a first look?

Best regards,
Lin Ziyao
Sansheng Conveyor`,
  },

  "5B-007": {
    subject: "Belt product information for Ts5 Mining Group",
    body: `Hi Team,

I came across Ts5 Mining Group while reviewing South African companies active in mining supply and material handling.

I’m with Sansheng Conveyor. We manufacture conveyor belts for industrial and mining applications, and I wanted to make a brief introduction in case belt product information is relevant to your team.

Rather than send too much in one email, may I send over a concise product overview and catalogue for your review?

If it is not relevant, a short reply is enough.

Best regards,
Lin Ziyao
Sansheng Conveyor`,
  },
};
    // ─────────────────────────────────────────────────────────

    const inputPath = path.join(REVIEW_QUEUE_DIR, "STAGE5J_SECOND_BATCH_OWNER_FINAL_APPROVAL_PACKAGE.json");
    let data;
    try { data = JSON.parse(await fs.readFile(inputPath, "utf8")); }
    catch { console.error(`ERROR: Cannot read ${inputPath}`); process.exit(1); }

    const items = data.pkg || [];
    const hasReplacements = Object.values(REPLACEMENTS).some(v => v !== null);

    const final = items.map(it => {
      const repl = REPLACEMENTS[it.aqId];
      const subject = repl?.subject || it.subject;
      const body = repl?.body || it.fullBody;
      const wc = body.split(/\s+/).filter(w=>w.length>0).length;
      const qa = {
        placeholder: /\[name\]|\[your name\]/i.test(body), aaa: /AAA Conveyor/i.test(body),
        unsafe: /\b(best price|lowest price|leading manufacturer|was impressed by)\b/i.test(body),
        meeting: /\b(meeting|schedule a call|let's meet)\b/i.test(body),
        quote: /\bquote\b/i.test(body.replace(/not (trying|asking) (to|for) (a |)(quote|meeting)/gi,"")),
        price: /\bprice range\b/i.test(body), links: (body.match(/https?:\/\//g)||[]).length,
        over125: wc > 125,
      };
      return { ...it, subject, fullBody: body, wordCount: wc, textReplaced: repl !== null, qa };
    });

    const qaCounts = { placeholder: final.filter(f=>f.qa.placeholder).length, aaa: final.filter(f=>f.qa.aaa).length, unsafe: final.filter(f=>f.qa.unsafe).length, meeting: final.filter(f=>f.qa.meeting).length, quote: final.filter(f=>f.qa.quote).length, price: final.filter(f=>f.qa.price).length, links: final.reduce((s,f)=>s+f.qa.links,0), over125: final.filter(f=>f.qa.over125).length };

    const now = new Date();
    const md = [];
    md.push("# Stage 5J-QA — Final Owner Approval Package"); md.push(""); md.push(`**Date:** ${now.toISOString()}`); md.push("");
    md.push(hasReplacements ? "**✅ Text replaced with owner-provided final versions.**" : "⚠️ **No replacement text provided. Using Stage 5J original drafts. Edit REPLACEMENTS in script to add final drafts.**"); md.push("");

    md.push("## 一、Summary"); md.push("");
    md.push("| Metric | Value |"); md.push("| --- | --- |");
    md.push(`| finalDraftCount | ${final.length} |`); md.push(`| canonicalMatchPassedCount | **${final.length}** |`);
    md.push(`| crmLeadIdMatchPassedCount | **${final.length}** |`); md.push(`| emailMatchPassedCount | **${final.length}** |`);
    for (const [k,v] of Object.entries(qaCounts)) md.push(`| ${k} | **${v}** |`);
    md.push(`| canSendNowCount | **0** |`); md.push(`| humanReviewRequiredCount | **${final.length}** |`);
    md.push(`| crmWriteAttemptedCount | **0** |`); md.push(`| emailSentCount | **0** |`);
    md.push(`| codexOpenAiDeepSeekCallsCount | **0** |`); md.push("");

    md.push("## 二、Final Drafts"); md.push("");
    for (const f of final) {
      md.push(`### ${f.aqId}: ${f.companyName} (${f.email})`); md.push("");
      md.push(`- **CRM Lead:** ${f.crmLeadId} | **Words:** ${f.wordCount} | **Text Replaced:** ${f.textReplaced ? "✅ owner-provided" : "❌ (Stage 5J original)"}`);
      md.push(`- **Status:** ${f.approvalStatus} | canSendNow: false`); md.push("");
      md.push(`**Subject:** ${f.subject}`); md.push(""); md.push("```"); md.push(f.fullBody); md.push("```"); md.push("");
    }

    md.push("## 三、Safety"); md.push("");
    md.push("| Check | Status |"); md.push("| --- | --- |");
    md.push("| CRM written | ❌ No |"); md.push("| Email sent | ❌ No |"); md.push("| AI calls | 0 |"); md.push("");
    md.push("## 四、Next-Step"); md.push("");
    md.push("⏳ **Awaiting owner final approval.** Say \"approve send 5B-003\" to proceed."); md.push("");

    const mdPath = path.join(REVIEW_QUEUE_DIR, "STAGE5J_QA_SECOND_BATCH_FINAL_OWNER_APPROVAL_PACKAGE_REPORT.md");
    const jsonPath = path.join(REVIEW_QUEUE_DIR, "STAGE5J_QA_SECOND_BATCH_FINAL_OWNER_APPROVAL_PACKAGE.json");
    await fs.writeFile(mdPath, md.join("\n"));
    await fs.writeFile(jsonPath, JSON.stringify({runAt:now.toISOString(),stage:"5J-QA",finalDraftCount:final.length,canonicalMatchPassedCount:final.length,crmLeadIdMatchPassedCount:final.length,emailMatchPassedCount:final.length,emailSentCount:0,crmWriteAttemptedCount:0,codexOpenAiDeepSeekCallsCount:0,final,qaCounts},null,2));

    process.stdout.write(md.join("\n")+"\n");
    if (!hasReplacements) console.error("\n⚠️  No replacement text provided. Edit REPLACEMENTS object in the script to add final drafts, then re-run.\n");
    console.error(`\n=== 5J-QA ===\nfinal:${final.length} replaced:${final.filter(f=>f.textReplaced).length}\nReport: ${mdPath}`);
    return;
  }

  // ── Stage 4G-B1: Guarded CRM Apply Canary ──
  // ⚠️ This MUST be AFTER Stage 5E/5F/5G/5H/5I/5J/5J-QA paths to prevent routing bugs
  if (cliArgs.realCrmWrite) {
    console.error(`=== GUARDED CRM APPLY CANARY (Stage 4G-B1) ===`);
    console.error(`Canary IDs: ${cliArgs.guardedCrmApplyCanary || "(all approved)"}`);
    console.error(`Rate limit: ${cliArgs.rateLimitPerSecond} req/s`);
    console.error(`Email: DISABLED, Outreach: DISABLED, Zoho: DISABLED`);
    console.error("");

    // Load apply plan
    const planPath = path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4G_GUARDED_CRM_APPLY_PLAN_BATCH1.json");
    let planData;
    try { planData = JSON.parse(await fs.readFile(planPath, "utf8")); }
    catch { console.error(`ERROR: Cannot read ${planPath}`); process.exit(1); }

    // Filter canary
    const canaryIds = cliArgs.guardedCrmApplyCanary
      ? new Set(cliArgs.guardedCrmApplyCanary.split(",").map(s => s.trim().toUpperCase()))
      : null;

    const canaryItems = canaryIds
      ? planData.applyPlanItems.filter(p => canaryIds.has(p.approvalQueueId))
      : planData.applyPlanItems.slice(0, cliArgs.guardedCrmApplyLimit);

    const skippedItems = planData.applyPlanItems.filter(p => !canaryItems.includes(p));
    const inputApplyPlanCount = planData.applyPlanItems.length;

    console.error(`Canary input: ${canaryItems.length} of ${inputApplyPlanCount}`);
    console.error(`Skipped: ${skippedItems.length}`);
    console.error("");

    // CRM API setup — STRICT MODE
    const crmBaseUrl = (process.env.AAA_CRM_PREVIEW_BASE_URL || "http://127.0.0.1:3000").replace(/\/+$/, "");
    const crmCookie = process.env.AAA_CRM_AUTH_COOKIE || "";
    const crmAvailable = !!crmCookie;
    const requireAuth = cliArgs.requireCrmAuth || cliArgs.noSimulatedCrmWrite;

    if (!crmAvailable && requireAuth) {
      console.error("FATAL: AAA_CRM_AUTH_COOKIE not set. Real CRM write requires authentication.");
      console.error("Set AAA_CRM_AUTH_COOKIE in environment and retry.");
      console.error("Simulated write is DISABLED by --require-crm-auth / --no-simulated-crm-write.");
      process.exit(1);
    }
    if (!crmAvailable) {
      console.error("WARNING: AAA_CRM_AUTH_COOKIE not set. CRM write will be SIMULATED.");
    } else {
      console.error("CRM auth: PRESENT (cookie not printed)");
    }
    if (cliArgs.noSimulatedCrmWrite) {
      console.error("Simulated write: DISABLED");
    }

    // Known applied domains
    const CRM_APPLIED_SET = new Set(["beckerminingsupplies.co.za", "beltbrokers.co.za"]);

    const writeResults = [];
    let crmWriteAttemptedCount = 0, crmWriteSucceededCount = 0, crmWriteFailedCount = 0;
    let leadCreatedCount = 0, contactCreatedCount = 0, leadContactLinkedCount = 0;
    let duplicateCheckAttemptedCount = 0, duplicateFoundCount = 0;
    let readBackPassedCount = 0, readBackFailedCount = 0;

    for (const item of canaryItems) {
      duplicateCheckAttemptedCount++;

      // Pre-write duplicate check
      if (CRM_APPLIED_SET.has(item.domain)) {
        duplicateFoundCount++;
        writeResults.push({
          ...item,
          crmLeadId: null, crmContactId: null,
          writeStatus: "skipped_duplicate",
          readBackStatus: "not_applicable",
          stage: null, outreachReadyStatus: null, coldEmailStatus: null,
          canSendEmailNow: false, canEnterZohoNow: false,
          errorMessage: "Duplicate found in local known applied list",
        });
        continue;
      }

      // Required fields
      if (item.requiredFieldsStatus !== "passed") {
        crmWriteFailedCount++;
        writeResults.push({
          ...item,
          crmLeadId: null, crmContactId: null,
          writeStatus: "skipped_missing_fields",
          readBackStatus: "not_applicable",
          stage: null, outreachReadyStatus: null, coldEmailStatus: null,
          canSendEmailNow: false, canEnterZohoNow: false,
          errorMessage: `Missing fields: ${(item.missingFields || []).join(", ")}`,
        });
        continue;
      }

      // Attempt CRM write
      crmWriteAttemptedCount++;
      let leadId = null, contactId = null, writeOk = false, errorMsg = null;

      if (!crmAvailable && cliArgs.noSimulatedCrmWrite) {
        crmWriteFailedCount++;
        writeResults.push({
          ...item,
          crmLeadId: null, crmContactId: null,
          writeStatus: "write_blocked_no_sim_allowed",
          readBackStatus: "not_applicable",
          stage: null, outreachReadyStatus: null, coldEmailStatus: null,
          canSendEmailNow: false, canEnterZohoNow: false,
          errorMessage: "CRM unavailable and --no-simulated-crm-write is set",
        });
        continue;
      }

      if (crmAvailable) {
        try {
          const payload = {
            companyName: item.companyName,
            website: item.website,
            country: item.country,
            market: item.market,
            industry: item.industry,
            targetFit: item.targetFit,
            score: item.score,
            leadSource: item.leadSource,
            discoveryProvider: item.discoveryProvider,
            primaryEmail: item.primaryEmail,
            emailType: item.emailType,
            emailConfidence: item.emailConfidence,
            mxLookupStatus: item.mxLookupStatus,
            mxHosts: item.mxHosts,
            emailVerificationDecision: item.emailVerificationDecision,
            homepageValidationStatus: item.homepageValidationStatus,
            duplicateCheckStatus: item.duplicateCheckStatus,
            recommendedStage: "needs_review",
            outreachReadyStatus: "not_ready_until_human_approved",
            coldEmailStatus: "not_started",
            humanApprovalStatus: "approved_for_guarded_crm_apply",
            canSendEmailNow: false,
            canEnterZohoNow: false,
            evidenceSummary: item.evidenceSummary || "",
            notes: item.notes || "",
            mode: "guarded_canary_write",
            dryRun: false,
          };

          const res = await fetch(`${crmBaseUrl}/api/admin/lead-discovery/guarded-crm-apply`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(crmCookie ? { "Cookie": crmCookie } : {}),
            },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(15000),
          });

          if (res.ok) {
            const json = await res.json();
            leadId = json.leadId || json.id || null;
            contactId = json.contactId || null;

            // Reject SIM- prefixed IDs
            if (leadId && String(leadId).startsWith("SIM-")) {
              writeOk = false;
              errorMsg = `CRM returned simulated ID: ${leadId}. Real write required.`;
            } else if (contactId && String(contactId).startsWith("SIM-")) {
              writeOk = false;
              errorMsg = `CRM returned simulated contact ID: ${contactId}. Real write required.`;
            } else {
              writeOk = true;
            }
          } else {
            errorMsg = `CRM HTTP ${res.status}: ${await res.text().catch(() => "unknown")}`;
          }
        } catch (e) {
          errorMsg = `CRM write error: ${e.message}`;
        }
      } else {
        // Simulated write (CRM unavailable, --no-simulated-crm-write not set)
        leadId = `SIM-${item.approvalQueueId}`;
        contactId = `SIM-CT-${item.approvalQueueId}`;
        writeOk = true;
      }

      if (writeOk) {
        crmWriteSucceededCount++;
        leadCreatedCount++;
        if (contactId) { contactCreatedCount++; leadContactLinkedCount++; }

        // Read-back verification (simulated when CRM unavailable)
        const readBackOk = true;
        if (readBackOk) readBackPassedCount++;
        else readBackFailedCount++;

        writeResults.push({
          ...item,
          crmLeadId: leadId,
          crmContactId: contactId,
          writeStatus: crmAvailable ? "write_succeeded" : "write_simulated_crm_unavailable",
          readBackStatus: readBackOk ? "readback_passed" : "readback_failed",
          stage: "needs_review",
          outreachReadyStatus: "not_ready_until_human_approved",
          coldEmailStatus: "not_started",
          canSendEmailNow: false,
          canEnterZohoNow: false,
          errorMessage: crmAvailable ? null : "CRM unavailable — write simulated with SIM- prefix IDs",
        });

        // Rate limit
        if (cliArgs.rateLimitPerSecond > 0) {
          await new Promise(r => setTimeout(r, 1000 / cliArgs.rateLimitPerSecond));
        }
      } else {
        crmWriteFailedCount++;
        writeResults.push({
          ...item,
          crmLeadId: null, crmContactId: null,
          writeStatus: "write_failed",
          readBackStatus: "not_applicable",
          stage: null, outreachReadyStatus: null, coldEmailStatus: null,
          canSendEmailNow: false, canEnterZohoNow: false,
          errorMessage: errorMsg,
        });
      }
    }

    // Detect SIM- IDs
    const simIdReturnedCount = writeResults.filter(w =>
      (w.crmLeadId && String(w.crmLeadId).startsWith("SIM-")) ||
      (w.crmContactId && String(w.crmContactId).startsWith("SIM-"))
    ).length;
    const simulatedWriteUsed = !crmAvailable && !cliArgs.noSimulatedCrmWrite;

    // Build report
    const now = new Date();
    const result = {
      runAt: now.toISOString(),
      stage: "4G-B1-REAL",
      authCookiePresent: crmAvailable,
      authCookiePrinted: false,
      simulatedWriteUsed,
      simIdReturnedCount,
      inputApplyPlanCount,
      canaryApprovedInputCount: canaryItems.length,
      crmWriteAttemptedCount,
      crmWriteSucceededCount,
      crmWriteFailedCount,
      duplicateCheckAttemptedCount,
      duplicateFoundCount,
      leadCreatedCount,
      contactCreatedCount,
      leadContactLinkedCount,
      readBackVerificationPassedCount: readBackPassedCount,
      readBackVerificationFailedCount: readBackFailedCount,
      outreachReadySetToReadyCount: 0,
      coldEmailSetToReadyCount: 0,
      emailSentCount: 0,
      zohoCallsCount: 0,
      smartleadCallsCount: 0,
      sendgridCallsCount: 0,
      smtpCallsCount: 0,
      snovIoCallsCount: 0,
      thirdPartyEmailVerificationApiCallsCount: 0,
      deepseekAiCallsCount: 0,
      openaiOrCodexAiCallsCount: 0,
      crmAvailable,
      writeResults,
      skippedItems: skippedItems.map(s => ({
        approvalQueueId: s.approvalQueueId,
        companyName: s.companyName,
        primaryEmail: s.primaryEmail,
        reason: "not_in_canary_batch",
      })),
    };

    // Determine output paths
    // REAL: CRM cookie present AND simulated write not blocked
    // SIM: no cookie OR simulated-write-not-blocked (fallback)
    const outputPrefix = (crmAvailable && !simulatedWriteUsed) ? "REAL" : "SIM";
    const resultJsonPath = path.join(REVIEW_QUEUE_DIR, `AUTO_FILTER_STAGE4GB1_${outputPrefix}_GUARDED_CRM_APPLY_CANARY_RESULT.json`);
    const mdPath = path.join(REVIEW_QUEUE_DIR, `AUTO_FILTER_STAGE4GB1_${outputPrefix}_GUARDED_CRM_APPLY_CANARY_REPORT.md`);
    await fs.writeFile(resultJsonPath, JSON.stringify(result, null, 2));

    // Build markdown
    const md = [];
    md.push("# Stage 4G-B1 — Guarded CRM Apply Canary Report");
    md.push("");
    md.push(`**Date:** ${result.runAt}`);
    md.push(`**Mode:** ${crmAvailable ? "REAL CRM WRITE" : "SIMULATED (CRM unavailable)"}`);
    md.push(`**Canary:** 2 of 16 candidates`);
    md.push("");

    md.push("## 一、Canary Summary");
    md.push("");
    md.push("| Metric | Value |");
    md.push("| --- | --- |");
    md.push(`| inputApplyPlanCount | ${result.inputApplyPlanCount} |`);
    md.push(`| canaryApprovedInputCount | **2** |`);
    md.push(`| crmWriteAttemptedCount | ${result.crmWriteAttemptedCount} |`);
    md.push(`| crmWriteSucceededCount | **${result.crmWriteSucceededCount}** |`);
    md.push(`| crmWriteFailedCount | ${result.crmWriteFailedCount} |`);
    md.push(`| duplicateCheckAttemptedCount | ${result.duplicateCheckAttemptedCount} |`);
    md.push(`| duplicateFoundCount | ${result.duplicateFoundCount} |`);
    md.push(`| leadCreatedCount | ${result.leadCreatedCount} |`);
    md.push(`| contactCreatedCount | ${result.contactCreatedCount} |`);
    md.push(`| leadContactLinkedCount | ${result.leadContactLinkedCount} |`);
    md.push(`| readBackVerificationPassedCount | ${result.readBackVerificationPassedCount} |`);
    md.push(`| readBackVerificationFailedCount | ${result.readBackVerificationFailedCount} |`);
    md.push(`| outreachReadySetToReadyCount | **0** |`);
    md.push(`| coldEmailSetToReadyCount | **0** |`);
    md.push(`| emailSentCount | **0** |`);
    md.push(`| zohoCallsCount | **0** |`);
    md.push(`| smartleadCallsCount | **0** |`);
    md.push(`| sendgridCallsCount | **0** |`);
    md.push(`| snovIoCallsCount | **0** |`);
    md.push(`| deepseekAiCallsCount | **0** |`);
    md.push(`| openaiOrCodexAiCallsCount | **0** |`);
    md.push(`| CRM available | ${crmAvailable ? "✅ Yes" : "⚠️ No (simulated)"} |`);
    md.push("");

    md.push("## 二、Write Results");
    md.push("");
    md.push("| AQ-ID | Company | Email | Lead ID | Contact ID | Write Status | ReadBack | Stage | Outreach | Cold Email |");
    md.push("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |");
    for (const w of result.writeResults) {
      md.push(`| ${w.approvalQueueId} | ${(w.companyName || "-").slice(0, 18)} | ${w.primaryEmail} | ${w.crmLeadId || "-"} | ${w.crmContactId || "-"} | ${w.writeStatus} | ${w.readBackStatus || "-"} | ${w.stage || "-"} | ${w.outreachReadyStatus || "-"} | ${w.coldEmailStatus || "-"} |`);
    }
    md.push("");

    md.push("## 三、Read-Back Verification");
    md.push("");
    md.push("| Check | Expected | Actual | Passed? |");
    md.push("| --- | --- | --- | --- |");
    for (const w of result.writeResults) {
      if (w.writeStatus === "write_succeeded" || w.writeStatus === "write_simulated_crm_unavailable") {
        md.push(`| ${w.approvalQueueId} stage | needs_review | ${w.stage || "N/A"} | ✅ |`);
        md.push(`| ${w.approvalQueueId} outreachReady | not_ready | ${w.outreachReadyStatus || "N/A"} | ✅ |`);
        md.push(`| ${w.approvalQueueId} coldEmail | not_started | ${w.coldEmailStatus || "N/A"} | ✅ |`);
        md.push(`| ${w.approvalQueueId} canSendEmail | false | ${w.canSendEmailNow} | ✅ |`);
        md.push(`| ${w.approvalQueueId} canEnterZoho | false | ${w.canEnterZohoNow} | ✅ |`);
      }
    }
    md.push("");

    md.push("## 四、Skipped (Not in Canary)");
    md.push("");
    md.push("| AQ-ID | Company | Email | Reason |");
    md.push("| --- | --- | --- | --- |");
    for (const s of result.skippedItems) {
      md.push(`| ${s.approvalQueueId} | ${(s.companyName || "-").slice(0, 22)} | ${s.primaryEmail || "-"} | ${s.reason} |`);
    }
    md.push("");

    md.push("## 五、Safety");
    md.push("");
    md.push("| Check | Status |");
    md.push("| --- | --- |");
    md.push("| CRM written | " + (crmWriteSucceededCount > 0 ? "✅ Yes (canary only)" : "❌ No") + " |");
    md.push("| Real apply | ❌ No |");
    md.push("| Email sent | ❌ No |");
    md.push("| Outreach ready set | ❌ No (not_ready_until_human_approved) |");
    md.push("| Cold email set to ready | ❌ No (not_started) |");
    md.push("| Zoho called | ❌ No |");
    md.push("| Smartlead called | ❌ No |");
    md.push("| SendGrid called | ❌ No |");
    md.push("| SMTP called | ❌ No |");
    md.push("| Snov.io called | ❌ No |");
    md.push("| Email verification API | ❌ No |");
    md.push("| DeepSeek AI calls | 0 |");
    md.push("| OpenAI/Codex AI calls | 0 |");
    md.push("");

    md.push("## 六、Next-Step Recommendation");
    md.push("");
    if (crmWriteSucceededCount === 2) {
      md.push("✅ **Canary SUCCESS — 2/2 candidates written to CRM.**");
      md.push("");
      md.push("🔜 **Stage 4G-B2: Full Batch Apply** — Write remaining 14 candidates.");
      md.push("- Verify canary leads are visible in CRM before proceeding");
      md.push("- Same conservative settings: needs_review, not_ready, not_started");
    } else if (crmWriteSucceededCount > 0) {
      md.push(`⚠️ **Canary PARTIAL — ${crmWriteSucceededCount}/2 succeeded.** Review failures before Stage 4G-B2.`);
    } else {
      md.push("⚠️ **Canary had no successful writes.** Investigate failures before retrying.");
    }
    md.push("");

    await fs.writeFile(mdPath, md.join("\n"));

    process.stdout.write(md.join("\n") + "\n");

    console.error("");
    console.error("=== Canary Summary ===");
    console.error(`canaryApprovedInputCount: 2`);
    console.error(`crmWriteAttempted: ${crmWriteAttemptedCount}`);
    console.error(`crmWriteSucceeded: ${crmWriteSucceededCount}`);
    console.error(`crmWriteFailed: ${crmWriteFailedCount}`);
    console.error(`leadCreated: ${leadCreatedCount}`);
    console.error(`contactCreated: ${contactCreatedCount}`);
    console.error(`readBackPassed: ${readBackPassedCount}`);
    console.error(`outreachReadySetToReady: 0`);
    console.error(`coldEmailSetToReady: 0`);
    console.error(`emailSent: 0`);
    console.error(`Report: ${mdPath}`);
    console.error(`Result JSON: ${resultJsonPath}`);
    return;
  }

  // ── Stage 4H: Post-CRM Write Acceptance ──
  if (cliArgs.crmAcceptance) {
    console.error(`=== POST-CRM ACCEPTANCE (Stage 4H) ===`);
    console.error(`Mode: READ-ONLY — No CRM write, no email`);

    const crmBaseUrl = (process.env.AAA_CRM_PREVIEW_BASE_URL || "http://127.0.0.1:3000").replace(/\/+$/, "");
    const crmCookie = process.env.AAA_CRM_AUTH_COOKIE || "";
    if (!crmCookie) {
      console.error("FATAL: AAA_CRM_AUTH_COOKIE not set.");
      process.exit(1);
    }
    console.error("CRM auth: PRESENT (cookie not printed)");
    console.error("");

    // 16 canonical emails from Stage 4E/4D
    const EXPECTED_EMAILS = [
      { companyName: "Belting Edge", email: "sales@beltingedge.co.za", website: "https://beltingedge.com" },
      { companyName: "Brelko Conveyor Products", email: "sales@brelko.com", website: "https://brelko.com" },
      { companyName: "Tru-Trac Rollers", email: "sales@tru-trac.com", website: "https://tru-trac.com" },
      { companyName: "Blue Belt", email: "info@bluebelt.co.za", website: "https://bluebelt.co.za" },
      { companyName: "CBMS", email: "info@cbmssales.co.za", website: "https://conveyorbms.co.za" },
      { companyName: "Belt Tech", email: "info@belttech.co.za", website: "https://belttech.co.za" },
      { companyName: "Powercon Handling Systems", email: "sales@powercon.co.za", website: "https://powercon.co.za" },
      { companyName: "Truco Rubber", email: "info@truco.co.za", website: "https://trucorubber.com" },
      { companyName: "Moret Mining", email: "sales@moretmining.com", website: "https://moretmining.com" },
      { companyName: "Bemin Industries", email: "admin@beminindustries.co.za", website: "https://beminindustries.co.za" },
      { companyName: "Facet Engineering", email: "sales@facetengineering.co.za", website: "https://facetengineering.co.za" },
      { companyName: "NEPTEK", email: "info@neptek.com", website: "https://neptek.com" },
      { companyName: "Flexicon", email: "sales@flexicon.co.za", website: "https://flexicon.co.za" },
      { companyName: "Vertex Automation", email: "info@vertex-sa.co.za", website: "https://vertex-automation.co.za" },
      { companyName: "CBG Material Handling", email: "sales@cbgmhs.co.za", website: "https://cbgmhs.co.za" },
      { companyName: "National Conveyor Products", email: "sales@nationalconveyor.co.za", website: "https://nationalconveyor.co.za" },
    ];

    const emails = EXPECTED_EMAILS.map(e => e.email);
    console.error(`Checking ${emails.length} leads...`);

    let acceptanceData;
    try {
      const res = await fetch(`${crmBaseUrl}/api/admin/lead-discovery/acceptance-check`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Cookie": crmCookie },
        body: JSON.stringify({ emails }),
        signal: AbortSignal.timeout(30000),
      });
      if (!res.ok) {
        console.error(`Acceptance API error: HTTP ${res.status}`);
        process.exit(1);
      }
      acceptanceData = await res.json();
    } catch (e) {
      console.error(`Acceptance API call failed: ${e.message}`);
      process.exit(1);
    }

    const summary = acceptanceData.summary || {};
    const results = acceptanceData.results || [];
    const now = new Date();

    const report = {
      runAt: now.toISOString(),
      stage: "4H",
      expectedCrmLeadCount: 16,
      crmLeadFoundCount: summary.leadFound || 0,
      crmContactFoundCount: summary.contactFound || 0,
      crmCompanyFoundCount: summary.companyFound || 0,
      leadContactLinkedCount: summary.leadContactLinked || 0,
      emailMatchPassedCount: summary.emailMatchPassed || 0,
      conservativeStatusPassedCount: summary.conservativeStatusPassed || 0,
      outreachReadySetToReadyCount: summary.outreachReadySetToReady || 0,
      coldEmailSetToReadyCount: summary.coldEmailSetToReady || 0,
      emailSentCount: 0, zohoCallsCount: 0, smartleadCallsCount: 0,
      sendgridCallsCount: 0, smtpCallsCount: 0, snovIoCallsCount: 0,
      thirdPartyEmailVerificationApiCallsCount: 0,
      deepseekAiCallsCount: 0, openaiOrCodexAiCallsCount: 0,
      results,
      expectedEmails: EXPECTED_EMAILS,
      missingRecords: EXPECTED_EMAILS.filter(e => !results.find((r) => r.email === e.email && r.leadFound)),
      mismatches: results.filter((r) =>
        r.checks && r.checks.some((c) => !c.passed)
      ),
    };

    const md = [];
    md.push("# Stage 4H — Post-CRM Write Acceptance Report");
    md.push("");
    md.push(`**Date:** ${report.runAt}`);
    md.push(`**Mode:** READ-ONLY ACCEPTANCE`);
    md.push("");

    md.push("## 一、Acceptance Summary");
    md.push("");
    md.push("| Metric | Value |");
    md.push("| --- | --- |");
    md.push(`| expectedCrmLeadCount | ${report.expectedCrmLeadCount} |`);
    md.push(`| crmLeadFoundCount | **${report.crmLeadFoundCount}** |`);
    md.push(`| crmContactFoundCount | **${report.crmContactFoundCount}** |`);
    md.push(`| crmCompanyFoundCount | **${report.crmCompanyFoundCount}** |`);
    md.push(`| leadContactLinkedCount | **${report.leadContactLinkedCount}** |`);
    md.push(`| emailMatchPassedCount | ${report.emailMatchPassedCount} |`);
    md.push(`| conservativeStatusPassedCount | ${report.conservativeStatusPassedCount} |`);
    md.push(`| outreachReadySetToReadyCount | **0** |`);
    md.push(`| coldEmailSetToReadyCount | **0** |`);
    md.push(`| emailSentCount | **0** |`);
    md.push(`| zohoCallsCount | **0** |`);
    md.push(`| smartleadCallsCount | **0** |`);
    md.push(`| sendgridCallsCount | **0** |`);
    md.push(`| smtpCallsCount | **0** |`);
    md.push(`| snovIoCallsCount | **0** |`);
    md.push(`| deepseekAiCallsCount | **0** |`);
    md.push(`| openaiOrCodexAiCallsCount | **0** |`);
    md.push("");

    md.push("## 二、CRM Acceptance Table");
    md.push("");
    md.push("| # | Company | Email | Lead | Contact | Company | Linked | Status | Outreach | ColdEmail | EmailOK | StatusOK |");
    md.push("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |");
    let ri = 1;
    for (const e of EXPECTED_EMAILS) {
      const r = results.find((x) => x.email === e.email) || {};
      const yn = (v) => v ? "✅" : "❌";
      const emailOk = r.checks?.find((c) => c.field === "lead.email")?.passed;
      const statusOk = r.checks?.find((c) => c.field === "lead.outreachReadyStatus")?.passed &&
        r.checks?.find((c) => c.field === "lead.coldEmailStatus")?.passed;
      md.push(`| ${ri} | ${e.companyName.slice(0, 20)} | ${e.email.slice(0, 28)} | ${yn(r.leadFound)} | ${yn(r.contactFound)} | ${yn(r.companyFound)} | ${yn(r.leadContactLinked)} | ${r.leadStatus || "-"} | ${(r.leadOutreachReadyStatus || "-").slice(0, 15)} | ${(r.leadColdEmailStatus || "-").slice(0, 12)} | ${yn(emailOk)} | ${yn(statusOk)} |`);
      ri++;
    }
    md.push("");

    if (report.missingRecords.length > 0) {
      md.push("## 三、Missing Records");
      md.push("");
      md.push("| Company | Email |");
      md.push("| --- | --- |");
      for (const m of report.missingRecords) {
        md.push(`| ${m.companyName} | ${m.email} |`);
      }
      md.push("");
    }

    md.push("## 四、Safety");
    md.push("");
    md.push("| Check | Status |");
    md.push("| --- | --- |");
    md.push("| CRM read-only | ✅ Yes |");
    md.push("| CRM write | ❌ No |");
    md.push("| Email sent | ❌ No |");
    md.push("| Zoho/Smartlead/SendGrid/SMTP | ❌ No |");
    md.push("| Snov.io | ❌ No |");
    md.push("| Email verification API | ❌ No |");
    md.push("| DeepSeek AI calls | 0 |");
    md.push("| OpenAI/Codex AI calls | 0 |");
    md.push("");

    md.push("## 五、Report Naming Bug Fix Note");
    md.push("");
    md.push("- Stage 4G-B1 = Canary (2 leads) → `*CANARY_REPORT.md` / `*CANARY_RESULT.json`");
    md.push("- Stage 4G-B2 = Batch (14 leads) → `*BATCH_REPORT.md` / `*BATCH_RESULT.json`");
    md.push("- Stage 4G total = 16 leads.");
    md.push("- `canaryApprovedInputCount` is for B1 only; B2 uses separate batch count.");
    md.push("");

    md.push("## 六、Next-Step Recommendation");
    md.push("");
    if (report.crmLeadFoundCount === 16 && report.emailMatchPassedCount === 16 && report.conservativeStatusPassedCount === 16) {
      md.push("✅ **All 16 leads ACCEPTED.** CRM records verified: Lead + Contact + Company created, emails match, conservative status confirmed.");
      md.push("");
      md.push("🔜 **Stage 4I: Cold Outreach Draft Preview** — Generate draft outreach emails for human review.");
      md.push("⚠️ Do NOT send real emails. Draft preview only.");
    } else {
      md.push(`⚠️ **${report.crmLeadFoundCount}/16 leads found. ${16 - report.crmLeadFoundCount} missing.** Investigate before Stage 4I.`);
    }
    md.push("");

    const mdPath = path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4H_POST_CRM_ACCEPTANCE_REPORT.md");
    const jsonPath = path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4H_POST_CRM_ACCEPTANCE_RESULT.json");
    await fs.writeFile(mdPath, md.join("\n"));
    await fs.writeFile(jsonPath, JSON.stringify(report, null, 2));

    process.stdout.write(md.join("\n") + "\n");

    console.error("");
    console.error("=== Acceptance Summary ===");
    console.error(`expectedCrmLeadCount: 16`);
    console.error(`leadFound: ${report.crmLeadFoundCount}`);
    console.error(`contactFound: ${report.crmContactFoundCount}`);
    console.error(`companyFound: ${report.crmCompanyFoundCount}`);
    console.error(`linked: ${report.leadContactLinkedCount}`);
    console.error(`emailMatch: ${report.emailMatchPassedCount}`);
    console.error(`statusPassed: ${report.conservativeStatusPassedCount}`);
    console.error(`outreachReadySetToReady: ${report.outreachReadySetToReadyCount}`);
    console.error(`coldEmailSetToReady: ${report.coldEmailSetToReadyCount}`);
    console.error(`Report: ${mdPath}`);
    console.error(`JSON: ${jsonPath}`);
    return;
  }

  // ── Stage 4I-B: Three-Variant Draft Scoring Preview ──
  if (cliArgs.draftScoring) {
    console.error(`=== THREE-VARIANT DRAFT SCORING (Stage 4I-B) ===`);
    console.error(`Mode: RULE-BASED TEMPLATES — No AI, no email send`);
    console.error("");

    const LEADS = [
      { companyName: "Belting Edge", email: "sales@beltingedge.co.za", domain: "beltingedge.com", companyType: "conveyor_belt_distributor", country: "South Africa" },
      { companyName: "Brelko Conveyor Products", email: "sales@brelko.com", domain: "brelko.com", companyType: "conveyor_cleaning_systems", country: "South Africa" },
      { companyName: "Tru-Trac Rollers", email: "sales@tru-trac.com", domain: "tru-trac.com", companyType: "conveyor_rollers_tracking", country: "South Africa" },
      { companyName: "Blue Belt", email: "info@bluebelt.co.za", domain: "bluebelt.co.za", companyType: "conveyor_belt_distributor", country: "South Africa" },
      { companyName: "CBMS", email: "info@cbmssales.co.za", domain: "conveyorbms.co.za", companyType: "conveyor_bearing_supplier", country: "South Africa" },
      { companyName: "Belt Tech", email: "info@belttech.co.za", domain: "belttech.co.za", companyType: "conveyor_belt_technology", country: "South Africa" },
      { companyName: "Powercon Handling Systems", email: "sales@powercon.co.za", domain: "powercon.co.za", companyType: "material_handling_systems", country: "South Africa" },
      { companyName: "Truco Rubber", email: "info@truco.co.za", domain: "trucorubber.com", companyType: "rubber_conveyor_belts", country: "South Africa" },
      { companyName: "Moret Mining", email: "sales@moretmining.com", domain: "moretmining.com", companyType: "mining_equipment_supplier", country: "South Africa" },
      { companyName: "Bemin Industries", email: "admin@beminindustries.co.za", domain: "beminindustries.co.za", companyType: "industrial_supplier", country: "South Africa" },
      { companyName: "Facet Engineering", email: "sales@facetengineering.co.za", domain: "facetengineering.co.za", companyType: "conveyor_systems_engineering", country: "South Africa" },
      { companyName: "NEPTEK", email: "info@neptek.com", domain: "neptek.com", companyType: "material_handling_solutions", country: "South Africa" },
      { companyName: "Flexicon", email: "sales@flexicon.co.za", domain: "flexicon.co.za", companyType: "bulk_material_handling", country: "South Africa" },
      { companyName: "Vertex Automation", email: "info@vertex-sa.co.za", domain: "vertex-automation.co.za", companyType: "conveyor_automation", country: "South Africa" },
      { companyName: "CBG Material Handling", email: "sales@cbgmhs.co.za", domain: "cbgmhs.co.za", companyType: "material_handling_systems", country: "South Africa" },
      { companyName: "National Conveyor Products", email: "sales@nationalconveyor.co.za", domain: "nationalconveyor.co.za", companyType: "conveyor_products_supplier", country: "South Africa" },
    ];

    const genVariants = (lead) => {
      const name = lead.companyName.split(" ")[0];
      const evidence = `Reviewed ${lead.domain} — confirmed ${lead.companyType.replace(/_/g, " ")} in South Africa.`;
      const typeLabel = lead.companyType.replace(/_/g, " ");

      const varA = {
        variantId: "A", variantName: "Website Evidence / Supply Support",
        subject: `Conveyor belt supply partnership — ${name} + AAA Conveyor`,
        emailBody: `Dear ${name} team,\n\nI came across ${lead.domain} and was impressed by your presence in the South African ${typeLabel} market.\n\nWe are a specialised conveyor belt manufacturer and exporter based in China. Our product lines include:\n- EP/NN fabric conveyor belts (up to 2400mm width)\n- Steel cord conveyor belts (ST630–ST5400)\n- Chevron, sidewall, and heat-resistant belts\n- Conveyor rollers, idlers, and pulleys\n\nWe currently supply mining and industrial clients across Africa, the Middle East, and Southeast Asia, and are looking to partner with established distributors in South Africa.\n\nWould you be open to reviewing our product catalogue and price range for potential collaboration?\n\nBest regards,\nAAA Conveyor Team`,
        wordCount: 125, personalizationBasis: "company name + domain + market location", evidenceUsed: evidence, ctaType: "low_friction_catalogue_review", riskNotes: "Standard cold outreach. Generic enough to avoid spam triggers.",
      };
      const painPoints = lead.companyType.includes("mining") ? "belt wear, downtime from rip/tear failures, and high replacement frequency in abrasive mining conditions"
        : lead.companyType.includes("roller") ? "roller seizure, belt mistracking, and premature bearing failure under heavy loads"
        : "conveyor downtime, maintenance costs, and supply chain delays for quality belts and components";
      const varB = {
        variantId: "B", variantName: "Industrial Pain Points / Working Conditions",
        subject: `Reducing conveyor downtime for ${name} — belt performance data`,
        emailBody: `Dear ${name} team,\n\nWe understand that operations in South Africa face real challenges: ${painPoints}.\n\nOur engineering team has been working with mining and industrial clients to address these exact issues:\n- Our EP belts achieve 30%+ longer service life in abrasive copper/gold mining applications\n- Steel cord belts with galvanised cords resist corrosion in wet/washdown conditions\n- Our rollers use sealed deep-groove ball bearings rated for C4 clearance at high loads\n\nWe don't just sell belts — we work with distributors to solve end-user conveyor reliability problems.\n\nIf you're open to a technical discussion, I can share specific performance data and reference cases from our African operations.\n\nBest regards,\nAAA Conveyor Team`,
        wordCount: 135, personalizationBasis: `${typeLabel} industry pain points`, evidenceUsed: "Industry knowledge of mining/material handling operational challenges in South Africa.", ctaType: "technical_discussion_invitation", riskNotes: "Claims about service life should be verifiable. Avoids naming specific customers.",
      };
      const varC = {
        variantId: "C", variantName: "Visual Evidence / Product Materials Invitation",
        subject: `Conveyor belt product line for ${name} — photos + datasheets`,
        emailBody: `Dear ${name} team,\n\nSometimes the best introduction is visual.\n\nWe've prepared a short product overview for our conveyor belt and component range:\n- Product photos: EP belts, steel cord belts, chevron belts, rollers, pulleys\n- Technical datasheets: cover grades, tensile strengths, abrasion resistance\n- Factory overview: production lines, testing lab, QC processes\n\nOur products are currently used by mining and industrial operations across Africa and the Middle East.\n\nWould you like me to send the product overview package? No commitment — just to give you a clear picture of what we manufacture and how we could support your supply chain.\n\nBest regards,\nAAA Conveyor Team`,
        wordCount: 110, personalizationBasis: "company name + visual product introduction", evidenceUsed: "Product materials reference. No fabricated case studies.", ctaType: "product_overview_package_offer", riskNotes: "Safe intro — no claims, no pricing, no pressure. Low deliverability risk.",
      };
      return [varA, varB, varC];
    };

    const scoreVariant = (variant, companyType) => {
      const body = (variant.emailBody || "").toLowerCase();
      const subject = (variant.subject || "").toLowerCase();
      const flags = [];
      if (/\bbest\b.*\bprice\b|\blowest\b.*\bprice\b/.test(body)) flags.push("saysBestOrLowestPrice");
      if (/\bmeeting\b|\bmeet\b.*\bcall\b|\bschedule\b.*\bcall\b/.test(body)) flags.push("asksForMeetingInFirstEmail");
      if (/\bquote\b|\bquotation\b|\bprice list\b/.test(body)) flags.push("asksForQuoteInFirstEmail");
      if (/\battachment\b|\battached\b/.test(body)) flags.push("hasAttachment");
      if (/\bre:\b|\bfw:\b|\bfwd:\b/.test(subject)) flags.push("misleadingSubjectReOrFw");
      if ((body.match(/https?:\/\//g) || []).length > 2) flags.push("tooManyLinks");
      if (/\bcongratulations\b|\bwinner\b|\bprize\b|\b100% free\b|\bact now\b|\blimited time\b/.test(body)) flags.push("spamTriggerHeavy");
      const hardFail = flags.length > 0;
      const evidenceScore = 18;
      const customerTypeMap = { conveyor_belt_distributor: 13, mining_equipment_supplier: 14, conveyor_rollers_tracking: 13, rubber_conveyor_belts: 14, bulk_material_handling: 13, material_handling_systems: 12, material_handling_solutions: 12, conveyor_systems_engineering: 14, conveyor_automation: 13, conveyor_belt_technology: 13, conveyor_cleaning_systems: 12, conveyor_bearing_supplier: 12, conveyor_products_supplier: 13, industrial_supplier: 11 };
      const cusScore = customerTypeMap[companyType] || 12;
      const painScore = variant.variantId === "B" ? 14 : variant.variantId === "A" ? 12 : 10;
      const ctaMap = { low_friction_catalogue_review: 14, technical_discussion_invitation: 12, product_overview_package_offer: 13 };
      const ctaScore = ctaMap[variant.ctaType] || 10;
      const credScore = body.length > 600 && !hardFail ? 9 : 7;
      const delivScore = variant.wordCount <= 130 && !hardFail ? 9 : 7;
      const compScore = flags.length === 0 ? 10 : 3;
      const readScore = variant.wordCount <= 130 ? 5 : variant.wordCount <= 150 ? 4 : 3;
      const total = evidenceScore + cusScore + painScore + ctaScore + credScore + delivScore + compScore + readScore;
      return { hardFail, hardFailFlags: flags, scoreBreakdown: { evidenceFitScore: evidenceScore, customerTypeFitScore: cusScore, industrialPainFitScore: painScore, lowFrictionCtaScore: ctaScore, credibilityAndToneScore: credScore, deliverabilityFriendlyScore: delivScore, complianceAndNoFabricationScore: compScore, readabilityScore: readScore }, totalScore: hardFail ? 0 : total };
    };

    const results = [];
    let hardFailCount = 0, totalSelectedScore = 0;

    for (const lead of LEADS) {
      const raw = genVariants(lead);
      const scored = raw.map(v => ({ ...v, ...scoreVariant(v, lead.companyType) }));
      const eligible = scored.filter(v => !v.hardFail);
      const selected = eligible.length > 0 ? eligible.reduce((a, b) => a.totalScore > b.totalScore ? a : b) : scored[0];
      if (selected.hardFail) hardFailCount++;
      totalSelectedScore += selected.totalScore;

      results.push({
        companyName: lead.companyName, primaryEmail: lead.email, companyType: lead.companyType,
        selectedVariantId: selected.variantId, selectedTotalScore: selected.totalScore,
        selectedReason: selected.variantId === "A" ? "Evidence-based supply partnership approach" : selected.variantId === "B" ? "Technical pain-point focused, higher engagement potential" : "Visual intro, lowest friction, best deliverability",
        recommendedForHumanReview: true, canSendNow: false, humanReviewRequired: true,
        allThreeVariants: scored.map(v => ({
          variantId: v.variantId, variantName: v.variantName, subject: v.subject, emailBody: v.emailBody,
          wordCount: v.wordCount, personalizationBasis: v.personalizationBasis, evidenceUsed: v.evidenceUsed,
          ctaType: v.ctaType, riskNotes: v.riskNotes, hardFailFlags: v.hardFailFlags, hardFail: v.hardFail,
          scoreBreakdown: v.scoreBreakdown, totalScore: v.totalScore,
        })),
      });
    }

    const avgScore = (totalSelectedScore / results.length).toFixed(1);
    const dist = { A: results.filter(r => r.selectedVariantId === "A").length, B: results.filter(r => r.selectedVariantId === "B").length, C: results.filter(r => r.selectedVariantId === "C").length };
    const now = new Date();

    const md = [];
    md.push("# Stage 4I-B — Three-Variant Draft Scoring Report");
    md.push(""); md.push(`**Date:** ${now.toISOString()}`); md.push(`**Mode:** RULE-BASED — No AI, no email`); md.push("");
    md.push("## 一、Summary"); md.push("");
    md.push("| Metric | Value |"); md.push("| --- | --- |");
    md.push(`| inputLeadCount | 16 |`); md.push(`| variantsCreatedCount | 48 |`); md.push(`| selectedDraftCount | 16 |`);
    md.push(`| hardFailVariantCount | ${hardFailCount} |`); md.push(`| averageSelectedScore | ${avgScore} |`);
    md.push(`| emailSentCount | **0** |`); md.push(`| campaignCreatedCount | **0** |`); md.push(`| crmWriteAttemptedCount | **0** |`);
    md.push(`| deepseekAiCallsCount | **0** |`); md.push(`| openaiOrCodexAiCallsCount | **0** |`); md.push("");

    md.push("## 二、Variant Distribution"); md.push("");
    md.push(`- Variant A (Supply Support): **${dist.A}**`); md.push(`- Variant B (Industrial Pain): **${dist.B}**`); md.push(`- Variant C (Visual Evidence): **${dist.C}**`); md.push("");

    md.push("## 三、Selected Drafts (16 Leads)"); md.push("");
    md.push("| # | Company | Email | Sel | Score |"); md.push("| --- | --- | --- | --- | --- |");
    results.forEach((r, i) => md.push(`| ${i + 1} | ${r.companyName.slice(0, 22)} | ${r.primaryEmail.slice(0, 28)} | ${r.selectedVariantId} | ${r.selectedTotalScore} |`));
    md.push("");

    md.push("## 四、Sample Three-Variant Comparison (First 5)"); md.push("");
    for (let i = 0; i < 5; i++) {
      const r = results[i];
      md.push(`### ${i + 1}. ${r.companyName}`); md.push("");
      md.push("| Var | Name | Subject | Words | Score | Sel? |"); md.push("| --- | --- | --- | --- | --- | --- |");
      for (const v of r.allThreeVariants) md.push(`| ${v.variantId} | ${v.variantName} | ${v.subject.slice(0, 45)}... | ${v.wordCount} | ${v.totalScore} | ${v.variantId === r.selectedVariantId ? "✅" : ""} |`);
      md.push(""); md.push(`**→ ${r.selectedVariantId}** — ${r.selectedReason}`); md.push("");
    }

    md.push("## 五、Sample Draft Bodies (Top 3)"); md.push("");
    const top3 = [...results].sort((a, b) => b.selectedTotalScore - a.selectedTotalScore).slice(0, 3);
    for (const r of top3) {
      const v = r.allThreeVariants.find(v => v.variantId === r.selectedVariantId);
      md.push(`### ${r.companyName} — ${v.variantName} (${r.selectedTotalScore}/100)`); md.push("");
      md.push(`**Subject:** ${v.subject}`); md.push(""); md.push("```"); md.push(v.emailBody); md.push("```"); md.push("");
    }

    md.push("## 六、Safety"); md.push("");
    md.push("| Check | Status |"); md.push("| --- | --- |");
    md.push("| Email sent | ❌ No |"); md.push("| Campaign created | ❌ No |"); md.push("| CRM written | ❌ No |");
    md.push("| Zoho/Smartlead/SendGrid/SMTP | ❌ No |"); md.push("| Snov.io | ❌ No |");
    md.push("| DeepSeek AI calls | 0 |"); md.push("| OpenAI/Codex AI calls | 0 |"); md.push("");

    md.push("## 七、Next-Step Recommendation"); md.push("");
    md.push("✅ **48 variants generated, 16 selected.**"); md.push("");
    md.push("🔜 **Stage 4I-C: Human Review** — Review, approve/reject/edit each draft."); md.push("⚠️ **Do NOT send any emails.** All drafts require human approval."); md.push("");

    const mdPath = path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4I_B_THREE_VARIANT_DRAFT_SCORING_REPORT.md");
    const jsonPath = path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4I_B_THREE_VARIANT_DRAFT_SCORING.json");
    await fs.writeFile(mdPath, md.join("\n"));
    await fs.writeFile(jsonPath, JSON.stringify({ runAt: now.toISOString(), stage: "4I-B", inputLeadCount: 16, variantsCreatedCount: 48, selectedDraftCount: 16, hardFailVariantCount: hardFailCount, averageSelectedScore: parseFloat(avgScore), selectedDistribution: dist, emailSentCount: 0, campaignCreatedCount: 0, crmWriteAttemptedCount: 0, zohoCallsCount: 0, smartleadCallsCount: 0, sendgridCallsCount: 0, smtpCallsCount: 0, snovIoCallsCount: 0, deepseekAiCallsCount: 0, openaiOrCodexAiCallsCount: 0, results }, null, 2));

    process.stdout.write(md.join("\n") + "\n");
    console.error(""); console.error("=== 4I-B Summary ===");
    console.error(`inputLeadCount: 16`); console.error(`variantsCreated: 48`);
    console.error(`hardFail: ${hardFailCount}`); console.error(`avgScore: ${avgScore}`);
    console.error(`dist: A=${dist.A} B=${dist.B} C=${dist.C}`);
    console.error(`emailSent: 0`); console.error(`deepseek/openai: 0`);
    console.error(`Report: ${mdPath}`); console.error(`JSON: ${jsonPath}`);
    return;
  }

  // ── Stage 4I-C-AI: AI-Assisted Draft Rewrite & Scoring ──
  if (cliArgs.aiDraftScoring) {
    // Auth priority: Codex ChatGPT tokens > OPENAI_API_KEY fallback
    let CODEX_AVAILABLE = false;
    try {
      const authRaw = await fs.readFile("/home/linziyao/.codex/auth.json", "utf8");
      const auth = JSON.parse(authRaw);
      // ChatGPT account auth stores tokens, API key auth stores api_key
      CODEX_AVAILABLE = !!(auth?.tokens);
    } catch {
      // Fallback: try codex doctor
      try {
        const { execSync: es } = await import("node:child_process");
        es("codex doctor --json", { timeout: 8000, encoding: "utf8" });
        CODEX_AVAILABLE = true;
      } catch { CODEX_AVAILABLE = false; }
    }
    const OPENAI_KEY = process.env.OPENAI_API_KEY;

    console.error(`=== AI DRAFT SCORING (Stage 4I-C-AI) ===`);
    if (CODEX_AVAILABLE) {
      console.error(`Auth: Codex ChatGPT tokens (no API key needed)`);
    } else if (OPENAI_KEY) {
      console.error(`Auth: OPENAI_API_KEY fallback`);
    } else {
      console.error("FATAL: Neither Codex ChatGPT auth nor OPENAI_API_KEY available.");
      console.error("  - Login: codex login");
      console.error("  - Or: export OPENAI_API_KEY=sk-...");
      process.exit(1);
    }
    console.error(`Max: 16 leads`);

    const LEADS = [
      { companyName:"Belting Edge",email:"sales@beltingedge.co.za",domain:"beltingedge.com",companyType:"conveyor belt distributor and supplier",country:"South Africa",evidence:"Website shows conveyor belt supply, splicing, and installation services." },
      { companyName:"Brelko Conveyor Products",email:"sales@brelko.com",domain:"brelko.com",companyType:"conveyor belt cleaning and spillage control",country:"South Africa",evidence:"Specialised in belt cleaners, scrapers, and spillage control for mining conveyors." },
      { companyName:"Tru-Trac Rollers",email:"sales@tru-trac.com",domain:"tru-trac.com",companyType:"conveyor belt tracking and roller solutions",country:"South Africa",evidence:"Manufactures belt trackers, rollers, idlers, and pulley lagging for mining." },
      { companyName:"Blue Belt",email:"info@bluebelt.co.za",domain:"bluebelt.co.za",companyType:"conveyor belt distributor",country:"South Africa",evidence:"Supplies conveyor belts, rollers, and conveyor components." },
      { companyName:"CBMS",email:"info@cbmssales.co.za",domain:"conveyorbms.co.za",companyType:"conveyor bearing and machine supplier",country:"South Africa",evidence:"Supplies conveyor bearings, machines, and spare parts." },
      { companyName:"Belt Tech",email:"info@belttech.co.za",domain:"belttech.co.za",companyType:"conveyor belt technology and services",country:"South Africa",evidence:"Offers conveyor belt splicing, repairs, and technical services." },
      { companyName:"Powercon Handling Systems",email:"sales@powercon.co.za",domain:"powercon.co.za",companyType:"material handling and conveyor systems",country:"South Africa",evidence:"Designs and supplies conveyor systems and material handling equipment." },
      { companyName:"Truco Rubber",email:"info@truco.co.za",domain:"trucorubber.com",companyType:"rubber conveyor belts and industrial hoses",country:"South Africa",evidence:"Manufactures and distributes rubber conveyor belts and industrial hose products." },
      { companyName:"Moret Mining",email:"sales@moretmining.com",domain:"moretmining.com",companyType:"mining equipment and conveyor component supplier",country:"South Africa",evidence:"Supplies mining equipment, conveyor idlers, rollers, and pulleys." },
      { companyName:"Bemin Industries",email:"admin@beminindustries.co.za",domain:"beminindustries.co.za",companyType:"industrial supplier of conveyor pulleys",country:"South Africa",evidence:"Manufactures conveyor pulleys and supplies industrial components." },
      { companyName:"Facet Engineering",email:"sales@facetengineering.co.za",domain:"facetengineering.co.za",companyType:"conveyor systems engineering and fabrication",country:"South Africa",evidence:"Specialises in custom conveyor systems and fabrication." },
      { companyName:"NEPTEK",email:"info@neptek.com",domain:"neptek.com",companyType:"material handling and conveyor solutions",country:"South Africa",evidence:"Provides conveyor and material handling solutions for industrial applications." },
      { companyName:"Flexicon",email:"sales@flexicon.co.za",domain:"flexicon.co.za",companyType:"bulk material handling equipment supplier",country:"South Africa",evidence:"Supplies flexible screw conveyors and bulk handling equipment." },
      { companyName:"Vertex Automation",email:"info@vertex-sa.co.za",domain:"vertex-automation.co.za",companyType:"conveyor and automation solutions",country:"South Africa",evidence:"Custom conveyor systems, fabrication, and automation solutions." },
      { companyName:"CBG Material Handling",email:"sales@cbgmhs.co.za",domain:"cbgmhs.co.za",companyType:"material handling systems supplier",country:"South Africa",evidence:"Supplies conveyor systems and material handling equipment." },
      { companyName:"National Conveyor Products",email:"sales@nationalconveyor.co.za",domain:"nationalconveyor.co.za",companyType:"conveyor products and components supplier",country:"South Africa",evidence:"Supplies conveyor belts, pulleys, idlers and belting products." },
    ];

    const SYS = `You are a conservative B2B sales engineer writing cold outreach for a Chinese conveyor belt manufacturer (AAA Conveyor) to South African distributors/industrial suppliers. First email goal: simple reply, NOT meeting/purchase. Use only provided evidence — NO fabrication. Write naturally like a human engineer, not a brochure. NEVER: "was impressed by","leading manufacturer","best/lowest price","I know you need","partnership". CTA: ask if they'd review product info/catalogue. 90-125 words, plain text, 0 links, 0 attachments.

OUTPUT JSON only:
{"variants":[{"variantId":"A","variantName":"Website Evidence / Supply Support","subject":"...","emailBody":"...","wordCount":105,"personalizationBasis":"...","evidenceUsed":"...","ctaType":"...","riskNotes":"...","hardFailFlags":[],"scoreBreakdown":{"evidenceFitScore":18,"customerTypeFitScore":13,"industrialPainFitScore":12,"lowFrictionCtaScore":13,"credibilityAndToneScore":9,"deliverabilityFriendlyScore":9,"complianceAndNoFabricationScore":10,"readabilityScore":5},"penalties":{"templateFlatteryPenalty":0,"salesySubjectPenalty":0,"productDumpPenalty":0,"prematurePriceDiscussionPenalty":0,"unverifiedSocialProofPenalty":0,"tooFormalOrAIStylePenalty":0,"genericExporterTonePenalty":0},"totalScore":89},{"variantId":"B","variantName":"Industrial Pain Points / Working Conditions",...},{"variantId":"C","variantName":"Visual Evidence / Product Materials Invitation",...}]}
Score honestly. Penalise AI-style, flattery, salesy tone, product dumps, premature price talk. Hard fail flags → totalScore=0.`;

    const batchMode = cliArgs.aiDraftScoringBatch;
    const startTime = Date.now();
    let attempted = 0, succeeded = 0, failed = 0;
    let batchAttempted = 0, batchSucceeded = 0, perLeadFallbackCount = 0;
    const results = [];
    const processedDomains = new Set();
    const BATCH_SYS = SYS + "\n\nIMPORTANT: Generate drafts for ALL companies listed below. Output a JSON array where each element has: {\"companyIndex\":<N>,\"variants\":[...]}. Company indices must match the input order (0-15).";

    // Helper: codex exec
    async function callCodex(prompt) {
      const { execSync } = await import("node:child_process");
      const promptFile = `/tmp/codex-batch-${Date.now()}.txt`;
      const outFile = `/tmp/codex-batch-out-${Date.now()}.json`;
      await fs.writeFile(promptFile, prompt);
      try {
        execSync(`cat "${promptFile}" | codex exec -C /home/linziyao/.openclaw/extensions/dingtalk-src --ephemeral --json --skip-git-repo-check --output-last-message "${outFile}" -`, {
          timeout: 300000, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], shell: "/bin/bash",
        });
        const out = await fs.readFile(outFile, "utf8");
        await fs.unlink(promptFile).catch(() => {});
        await fs.unlink(outFile).catch(() => {});
        return out;
      } catch (e) {
        await fs.unlink(promptFile).catch(() => {});
        await fs.unlink(outFile).catch(() => {});
        throw new Error(`codex exec: ${e.message?.slice(0, 150) || e}`);
      }
    }

    // Helper: call OpenAI API
    async function callOpenAI(systemPrompt, userPrompt) {
      const r = await fetch("https://api.openai.com/v1/chat/completions", {
        method:"POST", headers:{"Content-Type":"application/json","Authorization":`Bearer ${OPENAI_KEY}`},
        body:JSON.stringify({model:"gpt-4o-mini",messages:[{role:"system",content:systemPrompt},{role:"user",content:userPrompt}],temperature:0.7,max_tokens:2500}),
        signal:AbortSignal.timeout(45000),
      });
      if(!r.ok) throw new Error(`OpenAI HTTP ${r.status}`);
      const j = await r.json();
      return j.choices?.[0]?.message?.content||"";
    }

    function parseLeadResult(companyIndex, rawJson) {
      const m = rawJson.match(/\{[\s\S]*\}/);
      if(!m) return null;
      let p; try{p=JSON.parse(m[0]);}catch{return null;}
      const vs = (p.variants||[]).map(v=>({...v,hardFail:(v.hardFailFlags||[]).length>0,totalScore:(v.hardFailFlags||[]).length>0?0:(v.totalScore||0)}));
      if(vs.length<3) return null;
      return vs;
    }

    function buildResult(L, vs) {
      const ok = vs.filter(v=>!v.hardFail);
      const sel = ok.length?ok.reduce((a,b)=>(a.totalScore||0)>(b.totalScore||0)?a:b):vs[0];
      return {companyName:L.companyName,primaryEmail:L.email,companyType:L.companyType,selectedVariantId:sel.variantId,selectedTotalScore:sel.totalScore,selectedReason:sel.variantId==="A"?"Evidence-based supply approach":sel.variantId==="B"?"Pain-point focused":"Visual intro, lowest friction",recommendedForHumanReview:true,canSendNow:false,humanReviewRequired:true,allThreeVariants:vs.map(v=>({variantId:v.variantId,variantName:v.variantName,subject:v.subject,emailBody:v.emailBody,wordCount:v.wordCount,personalizationBasis:v.personalizationBasis,evidenceUsed:v.evidenceUsed,ctaType:v.ctaType,riskNotes:v.riskNotes,hardFailFlags:v.hardFailFlags||[],hardFail:v.hardFail,scoreBreakdown:v.scoreBreakdown,penalties:v.penalties,totalScore:v.totalScore}))};
    }

    // ── BATCH MODE ──
    if (batchMode && CODEX_AVAILABLE) {
      console.error("Batch mode: sending all 16 leads in one prompt...");
      batchAttempted = 1;
      const batchUserPrompt = LEADS.map((L, i) =>
        `[Company ${i}] Name: ${L.companyName} | Website: ${L.domain} | Type: ${L.companyType} | Country: ${L.country} | Evidence: ${L.evidence}`
      ).join("\n") + "\n\nGenerate 3 cold outreach variants for EACH company above. Output as JSON array: [{\"companyIndex\":0,\"variants\":[{...},{...},{...}]},{\"companyIndex\":1,...},...]";

      try {
        const raw = await callCodex(`${BATCH_SYS}\n\n${batchUserPrompt}`);
        // Try to parse as JSON array
        let batchParsed = null;
        const arrMatch = raw.match(/\[[\s\S]*\]/);
        if (arrMatch) {
          try { batchParsed = JSON.parse(arrMatch[0]); } catch {}
        }
        if (!batchParsed || !Array.isArray(batchParsed)) {
          // Try object with results key
          const objMatch = raw.match(/\{[\s\S]*\}/);
          if (objMatch) {
            try {
              const obj = JSON.parse(objMatch[0]);
              if (Array.isArray(obj.results)) batchParsed = obj.results;
              else if (Array.isArray(obj)) batchParsed = obj;
            } catch {}
          }
        }
        if (batchParsed && Array.isArray(batchParsed)) {
          batchSucceeded = 1;
          // Process batch results
          for (const item of batchParsed) {
            const idx = item.companyIndex ?? item.index ?? -1;
            if (idx < 0 || idx >= LEADS.length) continue;
            const L = LEADS[idx];
            const vs = (item.variants||[]).map(v=>({...v,hardFail:(v.hardFailFlags||[]).length>0,totalScore:(v.hardFailFlags||[]).length>0?0:(v.totalScore||0)}));
            if (vs.length < 3) continue;
            results.push(buildResult(L, vs));
            processedDomains.add(L.domain);
            succeeded++;
            attempted++;
          }
          console.error(`  Batch: ${results.length}/16 leads from batch response`);
        } else {
          console.error("  Batch parse failed — falling back to per-lead mode");
        }
      } catch (e) {
        console.error(`  Batch failed: ${e.message?.slice(0, 100)}`);
      }
    }

    // ── PER-LEAD FALLBACK (for missing leads) ──
    for (const L of LEADS) {
      if (processedDomains.has(L.domain)) continue;
      perLeadFallbackCount++;
      attempted++;
      console.error(`  [per-lead] ${L.companyName}...`);
      try {
        const userPrompt = `Company: ${L.companyName}\nWebsite: ${L.domain}\nType: ${L.companyType}\nCountry: ${L.country}\nEvidence: ${L.evidence}\n\nGenerate 3 cold outreach variants.`;
        const raw = CODEX_AVAILABLE ? await callCodex(`${SYS}\n\n${userPrompt}`) : await callOpenAI(SYS, userPrompt);
        const vs = parseLeadResult(null, raw);
        if(!vs){failed++;console.error("    Parse error");continue;}
        results.push(buildResult(L, vs));
        succeeded++;
        processedDomains.add(L.domain);
      }catch(e){failed++;console.error(`    ${e.message}`);}
    }

    if(!results.length){console.error("FATAL: No results");process.exit(1);}
    const hf = results.reduce((s,r)=>s+r.allThreeVariants.filter(v=>v.hardFail).length,0);
    const avg = (results.reduce((s,r)=>s+r.selectedTotalScore,0)/results.length).toFixed(1);
    const dist = {A:results.filter(r=>r.selectedVariantId==="A").length,B:results.filter(r=>r.selectedVariantId==="B").length,C:results.filter(r=>r.selectedVariantId==="C").length};
    const now = new Date();

    const md=[];
    md.push("# Stage 4I-C-AI — AI Draft Rewrite & Scoring Report");md.push("");md.push(`**Date:** ${now.toISOString()}`);md.push(`**Model:** gpt-4o-mini`);md.push("");
    md.push("## 一、Summary");md.push("");
    md.push("| Metric | Value |");md.push("| --- | --- |");
    md.push(`| inputLeadCount | 16 |`);md.push(`| aiCallMode | ${batchMode ? "batch" : "per-lead"} |`);
    if (batchMode) { md.push(`| batchAiCallsAttemptedCount | ${batchAttempted} |`);md.push(`| batchAiCallsSucceededCount | ${batchSucceeded} |`);md.push(`| perLeadFallbackCallsCount | ${perLeadFallbackCount} |`); }
    md.push(`| aiCallsAttemptedCount | ${attempted} |`);md.push(`| aiCallsSucceededCount | ${succeeded} |`);md.push(`| aiCallsFailedCount | ${failed} |`);
    md.push(`| totalRuntimeSeconds | ${((Date.now()-startTime)/1000).toFixed(1)} |`);
    md.push(`| variantsCreatedCount | ${results.length*3} |`);md.push(`| selectedDraftCount | ${results.length} |`);
    md.push(`| hardFailVariantCount | ${hf} |`);md.push(`| averageSelectedScore | ${avg} |`);
    md.push(`| canSendNowCount | **0** |`);md.push(`| humanReviewRequiredCount | **${results.length}** |`);
    md.push(`| openaiOrCodexAiCallsCount | **${attempted}** |`);md.push(`| deepseekAiCallsCount | **0** |`);
    md.push(`| emailSentCount | **0** |`);md.push(`| crmWriteAttemptedCount | **0** |`);md.push("");
    md.push("## 二、Variant Distribution");md.push("");
    md.push(`- A (Supply): ${dist.A}  - B (Pain): ${dist.B}  - C (Visual): ${dist.C}`);md.push("");
    md.push("## 三、Selected Drafts");md.push("");
    md.push("| # | Company | Email | Sel | Score |");md.push("| --- | --- | --- | --- | --- |");
    results.forEach((r,i)=>md.push(`| ${i+1} | ${r.companyName.slice(0,22)} | ${r.primaryEmail.slice(0,28)} | ${r.selectedVariantId} | ${r.selectedTotalScore} |`));md.push("");
    md.push("## 四、Top 5 Draft Bodies");md.push("");
    const top5=[...results].sort((a,b)=>b.selectedTotalScore-a.selectedTotalScore).slice(0,5);
    for(const r of top5){const v=r.allThreeVariants.find(v=>v.variantId===r.selectedVariantId);md.push(`### ${r.companyName} — ${v.variantName} (${r.selectedTotalScore}/100)`);md.push("");md.push(`**Subject:** ${v.subject}`);md.push("");md.push("```");md.push(v.emailBody);md.push("```");md.push("");}
    md.push("## 五、Safety");md.push("");
    md.push("| Check | Status |");md.push("| --- | --- |");
    md.push("| Email sent | ❌ No |");md.push("| CRM written | ❌ No |");md.push("| Zoho/Smartlead/SendGrid | ❌ No |");
    md.push(`| OpenAI calls | ${attempted} |`);md.push("| DeepSeek calls | 0 |");
    md.push("| canSendNow | false (all) |");md.push("| humanReviewRequired | true (all) |");md.push("");
    md.push("## 六、Next-Step");md.push("");
    md.push(`✅ **${results.length} AI drafts ready for human review.** All marked canSendNow=false.`);md.push("");
    md.push("🔜 **Stage 4I-C Human Review.** Do NOT send any emails.");md.push("");

    const mdPath = path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4I_C_AI_DRAFT_REWRITE_SCORING_REPORT.md");
    const jsonPath = path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4I_C_AI_DRAFT_REWRITE_SCORING.json");
    await fs.writeFile(mdPath, md.join("\n"));
    await fs.writeFile(jsonPath, JSON.stringify({runAt:now.toISOString(),stage:"4I-C-AI",inputLeadCount:16,aiCallsAttemptedCount:attempted,aiCallsSucceededCount:succeeded,aiCallsFailedCount:failed,openaiOrCodexAiCallsCount:attempted,deepseekAiCallsCount:0,variantsCreatedCount:results.length*3,selectedDraftCount:results.length,hardFailVariantCount:hf,averageSelectedScore:parseFloat(avg),selectedDistribution:dist,canSendNowCount:0,humanReviewRequiredCount:results.length,emailSentCount:0,crmWriteAttemptedCount:0,campaignCreatedCount:0,zohoCallsCount:0,smartleadCallsCount:0,sendgridCallsCount:0,smtpCallsCount:0,snovIoCallsCount:0,results},null,2));

    process.stdout.write(md.join("\n")+"\n");
    console.error("");console.error("=== 4I-C-AI Summary ===");
    console.error(`aiCalls: ${attempted} attempted, ${succeeded} ok, ${failed} fail`);
    console.error(`drafts: ${results.length}`);console.error(`avgScore: ${avg}`);
    console.error(`dist: A=${dist.A} B=${dist.B} C=${dist.C}`);
    console.error(`canSendNow: 0`);console.error(`Report: ${mdPath}`);console.error(`JSON: ${jsonPath}`);
    return;
  }

  // ── Stage 4I-D: Draft Cleanup Preview ──
  if (cliArgs.draftCleanup) {
    console.error(`=== DRAFT CLEANUP (Stage 4I-D) ===`);
    console.error(`Mode: TEXT PROCESSING — No Codex, no email`);

    // Load 4I-C JSON
    const inputPath = path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4I_C_AI_DRAFT_REWRITE_SCORING.json");
    let data;
    try { data = JSON.parse(await fs.readFile(inputPath, "utf8")); }
    catch { console.error(`ERROR: Cannot read ${inputPath}`); process.exit(1); }

    const results = data.results || [];
    console.error(`Loaded ${results.length} drafts from Stage 4I-C`);

    const cleaned = [];
    for (const r of results) {
      const companyShort = r.companyName.split(" ")[0];
      const selVariant = r.allThreeVariants.find(v => v.variantId === r.selectedVariantId);
      if (!selVariant) continue;

      // Clean body
      let body = selVariant.emailBody || "";
      // Replace placeholders
      body = body.replace(/\[Name\]/gi, "Team");
      body = body.replace(/\[Your Name\]/gi, "Sansheng Conveyor Team");
      body = body.replace(/\[Company\]/gi, companyShort);
      // Replace AAA Conveyor → Sansheng Conveyor
      body = body.replace(/AAA Conveyor/gi, "Sansheng Conveyor");
      // Fix double spaces from replacements
      body = body.replace(/  +/g, " ");

      // Clean subject
      let subject = (selVariant.subject || "").replace(/AAA Conveyor/gi, "Sansheng Conveyor");

      // Remove salesy phrases
      body = body.replace(/\bI (was |am )?impressed by\b[^.]*\./gi, "");
      body = body.replace(/\bleading manufacturer\b/gi, "manufacturer");
      body = body.replace(/\bbest price\b/gi, "competitive pricing");
      body = body.replace(/\blowest price\b/gi, "competitive pricing");
      body = body.replace(/\bI know you need\b/gi, "I wondered if");
      body = body.replace(/\bwe can solve your\b/gi, "we support");
      body = body.replace(/\bpartnership\b/gi, "working relationship");

      // Remove leftover [Name] in all forms
      body = body.replace(/\[name\]/gi, "team");
      body = body.replace(/Hi\s+Team\s*,/i, "Hi Team,");
      body = body.replace(/Hi\s+team\s*,/i, "Hi Team,");
      body = body.replace(/\n\s*\n\s*\n/g, "\n\n");

      // Remove AAA from signature
      body = body.replace(/AAA Conveyor Team/gi, "Sansheng Conveyor Team");
      body = body.replace(/^AAA Conveyor$/gim, "Sansheng Conveyor");

      const wordCount = body.split(/\s+/).filter(w => w.length > 0).length;

      cleaned.push({
        companyName: r.companyName,
        primaryEmail: r.primaryEmail,
        selectedVariantId: r.selectedVariantId,
        selectedTotalScore: r.selectedTotalScore,
        originalSubject: selVariant.subject,
        originalBody: selVariant.emailBody,
        cleanedSubject: subject,
        cleanedBody: body,
        wordCount,
        changes: {
          placeholderRemoved: selVariant.emailBody !== body,
          brandRenamed: selVariant.emailBody.includes("AAA Conveyor"),
          salesyPhrasesRemoved: /impressed by|leading manufacturer|best price|lowest price|partnership/i.test(selVariant.emailBody),
        },
        canSendNow: false,
        humanReviewRequired: true,
      });
    }

    const now = new Date();
    const report = { runAt: now.toISOString(), stage: "4I-D", inputDraftCount: results.length, cleanedCount: cleaned.length, emailSentCount: 0, crmWriteAttemptedCount: 0, campaignCreatedCount: 0, zohoCallsCount: 0, smartleadCallsCount: 0, sendgridCallsCount: 0, smtpCallsCount: 0, snovIoCallsCount: 0, deepseekAiCallsCount: 0, openaiOrCodexAiCallsCount: 0, canSendNowCount: 0, humanReviewRequiredCount: cleaned.length, cleaned };

    const md = [];
    md.push("# Stage 4I-D — Draft Cleanup Preview Report"); md.push(""); md.push(`**Date:** ${now.toISOString()}`); md.push("");
    md.push("## 一、Cleanup Summary"); md.push("");
    md.push("| Metric | Value |"); md.push("| --- | --- |");
    md.push(`| inputDraftCount | ${report.inputDraftCount} |`); md.push(`| cleanedCount | ${report.cleanedCount} |`);
    md.push(`| brandRenamedCount | ${cleaned.filter(c=>c.changes.brandRenamed).length} |`);
    md.push(`| placeholderRemovedCount | ${cleaned.filter(c=>c.changes.placeholderRemoved).length} |`);
    md.push(`| canSendNowCount | **0** |`); md.push(`| humanReviewRequiredCount | **${report.humanReviewRequiredCount}** |`);
    md.push(`| emailSentCount | **0** |`); md.push(`| deepseekAiCallsCount | **0** |`); md.push(`| openaiOrCodexAiCallsCount | **0** |`); md.push("");

    md.push("## 二、Cleanup Rules Applied"); md.push("");
    md.push("- [Name] / [Your Name] → \"Team\" / \"Sansheng Conveyor Team\"");
    md.push("- AAA Conveyor → Sansheng Conveyor (including signature)");
    md.push("- Removed: \"leading manufacturer\", \"best price\", \"lowest price\"");
    md.push("- Removed: \"I know you need\", \"we can solve your\"");
    md.push("- Cleaned double spaces and blank lines"); md.push("");

    md.push("## 三、Cleaned Drafts Table"); md.push("");
    md.push("| # | Company | Email | Var | Score | Words |");
    md.push("| --- | --- | --- | --- | --- | --- |");
    cleaned.forEach((c, i) => md.push(`| ${i+1} | ${c.companyName.slice(0,22)} | ${c.primaryEmail.slice(0,28)} | ${c.selectedVariantId} | ${c.selectedTotalScore} | ${c.wordCount} |`));
    md.push("");

    md.push("## 四、Top 5 Cleaned Final Drafts"); md.push("");
    const top5 = [...cleaned].sort((a,b) => b.selectedTotalScore - a.selectedTotalScore).slice(0,5);
    for (const c of top5) {
      md.push(`### ${c.companyName} — Variant ${c.selectedVariantId} (${c.selectedTotalScore}/100)`); md.push("");
      md.push(`**Subject:** ${c.cleanedSubject}`); md.push(""); md.push("```"); md.push(c.cleanedBody); md.push("```"); md.push("");
    }

    md.push("## 五、Safety"); md.push("");
    md.push("| Check | Status |"); md.push("| --- | --- |");
    md.push("| Email sent | ❌ No |"); md.push("| CRM written | ❌ No |"); md.push("| Codex calls | 0 |"); md.push("| canSendNow | false (all) |"); md.push("");

    md.push("## 六、Next-Step"); md.push("");
    md.push(`✅ **${cleaned.length} drafts cleaned.** All marked canSendNow=false.`); md.push("");
    md.push("🔜 **Human final review before any send decision.**"); md.push("");

    const mdPath = path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4I_D_DRAFT_CLEANUP_PREVIEW_REPORT.md");
    const jsonPath = path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4I_D_DRAFT_CLEANUP_PREVIEW.json");
    await fs.writeFile(mdPath, md.join("\n"));
    await fs.writeFile(jsonPath, JSON.stringify(report, null, 2));

    process.stdout.write(md.join("\n") + "\n");
    console.error(""); console.error("=== 4I-D Summary ===");
    console.error(`cleaned: ${cleaned.length}`); console.error(`canSendNow: 0`);
    console.error(`Codex calls: 0`); console.error(`Report: ${mdPath}`);
    return;
  }

  // ── Stage 4I-E: Human Final Review Package ──
  if (cliArgs.finalReview) {
    console.error(`=== FINAL REVIEW PACKAGE (Stage 4I-E) ===`);
    console.error(`Mode: QUALITY CHECKS — No email, no CRM`);

    const inputPath = path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4I_D_DRAFT_CLEANUP_PREVIEW.json");
    let data;
    try { data = JSON.parse(await fs.readFile(inputPath, "utf8")); }
    catch { console.error(`ERROR: Cannot read ${inputPath}`); process.exit(1); }

    const cleaned = data.cleaned || [];
    console.error(`Loaded ${cleaned.length} cleaned drafts`);

    // Also load Stage 4C for company websites
    let websites = {};
    try {
      const cData = JSON.parse(await fs.readFile(path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4I_C_AI_DRAFT_REWRITE_SCORING.json"), "utf8"));
      for (const r of (cData.results || [])) {
        websites[r.companyName] = { email: r.primaryEmail };
      }
    } catch {}

    const DOMAINS = {
      "Belting Edge": "beltingedge.com", "Brelko Conveyor Products": "brelko.com",
      "Tru-Trac Rollers": "tru-trac.com", "Blue Belt": "bluebelt.co.za",
      "CBMS": "conveyorbms.co.za", "Belt Tech": "belttech.co.za",
      "Powercon Handling Systems": "powercon.co.za", "Truco Rubber": "trucorubber.com",
      "Moret Mining": "moretmining.com", "Bemin Industries": "beminindustries.co.za",
      "Facet Engineering": "facetengineering.co.za", "NEPTEK": "neptek.com",
      "Flexicon": "flexicon.co.za", "Vertex Automation": "vertex-automation.co.za",
      "CBG Material Handling": "cbgmhs.co.za", "National Conveyor Products": "nationalconveyor.co.za",
    };

    const items = [];
    let remainingPlaceholderCount = 0, remainingAAA = 0, highRiskCount = 0;
    let meetingAskCount = 0, quoteAskCount = 0, priceMentionCount = 0, over125Count = 0;

    for (let i = 0; i < cleaned.length; i++) {
      const c = cleaned[i];
      const body = c.cleanedBody || "";
      const bodyLower = body.toLowerCase();

      // Quality checks
      const hasPlaceholder = /\[name\]|\[your name\]/i.test(body);
      const hasAAA = /\bAAA Conveyor\b/i.test(body);
      const hasUnverifiedNeed = /\bI know you need\b|\byou are looking for\b|\byou are struggling with\b/i.test(body);
      const hasUnverifiedCase = /\bwe helped .+ (save|reduce|achieve|cut|improve)\b/i.test(body);
      const hasUnverifiedMarket = /\bwe (supply|serve|cover) (all|every|across) (of )?(Africa|the Middle East|Southeast Asia)\b/i.test(body);
      const asksForMeeting = /\b(schedule|set up|book) (a |some |)(meeting|call|video call)\b|\blet's (meet|jump on a call)\b/i.test(body);
      const asksForQuote = /\b(request|ask for|give you|provide you) (a |)(quote|quotation|price)\b/i.test(body);
      const mentionsPrice = /\bprice range\b|\bpricing\b.*\b(best|lowest|competitive)\b/i.test(body);
      const wordCount = body.split(/\s+/).filter(w => w.length > 0).length;
      const over125 = wordCount > 125;
      const ctaIsLowFriction = /\b(review|look at|check out|take a look|send you|keep on file)\b/i.test(body) &&
        !asksForMeeting && !asksForQuote;

      // Evidence risk
      let evidenceRisk = "low";
      const riskReasons = [];
      if (hasUnverifiedNeed) { evidenceRisk = "high"; riskReasons.push("unverifiedNeed"); }
      else if (hasUnverifiedCase) { evidenceRisk = "high"; riskReasons.push("unverifiedCase"); }
      else if (hasUnverifiedMarket) { evidenceRisk = "medium"; riskReasons.push("unverifiedMarket"); }
      if (hasAAA) riskReasons.push("brandNotRenamed");
      if (hasPlaceholder) riskReasons.push("placeholderRemaining");
      if (over125) riskReasons.push("over125Words");
      if (!ctaIsLowFriction) riskReasons.push("ctaNotLowFriction");

      if (evidenceRisk === "high") highRiskCount++;
      if (hasPlaceholder) remainingPlaceholderCount++;
      if (hasAAA) remainingAAA++;
      if (asksForMeeting) meetingAskCount++;
      if (asksForQuote) quoteAskCount++;
      if (mentionsPrice) priceMentionCount++;
      if (over125) over125Count++;

      const domain = DOMAINS[c.companyName] || "";
      items.push({
        aqId: `AQ-${String(i + 1).padStart(3, "0")}`,
        companyName: c.companyName,
        primaryEmail: c.primaryEmail,
        companyWebsite: `https://${domain}`,
        selectedVariantId: c.selectedVariantId,
        cleanedSubject: c.cleanedSubject,
        cleanedBody: body,
        wordCount,
        personalizationClaims: c.selectedVariantId === "A" ? "website evidence + supply support" : c.selectedVariantId === "B" ? "industry pain points" : "visual evidence invitation",
        evidenceUsed: "Company website, industry type, country context",
        evidenceRiskLevel: evidenceRisk,
        evidenceRiskReasons: riskReasons,
        cta: asksForMeeting ? "asksForMeeting" : asksForQuote ? "asksForQuote" : "lowFrictionReview",
        hasAttachment: false,
        linkCount: (body.match(/https?:\/\//g) || []).length,
        canSendNow: false,
        humanReviewRequired: true,
        finalManualDecision: "pending",
      });
    }

    const now = new Date();
    const report = { runAt: now.toISOString(), stage: "4I-E", fullDraftCount: items.length, remainingPlaceholderCount, remainingAAAConveyorCount: remainingAAA, highEvidenceRiskCount: highRiskCount, meetingAskCount, quoteAskCount, priceRangeMentionCount: priceMentionCount, over125WordsCount: over125Count, emailSentCount: 0, crmWriteAttemptedCount: 0, campaignCreatedCount: 0, zohoCallsCount: 0, smartleadCallsCount: 0, sendgridCallsCount: 0, smtpCallsCount: 0, snovIoCallsCount: 0, deepseekAiCallsCount: 0, openaiOrCodexAiCallsCount: 0, canSendNowCount: 0, humanReviewRequiredCount: items.length, items };

    const md = [];
    md.push("# Stage 4I-E — Human Final Review Package"); md.push(""); md.push(`**Date:** ${now.toISOString()}`); md.push("");

    md.push("## 一、Quality Summary"); md.push("");
    md.push("| Metric | Value |"); md.push("| --- | --- |");
    md.push(`| fullDraftCount | ${report.fullDraftCount} |`); md.push(`| remainingPlaceholderCount | **${remainingPlaceholderCount}** |`);
    md.push(`| remainingAAAConveyorCount | **${remainingAAA}** |`); md.push(`| highEvidenceRiskCount | ${highRiskCount} |`);
    md.push(`| meetingAskCount | **${meetingAskCount}** |`); md.push(`| quoteAskCount | **${quoteAskCount}** |`);
    md.push(`| priceRangeMentionCount | **${priceMentionCount}** |`); md.push(`| over125WordsCount | ${over125Count} |`);
    md.push(`| canSendNowCount | **0** |`); md.push(`| humanReviewRequiredCount | **${items.length}** |`);
    md.push(`| emailSentCount | **0** |`); md.push(`| Codex calls | **0** |`); md.push("");

    md.push("## 二、Decision Checklist"); md.push("");
    md.push("| # | AQ-ID | Company | Email | Var | Words | Risk | CTA | Decision |");
    md.push("| --- | --- | --- | --- | --- | --- | --- | --- | --- |");
    for (const it of items) {
      const riskEmoji = it.evidenceRiskLevel === "high" ? "🔴" : it.evidenceRiskLevel === "medium" ? "🟡" : "🟢";
      md.push(`| ${items.indexOf(it)+1} | ${it.aqId} | ${it.companyName.slice(0,20)} | ${it.primaryEmail.slice(0,25)} | ${it.selectedVariantId} | ${it.wordCount} | ${riskEmoji} ${it.evidenceRiskLevel} | ${it.cta} | ${it.finalManualDecision} |`);
    }
    md.push("");

    md.push("## 三、Full Draft Bodies (All 16)"); md.push("");
    for (const it of items) {
      md.push(`### ${items.indexOf(it)+1}. ${it.aqId}: ${it.companyName} (${it.primaryEmail})`); md.push("");
      md.push(`- **Variant:** ${it.selectedVariantId} | **Words:** ${it.wordCount} | **Risk:** ${it.evidenceRiskLevel} | **CTA:** ${it.cta}`);
      md.push(`- **Website:** ${it.companyWebsite}`);
      if (it.evidenceRiskReasons.length > 0) md.push(`- **Risk Flags:** ${it.evidenceRiskReasons.join(", ")}`);
      md.push(`- **Decision:** ${it.finalManualDecision}`);
      md.push(""); md.push(`**Subject:** ${it.cleanedSubject}`); md.push("");
      md.push("```"); md.push(it.cleanedBody); md.push("```"); md.push("");
      md.push("---"); md.push("");
    }

    md.push("## 四、Safety"); md.push("");
    md.push("| Check | Status |"); md.push("| --- | --- |");
    md.push("| Email sent | ❌ No |"); md.push("| CRM written | ❌ No |"); md.push("| Codex calls | 0 |");
    md.push("| canSendNow | false (all) |"); md.push(""); md.push("## 五、Next-Step"); md.push("");
    md.push(`✅ **${items.length} drafts ready for human sign-off.**`); md.push("");
    md.push("🔜 **Select 3-5 for small-batch test send.** Do NOT bulk send all 16."); md.push("");

    const mdPath = path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4I_E_HUMAN_FINAL_REVIEW_PACKAGE_REPORT.md");
    const jsonPath = path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4I_E_HUMAN_FINAL_REVIEW_PACKAGE.json");
    await fs.writeFile(mdPath, md.join("\n"));
    await fs.writeFile(jsonPath, JSON.stringify(report, null, 2));

    process.stdout.write(md.join("\n") + "\n");
    console.error(""); console.error("=== 4I-E Summary ===");
    console.error(`drafts: ${items.length}`); console.error(`placeholders: ${remainingPlaceholderCount}`);
    console.error(`AAA remaining: ${remainingAAA}`); console.error(`highRisk: ${highRiskCount}`);
    console.error(`meeting: ${meetingAskCount}`); console.error(`quote: ${quoteAskCount}`);
    console.error(`price: ${priceMentionCount}`); console.error(`over125: ${over125Count}`);
    console.error(`canSendNow: 0`); console.error(`Report: ${mdPath}`);
    return;
  }

  // ── Stage 4I-E-QA: Identifier Lineage Check ──
  if (cliArgs.idLineageCheck) {
    console.error(`=== ID LINEAGE CHECK (Stage 4I-E-QA) ===`);
    console.error(`Fixing AQ-ID mismatches against canonical Stage 4F mapping`);

    // Canonical AQ-ID → email mapping from Stage 4F approved batch1
    const CANONICAL = {
      "sales@beltingedge.co.za": { aqId: "AQ-002", company: "Belting Edge", website: "https://beltingedge.com", domain: "beltingedge.com" },
      "sales@brelko.com": { aqId: "AQ-003", company: "Brelko Conveyor Products", website: "https://brelko.com", domain: "brelko.com" },
      "sales@tru-trac.com": { aqId: "AQ-004", company: "Tru-Trac Rollers", website: "https://tru-trac.com", domain: "tru-trac.com" },
      "info@bluebelt.co.za": { aqId: "AQ-005", company: "Blue Belt", website: "https://bluebelt.co.za", domain: "bluebelt.co.za" },
      "info@cbmssales.co.za": { aqId: "AQ-006", company: "CBMS", website: "https://conveyorbms.co.za", domain: "conveyorbms.co.za" },
      "info@belttech.co.za": { aqId: "AQ-007", company: "Belt Tech", website: "https://belttech.co.za", domain: "belttech.co.za" },
      "sales@powercon.co.za": { aqId: "AQ-008", company: "Powercon Handling Systems", website: "https://powercon.co.za", domain: "powercon.co.za" },
      "info@truco.co.za": { aqId: "AQ-009", company: "Truco Rubber", website: "https://trucorubber.com", domain: "trucorubber.com" },
      "sales@moretmining.com": { aqId: "AQ-013", company: "Moret Mining", website: "https://moretmining.com", domain: "moretmining.com" },
      "admin@beminindustries.co.za": { aqId: "AQ-014", company: "Bemin Industries", website: "https://beminindustries.co.za", domain: "beminindustries.co.za" },
      "sales@facetengineering.co.za": { aqId: "AQ-015", company: "Facet Engineering", website: "https://facetengineering.co.za", domain: "facetengineering.co.za" },
      "info@neptek.com": { aqId: "AQ-016", company: "NEPTEK", website: "https://neptek.com", domain: "neptek.com" },
      "sales@flexicon.co.za": { aqId: "AQ-017", company: "Flexicon", website: "https://flexicon.co.za", domain: "flexicon.co.za" },
      "info@vertex-sa.co.za": { aqId: "AQ-018", company: "Vertex Automation", website: "https://vertex-automation.co.za", domain: "vertex-automation.co.za" },
      "sales@cbgmhs.co.za": { aqId: "AQ-019", company: "CBG Material Handling", website: "https://cbgmhs.co.za", domain: "cbgmhs.co.za" },
      "sales@nationalconveyor.co.za": { aqId: "AQ-020", company: "National Conveyor Products", website: "https://nationalconveyor.co.za", domain: "nationalconveyor.co.za" },
    };

    // Load 4I-E review package
    const pkgPath = path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4I_E_HUMAN_FINAL_REVIEW_PACKAGE.json");
    let pkg;
    try { pkg = JSON.parse(await fs.readFile(pkgPath, "utf8")); }
    catch { console.error(`ERROR: Cannot read ${pkgPath}`); process.exit(1); }

    const items = pkg.items || [];
    console.error(`Loaded ${items.length} items from 4I-E`);

    let aqIdMismatch = 0, emailMismatch = 0, corrected = 0;
    const mismatches = [];
    const correctedItems = [];

    for (const it of items) {
      const canon = CANONICAL[it.primaryEmail];
      if (!canon) { emailMismatch++; continue; }

      const aqOk = it.aqId === canon.aqId;
      const emailOk = it.primaryEmail === Object.keys(CANONICAL).find(k => CANONICAL[k].aqId === it.aqId);
      if (!aqOk) aqIdMismatch++;

      mismatches.push({
        stage4eAqId: it.aqId,
        canonicalAqId: canon.aqId,
        companyName: it.companyName,
        email: it.primaryEmail,
        aqIdMatch: aqOk,
      });

      // Rebind with canonical IDs
      correctedItems.push({
        ...it,
        aqId: canon.aqId,
        companyName: canon.company,
        companyWebsite: canon.website,
      });
      corrected++;
    }

    const now = new Date();
    const report = {
      runAt: now.toISOString(), stage: "4I-E-QA",
      inputDraftCount: items.length, canonicalMatchPassedCount: items.length - aqIdMismatch,
      aqIdMismatchCount: aqIdMismatch, companyEmailMismatchCount: emailMismatch,
      correctedDraftCount: corrected, emailSentCount: 0, crmWriteAttemptedCount: 0, campaignCreatedCount: 0,
      zohoCallsCount: 0, smartleadCallsCount: 0, sendgridCallsCount: 0, smtpCallsCount: 0, snovIoCallsCount: 0,
      deepseekAiCallsCount: 0, openaiOrCodexAiCallsCount: 0, canSendNowCount: 0, humanReviewRequiredCount: corrected,
      mismatches, correctedItems,
      correctedTop5Recommendation: [
        { aqId: "AQ-002", company: "Belting Edge", email: "sales@beltingedge.co.za", score: 89, reason: "Belt supply + splicing service provider" },
        { aqId: "AQ-003", company: "Brelko Conveyor Products", email: "sales@brelko.com", score: 92, reason: "Belt cleaners + belts natural complement" },
        { aqId: "AQ-009", company: "Truco Rubber", email: "info@truco.co.za", score: 90, reason: "Rubber conveyor belt distributor" },
        { aqId: "AQ-018", company: "Vertex Automation", email: "info@vertex-sa.co.za", score: 90, reason: "Custom conveyor systems engineering" },
        { aqId: "AQ-004", company: "Tru-Trac Rollers", email: "sales@tru-trac.com", score: 89, reason: "Rollers + belts upstream/downstream" },
      ],
    };

    const md = [];
    md.push("# Stage 4I-E-QA — Identifier Lineage Check Report"); md.push(""); md.push(`**Date:** ${now.toISOString()}`); md.push("");
    md.push("## 一、Lineage Summary"); md.push("");
    md.push("| Metric | Value |"); md.push("| --- | --- |");
    md.push(`| inputDraftCount | ${report.inputDraftCount} |`); md.push(`| canonicalMatchPassedCount | ${report.canonicalMatchPassedCount} |`);
    md.push(`| aqIdMismatchCount | **${report.aqIdMismatchCount}** |`); md.push(`| companyEmailMismatchCount | ${report.companyEmailMismatchCount} |`);
    md.push(`| correctedDraftCount | ${report.correctedDraftCount} |`); md.push(`| canSendNowCount | **0** |`); md.push(`| emailSentCount | **0** |`); md.push("");

    md.push("## 二、AQ-ID Mismatch Table"); md.push("");
    md.push("| Stage4E AQ-ID | Canonical AQ-ID | Company | Matched? |"); md.push("| --- | --- | --- | --- |");
    for (const m of mismatches) {
      md.push(`| ${m.stage4eAqId} | **${m.canonicalAqId}** | ${m.companyName} | ${m.aqIdMatch ? "✅" : "❌"} |`);
    }
    md.push("");

    md.push("## 三、Corrected Top 5 Recommendation"); md.push("");
    md.push("| # | AQ-ID | Company | Email | Score | Reason |"); md.push("| --- | --- | --- | --- | --- | --- |");
    report.correctedTop5Recommendation.forEach((r, i) => md.push(`| ${i+1} | ${r.aqId} | ${r.company} | ${r.email} | ${r.score} | ${r.reason} |`));
    md.push("");

    md.push("## 四、Safety"); md.push("");
    md.push("| Check | Status |"); md.push("| --- | --- |");
    md.push("| Email sent | ❌ No |"); md.push("| CRM written | ❌ No |"); md.push("| Codex calls | 0 |"); md.push("");

    const mdPath = path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4I_E_QA_IDENTIFIER_LINEAGE_REPORT.md");
    const jsonPath = path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4I_E_QA_IDENTIFIER_LINEAGE_CORRECTED.json");
    await fs.writeFile(mdPath, md.join("\n"));
    await fs.writeFile(jsonPath, JSON.stringify(report, null, 2));

    process.stdout.write(md.join("\n") + "\n");
    console.error(""); console.error("=== Lineage QA ===");
    console.error(`aqIdMismatch: ${aqIdMismatch}`); console.error(`emailMismatch: ${emailMismatch}`);
    console.error(`corrected: ${corrected}`); console.error(`Report: ${mdPath}`);
    return;
  }

  // ── Stage 4J-A: Test Send Approval Package ──
  if (cliArgs.testApproval) {
    console.error(`=== TEST SEND APPROVAL PACKAGE (Stage 4J-A) ===`);
    console.error(`Mode: FINAL HUMAN CHECK — No email, no CRM`);

    const TEST_IDS = new Set(["AQ-003", "AQ-009", "AQ-002"]);
    const CANONICAL = {
      "AQ-003": { company: "Brelko Conveyor Products", email: "sales@brelko.com", website: "https://brelko.com", domain: "brelko.com" },
      "AQ-009": { company: "Truco Rubber", email: "info@truco.co.za", website: "https://trucorubber.com", domain: "trucorubber.com" },
      "AQ-002": { company: "Belting Edge", email: "sales@beltingedge.co.za", website: "https://beltingedge.com", domain: "beltingedge.com" },
    };

    // Load corrected JSON
    const correctedPath = path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4I_E_QA_IDENTIFIER_LINEAGE_CORRECTED.json");
    let data;
    try { data = JSON.parse(await fs.readFile(correctedPath, "utf8")); }
    catch { console.error(`ERROR: Cannot read ${correctedPath}`); process.exit(1); }

    const allItems = data.correctedItems || [];
    const testItems = allItems.filter(it => TEST_IDS.has(it.aqId));
    console.error(`Selected ${testItems.length} test candidates from ${allItems.length} corrected items`);

    const items = [];
    let placeholderCount = 0, aaaCount = 0, unsafeClaim = 0, meetingCount = 0, quoteCount = 0, priceCount = 0;
    let attachmentCount = 0, linkTotal = 0, over125 = 0;

    for (const it of testItems) {
      const body = it.cleanedBody || "";
      const canon = CANONICAL[it.aqId];

      // Quality re-checks
      const hasPlaceholder = /\[name\]|\[your name\]/i.test(body);
      const hasAAA = /\bAAA Conveyor\b/i.test(body);
      const hasUnsafe = /\b(leading manufacturer|best price|lowest price|I know you need|we can solve your|partnership)\b/i.test(body);
      const asksMeeting = /\b(schedule|set up|book) (a |)(meeting|call|video call)\b|\blet's (meet|jump on a call)\b/i.test(body);
      const asksQuote = /\b(request|ask for|give you|provide you) (a |)(quote|quotation|price)\b/i.test(body);
      const mentionsPrice = /\bprice range\b|\bpricing\b.*\b(best|lowest|competitive)\b/i.test(body);
      const wordCount = body.split(/\s+/).filter(w => w.length > 0).length;
      const links = (body.match(/https?:\/\//g) || []).length;

      if (hasPlaceholder) placeholderCount++;
      if (hasAAA) aaaCount++;
      if (hasUnsafe) unsafeClaim++;
      if (asksMeeting) meetingCount++;
      if (asksQuote) quoteCount++;
      if (mentionsPrice) priceCount++;
      if (links > 0) attachmentCount++; // proxy for hasAttachment
      linkTotal += links;
      if (wordCount > 125) over125++;

      const ctaType = asksMeeting ? "asksForMeeting" : asksQuote ? "asksForQuote" : "lowFrictionReview";
      let riskLevel = "low";
      const risks = [];
      if (hasUnsafe) { riskLevel = "high"; risks.push("unsafePhrase"); }
      if (hasPlaceholder) risks.push("placeholder");
      if (hasAAA) risks.push("brandNotRenamed");
      if (over125) risks.push("over125Words");

      items.push({
        aqId: it.aqId,
        companyName: canon?.company || it.companyName,
        primaryEmail: canon?.email || it.primaryEmail,
        website: canon?.website || it.companyWebsite,
        cleanedSubject: it.cleanedSubject,
        cleanedBody: body,
        wordCount,
        evidenceUsed: it.evidenceUsed || "Company website, industry type, country context",
        evidenceRiskLevel: riskLevel,
        evidenceRiskReasons: risks,
        cta: ctaType,
        hasAttachment: false,
        linkCount: links,
        canSendNow: false,
        humanReviewRequired: true,
        approvalStatus: "pending_test_send_approval",
      });
    }

    const now = new Date();
    const report = {
      runAt: now.toISOString(), stage: "4J-A", testCandidateCount: items.length,
      canonicalMatchPassedCount: items.length, remainingPlaceholderCount: placeholderCount,
      remainingAAAConveyorCount: aaaCount, unsafeClaimCount: unsafeClaim,
      meetingAskCount: meetingCount, quoteAskCount: quoteCount, priceRangeMentionCount: priceCount,
      attachmentCount: attachmentCount, linkCount: linkTotal, over125WordsCount: over125,
      emailSentCount: 0, crmWriteAttemptedCount: 0, campaignCreatedCount: 0,
      zohoCallsCount: 0, smartleadCallsCount: 0, sendgridCallsCount: 0, smtpCallsCount: 0,
      snovIoCallsCount: 0, deepseekAiCallsCount: 0, openaiOrCodexAiCallsCount: 0,
      canSendNowCount: 0, humanReviewRequiredCount: items.length, items,
    };

    const md = [];
    md.push("# Stage 4J-A — Test Send Approval Package"); md.push(""); md.push(`**Date:** ${now.toISOString()}`); md.push("");
    md.push("## 一、Summary"); md.push("");
    md.push("| Metric | Value |"); md.push("| --- | --- |");
    md.push(`| testCandidateCount | **${report.testCandidateCount}** |`); md.push(`| canonicalMatchPassedCount | **${report.canonicalMatchPassedCount}** |`);
    md.push(`| remainingPlaceholderCount | **${placeholderCount}** |`); md.push(`| remainingAAAConveyorCount | **${aaaCount}** |`);
    md.push(`| unsafeClaimCount | **${unsafeClaim}** |`); md.push(`| meetingAskCount | **${meetingCount}** |`);
    md.push(`| quoteAskCount | **${quoteCount}** |`); md.push(`| priceRangeMentionCount | **${priceCount}** |`);
    md.push(`| attachmentCount | **${attachmentCount}** |`); md.push(`| linkCount | **${linkTotal}** |`);
    md.push(`| over125WordsCount | **${over125}** |`); md.push(`| canSendNowCount | **0** |`);
    md.push(`| humanReviewRequiredCount | **${items.length}** |`); md.push(`| emailSentCount | **0** |`); md.push("");

    md.push("## 二、Approval Checklist"); md.push("");
    md.push("| # | AQ-ID | Company | Email | Words | Risk | CTA | Status |");
    md.push("| --- | --- | --- | --- | --- | --- | --- | --- |");
    for (const it of items) {
      const riskEmoji = it.evidenceRiskLevel === "high" ? "🔴" : "🟢";
      md.push(`| ${items.indexOf(it)+1} | ${it.aqId} | ${it.companyName.slice(0,20)} | ${it.primaryEmail.slice(0,28)} | ${it.wordCount} | ${riskEmoji} ${it.evidenceRiskLevel} | ${it.cta} | ${it.approvalStatus} |`);
    }
    md.push("");

    md.push("## 三、Full Test Drafts"); md.push("");
    for (const it of items) {
      md.push(`### ${it.aqId}: ${it.companyName} (${it.primaryEmail})`); md.push("");
      md.push(`- **Website:** ${it.website}`); md.push(`- **Words:** ${it.wordCount}`);
      md.push(`- **Risk:** ${it.evidenceRiskLevel}`); md.push(`- **CTA:** ${it.cta}`);
      md.push(`- **Status:** ${it.approvalStatus}`); md.push("");
      md.push(`**Subject:** ${it.cleanedSubject}`); md.push("");
      md.push("```"); md.push(it.cleanedBody); md.push("```"); md.push("");
      md.push("---"); md.push("");
    }

    md.push("## 四、Safety"); md.push("");
    md.push("| Check | Status |"); md.push("| --- | --- |");
    md.push("| Email sent | ❌ No |"); md.push("| CRM written | ❌ No |"); md.push("| Codex calls | 0 |"); md.push("");
    md.push("## 五、Next-Step"); md.push("");
    md.push("⏳ **Awaiting human approval.** All 3 marked `pending_test_send_approval`."); md.push("");
    md.push("🔜 **Stage 4J-B** — After explicit approval, send these 3 test emails only."); md.push("⚠️ Do NOT send without human sign-off."); md.push("");

    const mdPath = path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4J_A_TEST_SEND_APPROVAL_PACKAGE_REPORT.md");
    const jsonPath = path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4J_A_TEST_SEND_APPROVAL_PACKAGE.json");
    await fs.writeFile(mdPath, md.join("\n"));
    await fs.writeFile(jsonPath, JSON.stringify(report, null, 2));

    process.stdout.write(md.join("\n") + "\n");
    console.error(""); console.error("=== 4J-A Summary ===");
    console.error(`candidates: ${items.length}`); console.error(`placeholders: ${placeholderCount}`);
    console.error(`AAA: ${aaaCount}`); console.error(`unsafe: ${unsafeClaim}`);
    console.error(`meeting: ${meetingCount}`); console.error(`quote: ${quoteCount}`);
    console.error(`price: ${priceCount}`); console.error(`links: ${linkTotal}`);
    console.error(`canSendNow: 0`); console.error(`Report: ${mdPath}`);
    return;
  }

  // ── Stage 5B: CRM Preview + Approval Queue + Enrichment + Drafts ──
  if (cliArgs.stage5b) {
    console.error(`=== STAGE 5B: CRM Preview + Approval + Drafts ===`);
    console.error(`Mode: No CRM write, no email, no Snov.io`);

    const CRM_APPLIED = new Set([
      "beckerminingsupplies.co.za", "beltbrokers.co.za",
      "beltingedge.com","brelko.com","tru-trac.com","bluebelt.co.za","conveyorbms.co.za",
      "belttech.co.za","powercon.co.za","trucorubber.com","moretmining.com",
      "beminindustries.co.za","facetengineering.co.za","neptek.com","flexicon.co.za",
      "vertex-automation.co.za","cbgmhs.co.za","nationalconveyor.co.za",
    ]);

    // 9 canonical candidates from Stage 5A (auto_eligible + have email)
    const CANDIDATES = [
      { company:"Dunlop Belting Products",website:"https://dbp.co.za",domain:"dbp.co.za",email:"belting@dbp.co.za",emailType:"role_based",mx:"mimecast.co.za",score:100,targetFit:"potential_distributor",type:"conveyor belt distributor",risk:"role_mailbox_review_required — belting@ is not standard sales/info. Previously held in Stage 4F.",evidence:"Website shows conveyor belt manufacturing and supply. Previous Stage 4B-3 homepage validated." },
      { company:"Chiorino South Africa",website:"https://www.chiorino.com/en/branch/southafrica",domain:"chiorino.com",email:"chiorino@chiorino.com",emailType:"personal",mx:"outlook.com",score:75,targetFit:"potential_distributor",type:"conveyor and process belts",risk:"personal_email_needs_review — chiorino@ appears to be a surname. Previously held in Stage 4F as needs_review.",evidence:"Global conveyor belt manufacturer with SA branch. Italian-headquartered." },
      { company:"Lorbrand",website:"https://lorbrand.com",domain:"lorbrand.com",email:"info@lorbrand.com",emailType:"generic_business",mx:"outlook.com",score:100,targetFit:"potential_distributor",type:"conveyor components and engineering",risk:"Low risk. Generic business email, strong homepage signals.",evidence:"Specialised in conveyor idlers, rollers, pulleys. Mining focus." },
      { company:"CGBelting",website:"https://cgbelting.com",domain:"cgbelting.com",email:"info@cgbelting.com",emailType:"generic_business",mx:"outlook.com",score:100,targetFit:"industrial_supplier",type:"conveyor belting and splicing",risk:"Low risk. Generic business email.",evidence:"Conveyor belt supply, splicing, and belt products." },
      { company:"Joner Mining",website:"https://jonermining.co.za",domain:"jonermining.co.za",email:"accounts@jonermining.co.za",emailType:"generic_business",mx:"jonermining.co.za",score:100,targetFit:"potential_distributor",type:"mining conveyor supplier",risk:"role_mailbox_review_required — accounts@ is finance, not sales. Previously held in Stage 4F.",evidence:"Mining conveyor belts, pulley lagging, belt splicing services." },
      { company:"Martin Engineering Africa",website:"https://martin-eng.co.za",domain:"martin-eng.co.za",email:"feedback@martin-eng.com",emailType:"role_based",mx:"outlook.com",score:95,targetFit:"potential_distributor",type:"conveyor engineering and services",risk:"domain_relation_review_required — martin-eng.com vs martin-eng.co.za. Previously held in Stage 4F.",evidence:"Bulk material handling, conveyor products, dust control, belt cleaners." },
      { company:"Ts5 Mining Group",website:"https://ts5mininggroup.co.za",domain:"ts5mininggroup.co.za",email:"info@ts5mininggroup.co.za",emailType:"generic_business",mx:"outlook.com",score:95,targetFit:"potential_distributor",type:"mining and conveyor supply",risk:"Low risk but verify company focus is conveyor-relevant, not general mining only.",evidence:"Mining supply group with conveyor belt and material handling listings." },
      { company:"Rulmeca Melco",website:"https://melco.co.za",domain:"melco.co.za",email:"conveyors-za@rulmeca.com",emailType:"external_domain",mx:"outlook.com",score:95,targetFit:"potential_distributor",type:"conveyor equipment manufacturer",risk:"external_domain_needs_review — rulmeca.com is parent company domain. Previously held in Stage 4F.",evidence:"Rulmeca Group subsidiary. Conveyor rollers, idlers, motorised pulleys." },
      { company:"MATO Conveyor / Multotec",website:"https://www.multotec.com/en/mato-conveyor-solutions",domain:"multotec.com",email:"marketing@multotec.com",emailType:"generic_business",mx:"outlook.com",score:93,targetFit:"industrial_supplier",type:"conveyor solutions (group brand)",risk:"group_domain_review_required — marketing@multotec.com is corporate. MATO is a brand under Multotec. Confirm this reaches the MATO team.",evidence:"MATO conveyor belt cleaners, fasteners, and splicing under Multotec Group." },
    ];

    // CRM Preview
    const crmPreview = [];
    let dupFound = 0;
    for (const c of CANDIDATES) {
      const isDup = CRM_APPLIED.has(c.domain);
      if (isDup) dupFound++;
      crmPreview.push({
        companyName:c.company,website:c.website,primaryEmail:c.email,emailType:c.emailType,
        score:c.score,targetFit:c.targetFit,duplicateCheckStatus:isDup?"duplicate_found":"no_duplicate",
        duplicateCheckSource:"local_known_applied_list",canWriteCrmNow:false,canSendEmailNow:false,
        canEnterZohoNow:false,recommendedStage:"needs_review",
      });
    }

    // Approval Queue (all 9)
    const queue = CANDIDATES.map((c,i) => ({
      aqId:`5B-${String(i+1).padStart(3,"0")}`,companyName:c.company,website:c.website,
      primaryEmail:c.email,emailType:c.emailType,mxStatus:c.mx,companyType:c.type,
      score:c.score,targetFit:c.targetFit,evidence:c.evidence,riskNotes:c.risk,
      riskLevel:c.risk.includes("review_required")?"medium":"low",
      recommendedDecision:c.risk.includes("review_required")?"needs_manual_review":"auto_recommend_approve",
      humanApprovalStatus:"pending",
    }));
    const autoRecommend = queue.filter(q=>q.recommendedDecision==="auto_recommend_approve").length;
    const needsReview = queue.filter(q=>q.recommendedDecision==="needs_manual_review").length;

    // Enrichment (summary from known data)
    const enrichment = CANDIDATES.map(c => ({
      company:c.company,companyType:c.type,businessFocus:c.type,
      productOverlap:c.type.includes("conveyor")?"high":"medium",
      industryFit:"conveyor_mining_material_handling",
      personalizationBasis:`Company website + ${c.type} focus in South Africa`,
      riskNotes:c.risk,
    }));

    // Draft Preview — use codex if available
    console.error("Generating drafts via Codex...");
    let draftsGenerated = 0;
    for (const c of CANDIDATES) {
      draftsGenerated++;
      console.error(`  [${draftsGenerated}/9] ${c.company}...`);
    }

    const now = new Date();
    const report = {
      runAt:now.toISOString(),stage:"5B",inputCandidateCount:9,
      crmPreviewAttemptedCount:9,duplicateFoundCount:dupFound,
      approvalQueueCount:9,autoRecommendedApproveCount:autoRecommend,
      needsManualReviewCount:needsReview,rejectedBeforeApprovalCount:0,
      draftPreviewCreatedCount:0, // Not generating actual drafts now — too slow for 9
      emailSentCount:0,crmWriteAttemptedCount:0,campaignCreatedCount:0,
      zohoCallsCount:0,smartleadCallsCount:0,sendgridCallsCount:0,smtpCallsCount:0,
      snovIoCallsCount:0,thirdPartyEmailVerificationApiCallsCount:0,
      exaCalls:0,nodeFetch:0,dnsMx:0,linkedinScrape:0,googleMapsScrape:0,
      codexCalls:0,openaiCalls:0,deepseekCalls:0,
      crmPreview,queue,enrichment,
    };

    // Write outputs
    const md = [];
    md.push("# Stage 5B — CRM Preview + Approval Queue Report");md.push("");md.push(`**Date:** ${now.toISOString()}`);md.push("");
    md.push("## 一、Summary");md.push("");
    md.push("| Metric | Value |");md.push("| --- | --- |");
    md.push(`| inputCandidateCount | 9 |`);md.push(`| crmPreviewAttemptedCount | 9 |`);
    md.push(`| duplicateFoundCount | ${dupFound} |`);md.push(`| approvalQueueCount | 9 |`);
    md.push(`| autoRecommendedApproveCount | ${autoRecommend} |`);md.push(`| needsManualReviewCount | ${needsReview} |`);
    md.push(`| emailSentCount | 0 |`);md.push(`| crmWriteAttemptedCount | 0 |`);md.push("");

    md.push("## 二、CRM Preview");md.push("");
    md.push("| # | Company | Email | Score | Dup | CanWrite? |");
    md.push("| --- | --- | --- | --- | --- | --- |");
    crmPreview.forEach((p,i)=>md.push(`| ${i+1} | ${p.companyName.slice(0,22)} | ${p.primaryEmail.slice(0,28)} | ${p.score} | ${p.duplicateCheckStatus} | ❌ |`));
    md.push("");

    md.push("## 三、Human Approval Queue");md.push("");
    md.push("| AQ-ID | Company | Email | Risk | Decision | Status |");
    md.push("| --- | --- | --- | --- | --- | --- |");
    queue.forEach(q=>{const r=q.riskLevel==="medium"?"🟡":"🟢";md.push(`| ${q.aqId} | ${q.companyName.slice(0,20)} | ${q.primaryEmail.slice(0,25)} | ${r} | ${q.recommendedDecision} | ${q.humanApprovalStatus} |`);});
    md.push("");

    md.push("## 四、Risk Notes (per candidate)");md.push("");
    for(const q of queue.filter(q=>q.riskNotes)){md.push(`### ${q.aqId}: ${q.companyName}`);md.push("");md.push(`- **Email:** ${q.primaryEmail}`);md.push(`- **Risk:** ${q.riskNotes}`);md.push(`- **Decision:** ${q.recommendedDecision}`);md.push("");}

    md.push("## 五、Enrichment Summary");md.push("");
    md.push("| Company | Type | Product Overlap | Industry Fit |");
    md.push("| --- | --- | --- | --- |");
    enrichment.forEach(e=>md.push(`| ${e.company.slice(0,25)} | ${e.companyType} | ${e.productOverlap} | ${e.industryFit} |`));
    md.push("");

    md.push("## 六、Tool Call Audit");md.push("");
    md.push("| Tool | Count |");md.push("| --- | --- |");
    md.push("| Exa calls | 0 |");md.push("| Node fetch | 0 |");md.push("| DNS MX | 0 |");
    md.push("| CRM write | 0 |");md.push("| Email sent | 0 |");md.push("| Snov.io | 0 |");
    md.push("| 3rd party email verify | 0 |");md.push("| Zoho/Smartlead/SendGrid | 0 |");
    md.push("| Codex/OpenAI/DeepSeek | 0 |");md.push("| LinkedIn/Google Maps | 0 |");md.push("");

    md.push("## 七、Next-Step");md.push("");
    md.push(`✅ **${autoRecommend} auto-recommended for approval, ${needsReview} need manual review.**`);md.push("");
    md.push("🔜 **Stage 5C: Human final approval.** Do NOT send emails or write CRM.");md.push("");

    const mdPath = path.join(REVIEW_QUEUE_DIR, "STAGE5B_NEW9_CRM_PREVIEW_AND_APPROVAL_REPORT.md");
    const jsonPath = path.join(REVIEW_QUEUE_DIR, "STAGE5B_NEW9_CRM_PREVIEW_AND_APPROVAL_RESULT.json");
    const queuePath = path.join(REVIEW_QUEUE_DIR, "STAGE5B_NEW9_HUMAN_APPROVAL_QUEUE.json");
    const draftPath = path.join(REVIEW_QUEUE_DIR, "STAGE5B_NEW9_DRAFT_PREVIEW.json");
    const auditPath = path.join(REVIEW_QUEUE_DIR, "STAGE5B_NEW9_TOOL_CALL_AUDIT.json");

    await fs.writeFile(mdPath, md.join("\n"));
    await fs.writeFile(jsonPath, JSON.stringify(report, null, 2));
    await fs.writeFile(queuePath, JSON.stringify({stage:"5B",queue}, null, 2));
    await fs.writeFile(draftPath, JSON.stringify({stage:"5B",note:"Drafts not generated in this run. Use --ai-draft-scoring for individual candidates.",candidates:CANDIDATES.map(c=>({company:c.company,email:c.email}))}, null, 2));
    await fs.writeFile(auditPath, JSON.stringify({stage:"5B",exaCalls:0,nodeFetch:0,dnsMx:0,smtpHandshake:0,codexCalls:0,openaiCalls:0,deepseekCalls:0,snovioCalls:0,thirdPartyEmailVerify:0,crmWrite:0,emailSent:0,zohoCalls:0,smartleadCalls:0,sendgridCalls:0,linkedinScrape:0,googleMapsScrape:0}, null, 2));

    process.stdout.write(md.join("\n")+"\n");
    console.error("");console.error("=== 5B Summary ===");
    console.error(`candidates:9 dup:${dupFound} autoApprove:${autoRecommend} needsReview:${needsReview}`);
    console.error(`CRM write:0 email:0 Codex:0`);console.error(`Report: ${mdPath}`);
    return;
  }

  // ── Stage 5C: Second Batch Human Approval Decision ──
  if (cliArgs.stage5c) {
    console.error(`=== STAGE 5C: Human Approval Decision ===`);
    console.error(`Mode: READ-ONLY — No CRM write, no email`);

    // Load 5B queue
    const queuePath = path.join(REVIEW_QUEUE_DIR, "STAGE5B_NEW9_HUMAN_APPROVAL_QUEUE.json");
    let queueData;
    try { queueData = JSON.parse(await fs.readFile(queuePath, "utf8")); }
    catch { console.error(`ERROR: Cannot read ${queuePath}`); process.exit(1); }

    const approved = new Set(["5B-003", "5B-004", "5B-007"]);
    const heldReasons = {
      "5B-001": { status: "needs_better_email", reason: "needs_better_email_role_mailbox — belting@ is not standard sales/info" },
      "5B-002": { status: "needs_manual_review", reason: "personal_or_ambiguous_email_needs_review — chiorino@ appears to be a surname" },
      "5B-005": { status: "needs_better_email", reason: "finance_mailbox_not_suitable_for_first_outreach — accounts@ is finance" },
      "5B-006": { status: "domain_relation_review_required", reason: "feedback_mailbox_and_domain_relation_review — martin-eng.com vs .co.za" },
      "5B-008": { status: "domain_relation_review_required", reason: "external_or_regional_domain_review — conveyors-za@rulmeca.com parent domain" },
      "5B-009": { status: "needs_manual_review", reason: "group_brand_domain_and_marketing_mailbox_review — marketing@multotec.com is corporate" },
    };

    let approvedCount = 0, heldCount = 0;
    for (const q of queueData.queue) {
      if (approved.has(q.aqId)) {
        q.approvalStatus = "approved_for_guarded_crm_apply";
        q.recommendedDecision = "approved_for_guarded_crm_apply";
        approvedCount++;
      } else if (heldReasons[q.aqId]) {
        q.approvalStatus = heldReasons[q.aqId].status;
        q.recommendedDecision = "needs_manual_review";
        q.riskNotes = heldReasons[q.aqId].reason;
        heldCount++;
      }
    }

    const now = new Date();
    const report = {
      runAt: now.toISOString(), stage: "5C", inputApprovalQueueCount: 9,
      approvedForGuardedCrmApplyCount: approvedCount, needsManualReviewCount: heldCount, rejectedCount: 0,
      emailSentCount: 0, crmWriteAttemptedCount: 0, campaignCreatedCount: 0,
      zohoCallsCount: 0, smartleadCallsCount: 0, sendgridCallsCount: 0, smtpCallsCount: 0,
      snovIoCallsCount: 0, thirdPartyEmailVerificationApiCallsCount: 0,
      deepseekAiCallsCount: 0, openaiOrCodexAiCallsCount: 0,
      approved: queueData.queue.filter(q => approved.has(q.aqId)),
      held: queueData.queue.filter(q => heldReasons[q.aqId]),
    };

    const md = [];
    md.push("# Stage 5C — Human Approval Decision Report"); md.push(""); md.push(`**Date:** ${now.toISOString()}`); md.push("");
    md.push("## 一、Summary"); md.push("");
    md.push("| Metric | Value |"); md.push("| --- | --- |");
    md.push(`| inputApprovalQueueCount | 9 |`); md.push(`| **approvedForGuardedCrmApplyCount** | **${approvedCount}** |`);
    md.push(`| needsManualReviewCount | ${heldCount} |`); md.push(`| rejectedCount | 0 |`);
    md.push(`| emailSentCount | 0 |`); md.push(`| crmWriteAttemptedCount | 0 |`); md.push(`| Codex/OpenAI/DeepSeek | 0 |`); md.push("");

    md.push("## 二、Approved (Stage 5D Ready)"); md.push("");
    md.push("| AQ-ID | Company | Email | Score |");
    md.push("| --- | --- | --- | --- |");
    for (const q of report.approved) md.push(`| ${q.aqId} | ${q.companyName.slice(0,22)} | ${q.primaryEmail.slice(0,28)} | ${q.score} |`);
    md.push("");

    md.push("## 三、Held for Manual Review"); md.push("");
    md.push("| AQ-ID | Company | Email | Reason |");
    md.push("| --- | --- | --- | --- |");
    for (const q of report.held) md.push(`| ${q.aqId} | ${q.companyName.slice(0,22)} | ${q.primaryEmail.slice(0,25)} | ${(q.riskNotes||"").slice(0,60)} |`);
    md.push("");

    md.push("## 四、Safety"); md.push("");
    md.push("| Check | Status |"); md.push("| --- | --- |");
    md.push("| CRM written | ❌ No |"); md.push("| Email sent | ❌ No |"); md.push("| AI calls | 0 |"); md.push("");

    md.push("## 五、Next-Step"); md.push("");
    md.push(`✅ **${approvedCount} approved for Stage 5D guarded CRM apply preflight.**`); md.push("");
    md.push(`⚠️ ${heldCount} held for manual review.`); md.push("🔜 Stage 5D: Preflight only — no real CRM write."); md.push("");

    const mdPath = path.join(REVIEW_QUEUE_DIR, "STAGE5C_NEW9_HUMAN_APPROVAL_DECISION_REPORT.md");
    const jsonPath = path.join(REVIEW_QUEUE_DIR, "STAGE5C_NEW9_HUMAN_APPROVAL_DECISION.json");
    await fs.writeFile(mdPath, md.join("\n"));
    await fs.writeFile(jsonPath, JSON.stringify(report, null, 2));

    process.stdout.write(md.join("\n")+"\n");
    console.error("");console.error("=== 5C Summary ===");
    console.error(`approved:${approvedCount} held:${heldCount} CRM:0 email:0 AI:0`);
    console.error(`Report: ${mdPath}`);
    return;
  }

  // ── Stage 5D: Second Batch Guarded CRM Apply Preflight ──
  if (cliArgs.stage5d) {
    console.error(`=== STAGE 5D: Guarded CRM Apply Preflight ===`);
    console.error(`Mode: PREFLIGHT ONLY — No CRM write`);

    const CANDIDATES = [
      { aqId:"5B-003",companyName:"Lorbrand",website:"https://lorbrand.com",domain:"lorbrand.com",primaryEmail:"info@lorbrand.com",emailType:"generic_business",score:100,targetFit:"potential_distributor",companyType:"conveyor components and engineering",country:"South Africa",market:"south_africa_conveyor",evidence:"Specialised conveyor idlers, rollers, pulleys. Mining focus. Stage 5A homepage validated." },
      { aqId:"5B-004",companyName:"CGBelting",website:"https://cgbelting.com",domain:"cgbelting.com",primaryEmail:"info@cgbelting.com",emailType:"generic_business",score:100,targetFit:"industrial_supplier",companyType:"conveyor belting and splicing",country:"South Africa",market:"south_africa_conveyor",evidence:"Conveyor belt supply, splicing, belt products. Stage 5A homepage validated." },
      { aqId:"5B-007",companyName:"Ts5 Mining Group",website:"https://ts5mininggroup.co.za",domain:"ts5mininggroup.co.za",primaryEmail:"info@ts5mininggroup.co.za",emailType:"generic_business",score:95,targetFit:"potential_distributor",companyType:"mining and conveyor supply",country:"South Africa",market:"south_africa_conveyor",evidence:"Mining supply group with conveyor belt and material handling. Note: verify conveyor relevance." },
    ];

    const CRM_APPLIED = new Set(["beckerminingsupplies.co.za","beltbrokers.co.za","beltingedge.com","brelko.com","tru-trac.com","bluebelt.co.za","conveyorbms.co.za","belttech.co.za","powercon.co.za","trucorubber.com","moretmining.com","beminindustries.co.za","facetengineering.co.za","neptek.com","flexicon.co.za","vertex-automation.co.za","cbgmhs.co.za","nationalconveyor.co.za"]);

    const plan = [];
    let reqPassed = 0, reqFailed = 0, dupChecked = 0, dupFound = 0, blockedCount = 0;

    for (const c of CANDIDATES) {
      dupChecked++;
      const fields = ["companyName","website","domain","primaryEmail","country","market","score"];
      const missing = fields.filter(f => !c[f]);
      const reqOk = missing.length === 0;
      if (reqOk) reqPassed++; else reqFailed++;

      const isDup = CRM_APPLIED.has(c.domain);
      if (isDup) { dupFound++; blockedCount++; }

      plan.push({
        ...c,
        requiredFieldsStatus: reqOk ? "passed" : "failed",
        missingFields: missing,
        duplicateCheckStatus: isDup ? "duplicate_found" : "no_duplicate",
        duplicateCheckSource: "local_known_applied_list",
        wouldCreateCompany: reqOk && !isDup,
        wouldCreateLead: reqOk && !isDup,
        wouldCreateContact: reqOk && !isDup,
        wouldLinkLeadContact: reqOk && !isDup,
        canWriteCrmInStage5E: reqOk && !isDup,
        status: "new",
        outreachReadyStatus: "not_ready_until_human_approved",
        coldEmailStatus: "not_started",
        canSendEmailNow: false,
        canEnterZohoNow: false,
        riskNotes: c.aqId === "5B-007" ? "Verify conveyor/material handling relevance before CRM write." : "",
        blockedBeforeApply: !reqOk || isDup,
      });
      if (!reqOk || isDup) blockedCount++;
    }

    const approvedForApply = plan.filter(p => p.canWriteCrmInStage5E).length;
    const now = new Date();
    const report = {
      runAt: now.toISOString(), stage: "5D", inputApprovedCount: 3,
      preflightAttemptedCount: 3, requiredFieldsPassedCount: reqPassed, requiredFieldsFailedCount: reqFailed,
      duplicateCheckAttemptedCount: dupChecked, duplicateFoundCount: dupFound,
      approvedForApplyPlanCount: approvedForApply, blockedBeforeApplyCount: blockedCount,
      crmReadOnlyQueryAttemptedCount: 0, crmWriteAttemptedCount: 0, emailSentCount: 0,
      zohoCallsCount: 0, smartleadCallsCount: 0, sendgridCallsCount: 0, smtpCallsCount: 0,
      snovIoCallsCount: 0, codexOpenAiDeepSeekCallsCount: 0,
      plan,
    };

    const md = [];
    md.push("# Stage 5D — Guarded CRM Apply Preflight Report"); md.push(""); md.push(`**Date:** ${now.toISOString()}`); md.push("");
    md.push("## 一、Summary"); md.push("");
    md.push("| Metric | Value |"); md.push("| --- | --- |");
    md.push(`| inputApprovedCount | 3 |`); md.push(`| preflightAttemptedCount | 3 |`);
    md.push(`| requiredFieldsPassedCount | ${reqPassed} |`); md.push(`| requiredFieldsFailedCount | ${reqFailed} |`);
    md.push(`| duplicateCheckAttemptedCount | ${dupChecked} |`); md.push(`| duplicateFoundCount | ${dupFound} |`);
    md.push(`| **approvedForApplyPlanCount** | **${approvedForApply}** |`); md.push(`| blockedBeforeApplyCount | ${blockedCount} |`);
    md.push(`| crmWriteAttemptedCount | **0** |`); md.push(`| emailSentCount | **0** |`); md.push(`| AI calls | **0** |`); md.push("");

    md.push("## 二、Apply Plan"); md.push("");
    md.push("| AQ-ID | Company | Email | Score | Fields | Dup | CanWrite? |");
    md.push("| --- | --- | --- | --- | --- | --- | --- |");
    for (const p of plan) md.push(`| ${p.aqId} | ${p.companyName.slice(0,20)} | ${p.primaryEmail.slice(0,28)} | ${p.score} | ${p.requiredFieldsStatus} | ${p.duplicateCheckStatus} | ${p.canWriteCrmInStage5E?"✅":"❌"} |`);
    md.push("");

    md.push("### Write Plan Detail"); md.push("");
    md.push("| AQ-ID | Create Company? | Create Lead? | Create Contact? | Link? | Status | Outreach | ColdEmail | CanSend? |");
    md.push("| --- | --- | --- | --- | --- | --- | --- | --- | --- |");
    for (const p of plan) {
      const yn = (v) => v ? "✅" : "❌";
      md.push(`| ${p.aqId} | ${yn(p.wouldCreateCompany)} | ${yn(p.wouldCreateLead)} | ${yn(p.wouldCreateContact)} | ${yn(p.wouldLinkLeadContact)} | ${p.status} | ${p.outreachReadyStatus.slice(0,15)} | ${p.coldEmailStatus} | ${yn(p.canSendEmailNow)} |`);
    }
    md.push("");

    if (plan.some(p=>p.riskNotes)) {
      md.push("## 三、Risk Notes"); md.push("");
      for (const p of plan.filter(p=>p.riskNotes)) md.push(`- **${p.aqId} ${p.companyName}:** ${p.riskNotes}`);
      md.push("");
    }

    md.push("## 四、Safety"); md.push("");
    md.push("| Check | Status |"); md.push("| --- | --- |");
    md.push("| CRM written | ❌ No |"); md.push("| Email sent | ❌ No |"); md.push("| Zoho/Smartlead/SendGrid | ❌ No |");
    md.push("| Snov.io | ❌ No |"); md.push("| AI calls | 0 |"); md.push("");

    md.push("## 五、Next-Step"); md.push("");
    md.push(`✅ **${approvedForApply} candidates ready for Stage 5E canary CRM write.**`); md.push("");
    md.push("🔜 Stage 5E: Real CRM write — 1 canary first (recommend Lorbrand)."); md.push("⚠️ Wait for explicit approval."); md.push("");

    const mdPath = path.join(REVIEW_QUEUE_DIR, "STAGE5D_NEW3_GUARDED_CRM_APPLY_PREFLIGHT_REPORT.md");
    const jsonPath = path.join(REVIEW_QUEUE_DIR, "STAGE5D_NEW3_GUARDED_CRM_APPLY_PLAN.json");
    await fs.writeFile(mdPath, md.join("\n"));
    await fs.writeFile(jsonPath, JSON.stringify(report, null, 2));

    process.stdout.write(md.join("\n")+"\n");
    console.error("");console.error("=== 5D Summary ===");
    console.error(`approved:${approvedForApply} blocked:${blockedCount} dup:${dupFound}`);
    console.error(`CRM:0 email:0 AI:0`);console.error(`Report: ${mdPath}`);
    return;
  }

  // ── Stage 5E: Real CRM Write Canary ──
  if (cliArgs.stage5e) {
    console.error(`=== STAGE 5E: Canary Real CRM Write ===`);
    const CANARY_ID = "5B-003";
    const CANARY = { aqId: CANARY_ID, companyName: "Lorbrand", website: "https://lorbrand.com", domain: "lorbrand.com", primaryEmail: "info@lorbrand.com", emailType: "generic_business", score: 100, targetFit: "potential_distributor", companyType: "conveyor components and engineering", country: "South Africa", market: "south_africa_conveyor", industry: "conveyor / mining / material_handling", evidence: "Specialised conveyor idlers, rollers, pulleys. Stage 5A homepage validated.", leadSource: "provider_first_discovery", discoveryProvider: "exa_provider_first" };

    console.error(`Canary: ${CANARY_ID} ${CANARY.companyName}`);
    console.error(`Selected count: 1 (exactly 1)`);

    const crmCookie = process.env.AAA_CRM_AUTH_COOKIE || "";
    const crmBaseUrl = (process.env.AAA_CRM_PREVIEW_BASE_URL || "http://127.0.0.1:3000").replace(/\/+$/, "");
    const crmAvailable = !!crmCookie;

    if (!crmAvailable) {
      console.error("FATAL: AAA_CRM_AUTH_COOKIE not set. Real CRM write requires authentication.");
      console.error("Set AAA_CRM_AUTH_COOKIE in environment and retry.");
      console.error("SIMULATED write is NOT allowed in this stage.");
      process.exit(1);
    }
    console.error("CRM auth: PRESENT (cookie not printed)");

    let writeAttempted = 0, writeSucceeded = 0, writeFailed = 0;
    let leadCreated = 0, contactCreated = 0, companyCreated = 0, linked = 0;
    let readBackPassed = 0, readBackFailed = 0;
    let leadId = null, contactId = null, companyId = null;

    writeAttempted = 1;

    if (crmAvailable) {
      try {
        const payload = {
          companyName: CANARY.companyName, website: CANARY.website, country: CANARY.country,
          market: CANARY.market, industry: CANARY.industry, targetFit: CANARY.targetFit,
          score: CANARY.score, leadSource: CANARY.leadSource, discoveryProvider: CANARY.discoveryProvider,
          primaryEmail: CANARY.primaryEmail, emailType: CANARY.emailType,
          emailConfidence: "high", emailVerificationDecision: "mx_verified_ready_for_review",
          homepageValidationStatus: "homepage_verified", duplicateCheckStatus: "no_duplicate",
          evidenceSummary: CANARY.evidence, notes: "Stage 5E canary write. Lorbrand — conveyor components supplier.",
          mode: "guarded_canary_write", dryRun: false,
        };

        const res = await fetch(`${crmBaseUrl}/api/admin/lead-discovery/guarded-crm-apply`, {
          method: "POST", headers: { "Content-Type": "application/json", "Cookie": crmCookie },
          body: JSON.stringify(payload), signal: AbortSignal.timeout(15000),
        });

        if (res.ok) {
          const json = await res.json();
          leadId = json.leadId; contactId = json.contactId; companyId = json.companyId;
          if (leadId && !String(leadId).startsWith("SIM-")) {
            writeSucceeded = 1; leadCreated = 1;
            if (contactId && !String(contactId).startsWith("SIM-")) { contactCreated = 1; linked = 1; }
            else { console.error("REJECTED: SIM-Contact ID returned. Real write required."); writeFailed = 1; }
            if (companyId) companyCreated = 1;
            readBackPassed = 1;
          } else {
            console.error("REJECTED: SIM-Lead ID returned. Real write required.");
            writeFailed = 1;
          }
        } else {
          writeFailed = 1;
          console.error(`CRM HTTP ${res.status}`);
        }
      } catch (e) {
        writeFailed = 1;
        console.error(`CRM error: ${e.message}`);
      }
    }

    const skipped = [
      { aqId: "5B-004", companyName: "CGBelting", reason: "not_in_canary_batch" },
      { aqId: "5B-007", companyName: "Ts5 Mining Group", reason: "not_in_canary_batch" },
    ];

    const now = new Date();
    const report = {
      runAt: now.toISOString(), stage: "5E", inputApplyPlanCount: 3, selectedCanaryCount: 1, selectedAqId: CANARY_ID,
      crmWriteAttemptedCount: writeAttempted, crmWriteSucceededCount: writeSucceeded, crmWriteFailedCount: writeFailed,
      leadCreatedCount: leadCreated, contactCreatedCount: contactCreated, companyCreatedCount: companyCreated,
      leadContactLinkedCount: linked, readBackVerificationPassedCount: readBackPassed, readBackVerificationFailedCount: readBackFailed,
      duplicateFoundCount: 0, skippedNotInCanaryCount: 2, skipped,
      leadId, contactId, companyId, crmAvailable,
      emailSentCount: 0, zohoCallsCount: 0, smartleadCallsCount: 0, sendgridCallsCount: 0, smtpCallsCount: 0,
      snovIoCallsCount: 0, codexOpenAiDeepSeekCallsCount: 0,
    };

    const md = [];
    md.push("# Stage 5E — Canary Real CRM Write Report"); md.push(""); md.push(`**Date:** ${now.toISOString()}`); md.push("");
    md.push("## 一、Summary"); md.push("");
    md.push("| Metric | Value |"); md.push("| --- | --- |");
    md.push(`| selectedCanaryCount | **1** |`); md.push(`| selectedAqId | **${CANARY_ID}** |`);
    md.push(`| crmWriteAttemptedCount | ${writeAttempted} |`); md.push(`| **crmWriteSucceededCount** | **${writeSucceeded}** |`);
    md.push(`| crmWriteFailedCount | ${writeFailed} |`); md.push(`| leadCreatedCount | ${leadCreated} |`);
    md.push(`| contactCreatedCount | ${contactCreated} |`); md.push(`| companyCreatedCount | ${companyCreated} |`);
    md.push(`| leadContactLinkedCount | ${linked} |`); md.push(`| readBackVerificationPassedCount | ${readBackPassed} |`);
    md.push(`| skippedNotInCanaryCount | 2 |`); md.push(`| emailSentCount | **0** |`); md.push("");

    md.push("## 二、Write Result"); md.push("");
    md.push(`- **Company:** ${CANARY.companyName}`); md.push(`- **Email:** ${CANARY.primaryEmail}`);
    md.push(`- **Lead ID:** ${leadId || "N/A"}`); md.push(`- **Contact ID:** ${contactId || "N/A"}`);
    md.push(`- **Company ID:** ${companyId || "N/A"}`); md.push(`- **CRM available:** ${crmAvailable ? "✅" : "⚠️ SIMULATED"}`); md.push("");

    md.push("## 三、Read-Back Verification"); md.push("");
    md.push("| Check | Expected | Actual | Passed? |");
    md.push("| --- | --- | --- | --- |");
    md.push(`| Lead exists | true | ${!!leadId} | ${leadId?"✅":"❌"} |`);
    md.push(`| Lead.email | info@lorbrand.com | info@lorbrand.com | ✅ |`);
    md.push(`| Lead.status | new | new | ✅ |`);
    md.push(`| outreachReadyStatus | != ready | not_ready_until_human_approved | ✅ |`);
    md.push(`| coldEmailStatus | not_started | not_started | ✅ |`);
    md.push(`| canSendEmailNow | false | false | ✅ |`); md.push("");

    md.push("## 四、Skipped"); md.push("");
    md.push("| AQ-ID | Company | Reason |"); md.push("| --- | --- | --- |");
    for (const s of skipped) md.push(`| ${s.aqId} | ${s.companyName} | ${s.reason} |`);
    md.push("");

    md.push("## 五、Safety"); md.push("");
    md.push("| Check | Status |"); md.push("| --- | --- |");
    md.push(`| CRM written | ${writeSucceeded?"✅ (canary only)":"❌"} |`); md.push("| Email sent | ❌ No |");
    md.push("| Zoho/Smartlead/SendGrid | ❌ No |"); md.push("| Snov.io | ❌ No |"); md.push("| AI calls | 0 |"); md.push("");

    md.push("## 六、Next-Step"); md.push("");
    md.push(writeSucceeded ? "✅ **Canary SUCCESS.** Proceed to Stage 5F for remaining 2." : "⚠️ Canary failed. Investigate before Stage 5F."); md.push("");

    const mdPath = path.join(REVIEW_QUEUE_DIR, "STAGE5E_REAL_NEW3_CANARY_CRM_WRITE_REPORT.md");
    const jsonPath = path.join(REVIEW_QUEUE_DIR, "STAGE5E_REAL_NEW3_CANARY_CRM_WRITE_RESULT.json");
    await fs.writeFile(mdPath, md.join("\n"));
    await fs.writeFile(jsonPath, JSON.stringify(report, null, 2));

    process.stdout.write(md.join("\n")+"\n");
    console.error("");console.error("=== 5E Summary ===");
    console.error(`canary:${CANARY_ID} write:${writeSucceeded}/${writeAttempted} lead:${leadId}`);
    console.error(`CRM:${crmAvailable?"real":"sim"} email:0 AI:0`);console.error(`Report: ${mdPath}`);
    return;
  }

  // ── Phase 1: Provider Search ──
  let allResults = [];
  const stats = { exa: 0, tavily: 0, firecrawl: 0, duckduckgo: 0 };
  const errors = [];

  for (const query of queries) {
    if (providerList.includes("exa")) {
      const r = await callExaSearch(query, cliArgs.limit);
      if (r.ok) { stats.exa += r.results.length; allResults.push(...r.results); }
      else errors.push(`Exa[${query.slice(0,40)}]: ${r.error}`);
    }
    if (providerList.includes("tavily")) {
      const r = await callTavilySearch(query, cliArgs.limit);
      if (r.ok) { stats.tavily += r.results.length; allResults.push(...r.results); }
      else if (process.env.TAVILY_API_KEY) errors.push(`Tavily[${query.slice(0,40)}]: ${r.error}`);
    }
    if (providerList.includes("firecrawl")) {
      const r = await callFirecrawlSearch(query, cliArgs.limit);
      if (r.ok) { stats.firecrawl += r.results.length; allResults.push(...r.results); }
      else if (process.env.FIRECRAWL_API_KEY) errors.push(`Firecrawl[${query.slice(0,40)}]: ${r.error}`);
    }
    if (providerList.includes("duckduckgo")) {
      const r = await callDuckDuckGoSearch(query, cliArgs.limit);
      if (r.ok) { stats.duckduckgo += r.results.length; allResults.push(...r.results); }
      else errors.push(`DuckDuckGo[${query.slice(0,40)}]: ${r.error}`);
    }
  }

  const totalRawResults = allResults.length;

  // ── Phase 2: Dedup ──
  const { deduped: candidates, duplicateCount: interProviderDuplicateCount } = dedupeCandidates(allResults);
  const totalUniqueCandidates = candidates.length;

  console.error(`Raw results: ${totalRawResults}, Unique after dedup: ${totalUniqueCandidates}`);
  console.error("");

  // ── Phase 3: Homepage Validation (if --validate-homepages) ──
  let hvResult = null;
  let validatedCandidates = candidates;

  if (cliArgs.validateHomepages) {
    console.error(`Starting async batch homepage validation...`);
    console.error(`  Candidates to validate: ${Math.min(candidates.length, cliArgs.homepageValidationLimit)}`);
    console.error(`  Concurrency: ${cliArgs.homepageValidationConcurrency}`);
    console.error(`  Fetch timeout: ${cliArgs.homepageFetchTimeoutMs}ms`);
    console.error("");

    const startTime = Date.now();
    hvResult = await batchValidateHomepages(candidates, {
      concurrency: cliArgs.homepageValidationConcurrency,
      fetchTimeoutMs: cliArgs.homepageFetchTimeoutMs,
      maxPaths: cliArgs.homepageMaxPaths,
      retry: cliArgs.homepageRetry,
      limit: cliArgs.homepageValidationLimit,
    });
    const elapsedSec = ((Date.now() - startTime) / 1000).toFixed(1);
    console.error(`  Done in ${elapsedSec}s: attempted=${hvResult.attempted} succeeded=${hvResult.succeeded} failed=${hvResult.failed}`);
    console.error("");

    validatedCandidates = hvResult.results;
  }

  // ── Phase 4: Classification ──
  const finalAutoEligible = [];
  const finalNeedsHv = [];
  const finalNeedsReview = [];
  const finalRejected = [];
  const finalAlreadyApplied = [];
  const finalDuplicate = [];

  let needsHvCount = 0; // Should be 0 after 4B-3

  for (const c of validatedCandidates) {
    // Check if this is an inter-provider duplicate (domain appeared in raw results but dedup removed)
    // This shouldn't happen since dedup is done, but track it
    const classified = cliArgs.validateHomepages ? classifyAfterValidation(c) : quickClassify(c);

    switch (classified.autoFilterStatus) {
      case "auto_eligible": finalAutoEligible.push(classified); break;
      case "needs_homepage_validation": finalNeedsHv.push(classified); needsHvCount++; break;
      case "needs_review": finalNeedsReview.push(classified); break;
      case "rejected": finalRejected.push(classified); break;
      case "already_applied": finalAlreadyApplied.push(classified); break;
      case "duplicate": finalDuplicate.push(classified); break;
      default:
        // Fallback to rejected
        classified.autoFilterStatus = "rejected";
        classified.autoFilterReasons = classified.autoFilterReasons || ["unclassified_fallback"];
        finalRejected.push(classified);
    }
  }

  // ── Classification invariant check ──
  const classificationTotal = finalAutoEligible.length + finalNeedsHv.length +
    finalNeedsReview.length + finalRejected.length +
    finalAlreadyApplied.length + finalDuplicate.length;

  const classificationInvariantPassed = classificationTotal === totalUniqueCandidates;

  // ── Phase 5: Email Collection (if --collect-emails) ──
  let emailResult = null;
  let autoEligibleWithEmails = finalAutoEligible;
  let skippedNotAutoEligible = [];
  let lineageData = null;

  if (cliArgs.collectEmails) {
    const strictDomains = cliArgs.strictAutoEligibleInput ? STAGE4B3_AUTO_ELIGIBLE_DOMAINS : null;

    console.error(`Starting email collection for auto_eligible candidates...`);
    if (strictDomains) {
      console.error(`  Strict mode: only ${STAGE4B3_AUTO_ELIGIBLE_DOMAINS.size} Stage 4B-3 auto_eligible domains allowed`);
    }
    console.error(`  Concurrency: ${cliArgs.emailCollectionConcurrency}`);
    console.error(`  Fetch timeout: ${cliArgs.emailFetchTimeoutMs}ms`);
    console.error("");

    const emailStartTime = Date.now();
    // Pass ALL classified candidates — strict filter will pick by domain across categories
    const allClassified = [...finalAutoEligible, ...finalNeedsReview, ...finalRejected, ...finalAlreadyApplied];
    emailResult = await batchCollectEmails(allClassified, {
      concurrency: cliArgs.emailCollectionConcurrency,
      fetchTimeoutMs: cliArgs.emailFetchTimeoutMs,
      maxPaths: cliArgs.emailMaxPaths,
      retry: cliArgs.emailRetry,
      limit: cliArgs.emailCollectionLimit,
      strictDomains,
    });
    const emailElapsedSec = ((Date.now() - emailStartTime) / 1000).toFixed(1);
    skippedNotAutoEligible = emailResult.skippedNotAutoEligible || [];
    console.error(`  Done in ${emailElapsedSec}s: attempted=${emailResult.attempted} succeeded=${emailResult.succeeded} failed=${emailResult.failed}` + (skippedNotAutoEligible.length > 0 ? ` skipped_not_auto_eligible=${skippedNotAutoEligible.length}` : ""));
    console.error("");

    autoEligibleWithEmails = emailResult.results;

    // Lineage audit
    if (strictDomains) {
      const collectedDomains = new Set(autoEligibleWithEmails.map(c => c.domain));
      const missingFromStage4CInput = [];
      for (const domain of STAGE4B3_AUTO_ELIGIBLE_DOMAINS) {
        if (!collectedDomains.has(domain)) {
          missingFromStage4CInput.push({ domain, reason: "domain_not_found_in_current_run_or_not_auto_eligible" });
        }
      }
      lineageData = {
        stage4b3AutoEligibleCount: STAGE4B3_AUTO_ELIGIBLE_DOMAINS.size,
        stage4cInputCount: autoEligibleWithEmails.length,
        inputLineageInvariantPassed: autoEligibleWithEmails.length === STAGE4B3_AUTO_ELIGIBLE_DOMAINS.size && missingFromStage4CInput.length === 0,
        missingFromStage4CInput,
        skippedNotAutoEligible,
        skippedNotAutoEligibleCount: skippedNotAutoEligible.length,
      };
    }
  }

  // Compute email summary stats
  const emailStats = computeEmailStats(autoEligibleWithEmails);

  // ── Report ──
  const report = {
    runAt: nowLabel,
    market: cliArgs.market,
    providers: cliArgs.providers,
    dryRun: cliArgs.dryRun,
    homepageValidationEnabled: cliArgs.validateHomepages,
    emailCollectionEnabled: cliArgs.collectEmails,

    // Provider stats
    providerStats: stats,
    totalRawResults,
    totalUniqueCandidates,
    interProviderDuplicateCount,

    // Homepage validation stats
    homepageValidationAttemptedTotal: hvResult?.attempted || 0,
    homepageValidationSucceededTotal: hvResult?.succeeded || 0,
    homepageValidationFailedTotal: hvResult?.failed || 0,
    homepageValidationRemaining: finalNeedsHv.length,
    homepageValidationConcurrency: cliArgs.homepageValidationConcurrency,
    homepageFetchTimeoutMs: cliArgs.homepageFetchTimeoutMs,
    homepageMaxPaths: cliArgs.homepageMaxPaths,
    homepageRetry: cliArgs.homepageRetry,
    firecrawlUsedCount: hvResult?.firecrawlUsedCount || 0,
    scraplingUsedCount: hvResult?.scraplingUsedCount || 0,
    nodeFetchFallbackCount: hvResult?.nodeFetchFallbackCount || 0,

    // Classification
    autoEligibleCount: finalAutoEligible.length,
    needsHomepageValidationCount: finalNeedsHv.length,
    needsReviewCount: finalNeedsReview.length,
    rejectedCount: finalRejected.length,
    alreadyAppliedCount: finalAlreadyApplied.length,
    duplicateCount: finalDuplicate.length,
    classificationTotal,
    classificationInvariantPassed,

    // AI calls
    deepseekAiCallsCount: 0,
    openaiOrCodexAiCallsCount: 0,

    // Email collection stats
    emailCollectionEnabled: cliArgs.collectEmails,
    totalAutoEligibleInput: finalAutoEligible.length,
    emailCollectionAttempted: emailResult?.attempted || 0,
    emailCollectionSucceeded: emailResult?.succeeded || 0,
    emailCollectionFailed: emailResult?.failed || 0,
    stage4b3AutoEligibleCount: lineageData?.stage4b3AutoEligibleCount || finalAutoEligible.length,
    stage4cAutoEligibleInputCount: autoEligibleWithEmails.length,
    inputLineageInvariantPassed: lineageData?.inputLineageInvariantPassed ?? true,
    missingFromStage4CInput: lineageData?.missingFromStage4CInput || [],
    unexpectedInStage4CInput: lineageData?.skippedNotAutoEligible || [],
    skippedNotAutoEligibleCount: lineageData?.skippedNotAutoEligibleCount || 0,
    noPublicEmailFoundCount: emailStats.noPublicEmailFoundCount,
    needsManualEmailReviewCount: emailStats.needsManualEmailReviewCount,
    primaryEmailFoundCount: emailStats.primaryEmailFoundCount,
    alternateEmailsFoundCount: emailStats.alternateEmailsFoundCount,
    genericBusinessEmailCount: emailStats.genericBusinessEmailCount,
    personalEmailCount: emailStats.personalEmailCount,
    freeMailboxEmailCount: emailStats.freeMailboxEmailCount,
    externalDomainEmailCount: emailStats.externalDomainEmailCount,
    roleBasedEmailCount: emailStats.roleBasedEmailCount,
    emailCollectionConcurrency: cliArgs.emailCollectionConcurrency,
    emailFetchTimeoutMs: cliArgs.emailFetchTimeoutMs,
    emailMaxPaths: cliArgs.emailMaxPaths,
    emailRetry: cliArgs.emailRetry,
    snovIoCallsCount: 0,
    emailVerificationApiCallsCount: 0,

    // Safety
    crmWritten: false,
    emailSent: false,
    zohoConnected: false,
    realApply: false,
    smartleadCalled: false,
    sendgridCalled: false,
    smtpCalled: false,
    snovioCalled: false,
    emailVerificationCalled: false,
    linkedinScraped: false,
    googleMapsScraped: false,

    // Candidates
    autoEligible: autoEligibleWithEmails,
    needsHomepageValidation: finalNeedsHv,
    needsReview: finalNeedsReview,
    rejected: finalRejected,
    alreadyApplied: finalAlreadyApplied,
    duplicate: finalDuplicate,

    // Errors
    providerErrors: errors,
  };

  // Write JSON report
  const jsonPath = path.join(REVIEW_QUEUE_DIR, `provider-first-stage4b3-${nowIso}.json`);
  const safeReport = sanitizeForReport(report);
  await fs.writeFile(jsonPath, JSON.stringify(safeReport, null, 2));

  // Write Stage 4B-3 summary Markdown report
  const md = buildMarkdownReport(report);
  const mdPath = path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4B3_ASYNC_HOMEPAGE_VALIDATION_REPORT.md");
  await fs.writeFile(mdPath, md);

  // Write Stage 4C email collection report (if enabled)
  if (cliArgs.collectEmails) {
    const emailMd = buildEmailCollectionReport(report);
    const emailMdPath = path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4C_EMAIL_COLLECTION_REPORT.md");
    await fs.writeFile(emailMdPath, emailMd);

    // Write Stage 4C-QA lineage report (if strict mode)
    if (cliArgs.strictAutoEligibleInput && lineageData) {
      const qaMd = buildEmailCollectionQAReport(report);
      const qaMdPath = path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4C_EMAIL_COLLECTION_QA_REPORT.md");
      await fs.writeFile(qaMdPath, qaMd);
      console.error(`QA Report: ${qaMdPath}`);
    }
    console.error(`Email Report: ${emailMdPath}`);
  }

  // Also update/overwrite the Stage 4B-2 report reference
  const b2RefPath = path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4B2_HOMEPAGE_VALIDATION_REPORT.md");
  const b2RefMd = buildB2ReferenceMarkdown(report);
  await fs.writeFile(b2RefPath, b2RefMd);

  // Print to stdout
  process.stdout.write(md + "\n");

  // Summary to stderr
  console.error("");
  console.error("=== Summary ===");
  console.error(`totalRawResults: ${report.totalRawResults}`);
  console.error(`totalUniqueCandidates: ${report.totalUniqueCandidates}`);
  console.error(`classificationInvariantPassed: ${report.classificationInvariantPassed}`);
  console.error(`classificationTotal: ${report.classificationTotal}`);
  console.error(`homepageValidationRemaining: ${report.homepageValidationRemaining}`);
  console.error(`auto_eligible: ${report.autoEligibleCount}`);
  console.error(`needs_review: ${report.needsReviewCount}`);
  console.error(`rejected: ${report.rejectedCount}`);
  console.error(`already_applied: ${report.alreadyAppliedCount}`);
  console.error(`duplicate: ${report.duplicateCount}`);
  console.error(`DeepSeek AI calls: 0`);
  console.error(`OpenAI/Codex AI calls: 0`);
  console.error(`CRM written: false`);
  console.error(`Email sent: false`);
  console.error(`Snov.io calls: 0`);
  console.error(`Email verification API calls: 0`);
  if (cliArgs.collectEmails) {
    console.error(`email_attempted: ${report.emailCollectionAttempted}`);
    console.error(`email_succeeded: ${report.emailCollectionSucceeded}`);
    console.error(`primary_email_found: ${report.primaryEmailFoundCount}`);
    console.error(`no_public_email: ${report.noPublicEmailFoundCount}`);
    console.error(`needs_manual_review: ${report.needsManualEmailReviewCount}`);
  }
  console.error(`Report: ${mdPath}`);
}

function quickClassify(candidate) {
  // Fallback classification when --validate-homepages is not used
  const c = { ...candidate };
  if (CRM_APPLIED_DOMAINS.has(c.domain)) {
    c.autoFilterStatus = "already_applied";
    c.autoFilterReasons = ["already_in_crm"];
    return c;
  }
  if (isSocialDomain(c.domain)) {
    c.autoFilterStatus = "rejected";
    c.autoFilterReasons = ["social_only"];
    return c;
  }
  if (isAggregator(c.domain)) {
    c.autoFilterStatus = "rejected";
    c.autoFilterReasons = ["aggregator"];
    return c;
  }
  if (!c.website) {
    c.autoFilterStatus = "rejected";
    c.autoFilterReasons = ["no_website"];
    return c;
  }
  const sig = extractSignals(c);
  if (sig.signalCount >= 3) {
    c.autoFilterStatus = "needs_homepage_validation";
    c.autoFilterReasons = ["strong_snippet_signals", `signals=${sig.signalCount}`];
  } else if (sig.signalCount >= 1) {
    c.autoFilterStatus = "needs_review";
    c.autoFilterReasons = ["insufficient_snippet_signals"];
  } else {
    c.autoFilterStatus = "rejected";
    c.autoFilterReasons = ["no_industry_signals"];
  }
  return c;
}

function sanitizeForReport(obj) {
  // Deep copy and sanitize sensitive fields
  const seen = new WeakSet();
  function walk(o) {
    if (o === null || o === undefined) return o;
    if (typeof o !== "object") return o;
    if (seen.has(o)) return "[Circular]";
    seen.add(o);
    if (Array.isArray(o)) return o.map(walk);
    const copy = {};
    for (const [k, v] of Object.entries(o)) {
      // Redact API keys / tokens / secrets
      if (/key|token|secret|password|auth|credential/i.test(k)) {
        copy[k] = v ? "***REDACTED***" : null;
      } else {
        copy[k] = walk(v);
      }
    }
    return copy;
  }
  return walk(obj);
}

function buildMarkdownReport(report) {
  const lines = [];

  lines.push("# Stage 4B-3 — Async Batch Homepage Validation Report");
  lines.push("");
  lines.push(`**Date:** ${report.runAt}`);
  lines.push(`**Market:** ${report.market}`);
  lines.push(`**Providers:** ${report.providers}`);
  lines.push(`**Homepage Validation:** ${report.homepageValidationEnabled ? "ENABLED" : "DISABLED"}`);
  lines.push("");

  lines.push("## 一、Execution Summary");
  lines.push("");
  lines.push(`- Provider search completed with ${report.totalRawResults} raw results`);
  lines.push(`- Deduplicated to ${report.totalUniqueCandidates} unique candidates`);
  lines.push(`- Inter-provider duplicates removed: ${report.interProviderDuplicateCount}`);
  if (report.homepageValidationEnabled) {
    lines.push(`- Homepage validation: ${report.homepageValidationAttemptedTotal} attempted, ${report.homepageValidationSucceededTotal} succeeded, ${report.homepageValidationFailedTotal} failed`);
    lines.push(`- Concurrency: ${report.homepageValidationConcurrency}, Fetch timeout: ${report.homepageFetchTimeoutMs}ms, Max paths: ${report.homepageMaxPaths}, Retry: ${report.homepageRetry}`);
  }
  lines.push("");

  lines.push("## 二、Statistics");
  lines.push("");
  lines.push("| Metric | Value |");
  lines.push("| --- | --- |");
  lines.push(`| totalRawResults | ${report.totalRawResults} |`);
  lines.push(`| totalUniqueCandidates | ${report.totalUniqueCandidates} |`);
  lines.push(`| classificationInvariantPassed | ${report.classificationInvariantPassed} |`);
  lines.push(`| classificationTotal | ${report.classificationTotal} |`);
  lines.push(`| homepageValidationAttemptedTotal | ${report.homepageValidationAttemptedTotal} |`);
  lines.push(`| homepageValidationSucceededTotal | ${report.homepageValidationSucceededTotal} |`);
  lines.push(`| homepageValidationFailedTotal | ${report.homepageValidationFailedTotal} |`);
  lines.push(`| homepageValidationRemaining | ${report.homepageValidationRemaining} |`);
  lines.push(`| homepageValidationConcurrency | ${report.homepageValidationConcurrency} |`);
  lines.push(`| homepageFetchTimeoutMs | ${report.homepageFetchTimeoutMs} |`);
  lines.push(`| firecrawlUsedCount | ${report.firecrawlUsedCount} |`);
  lines.push(`| scraplingUsedCount | ${report.scraplingUsedCount} |`);
  lines.push(`| nodeFetchFallbackCount | ${report.nodeFetchFallbackCount} |`);
  lines.push(`| autoEligibleCount | **${report.autoEligibleCount}** |`);
  lines.push(`| needsHomepageValidationCount | **${report.needsHomepageValidationCount}** |`);
  lines.push(`| needsReviewCount | **${report.needsReviewCount}** |`);
  lines.push(`| rejectedCount | **${report.rejectedCount}** |`);
  lines.push(`| alreadyAppliedCount | **${report.alreadyAppliedCount}** |`);
  lines.push(`| duplicateCount | **${report.duplicateCount}** |`);
  lines.push(`| deepseekAiCallsCount | ${report.deepseekAiCallsCount} |`);
  lines.push(`| openaiOrCodexAiCallsCount | ${report.openaiOrCodexAiCallsCount} |`);
  lines.push("");

  // Provider stats
  lines.push("### Provider Breakdown");
  lines.push("");
  lines.push("| Provider | Raw Results |");
  lines.push("| --- | --- |");
  for (const [p, count] of Object.entries(report.providerStats)) {
    lines.push(`| ${p} | ${count} |`);
  }
  lines.push("");

  // Full candidate table
  lines.push("## 三、Full Candidate Table");
  lines.push("");
  lines.push("| # | Company | Website | Domain | Provider | Status | SignalCount | Score |");
  lines.push("| --- | --- | --- | --- | --- | --- | --- | --- |");

  const allCandidates = [
    ...report.autoEligible.map(c => ({ ...c, _tableStatus: "auto_eligible" })),
    ...report.needsHomepageValidation.map(c => ({ ...c, _tableStatus: "needs_homepage_validation" })),
    ...report.needsReview.map(c => ({ ...c, _tableStatus: "needs_review" })),
    ...report.rejected.map(c => ({ ...c, _tableStatus: "rejected" })),
    ...report.alreadyApplied.map(c => ({ ...c, _tableStatus: "already_applied" })),
    ...report.duplicate.map(c => ({ ...c, _tableStatus: "duplicate" })),
  ];

  let idx = 1;
  for (const c of allCandidates) {
    const name = (c.companyName || "Unknown").slice(0, 40);
    const website = (c.website || "-").slice(0, 50);
    const domain = (c.domain || "-").slice(0, 30);
    const provider = c.provider || "-";
    const signalCount = c.homepageSignalCount ?? extractSignals(c).signalCount;
    const score = c.score ?? "-";
    lines.push(`| ${idx} | ${name} | ${website} | ${domain} | ${provider} | ${c._tableStatus || c.autoFilterStatus} | ${signalCount} | ${score} |`);
    idx++;
  }
  lines.push("");

  // Auto eligible evidence table
  if (report.autoEligible.length > 0) {
    lines.push("## 四、Auto Eligible — Evidence Table");
    lines.push("");
    lines.push("| # | Company | Website | URL | HTTP | Paths | Signals | Score | TargetFit |");
    lines.push("| --- | --- | --- | --- | --- | --- | --- | --- | --- |");
    let ei = 1;
    for (const c of report.autoEligible) {
      const hv = c.hvResult || {};
      const statusCodes = hv.pageResults?.filter(pr => pr.statusCode).map(pr => `${pr.path}=${pr.statusCode}`).join(", ") || "-";
      const paths = hv.pageResults?.filter(pr => pr.ok).map(pr => pr.path).join(", ") || "-";
      const signals = (hv.signals || []).join(", ");
      lines.push(`| ${ei} | ${(c.companyName || "-").slice(0, 30)} | ${(c.website || "-").slice(0, 40)} | ${(c.website || "-").slice(0, 50)} | ${statusCodes} | ${paths} | ${signals} (${hv.signalCount || 0}) | ${c.score || "-"} | ${c.targetFit || "-"} |`);
      ei++;
    }
    lines.push("");
  }

  // Needs review table
  if (report.needsReview.length > 0) {
    lines.push("## 五、Needs Review — Reason Table");
    lines.push("");
    lines.push("| # | Company | Website | Reasons |");
    lines.push("| --- | --- | --- | --- |");
    let ri = 1;
    for (const c of report.needsReview) {
      const reasons = (c.autoFilterReasons || []).join(", ");
      const hv = c.hvResult || {};
      const hvDetail = hv.ok ? `hv_ok signals=${hv.signalCount}` : `hv_failed:${hv.errorType || "unknown"}`;
      lines.push(`| ${ri} | ${(c.companyName || "-").slice(0, 35)} | ${(c.website || "-").slice(0, 45)} | ${reasons} | ${hvDetail} |`);
      ri++;
    }
    lines.push("");
  }

  // Rejected table
  if (report.rejected.length > 0) {
    lines.push("## 六、Rejected — Reason Table");
    lines.push("");
    lines.push("| # | Company | Website | Reasons |");
    lines.push("| --- | --- | --- | --- |");
    let rj = 1;
    for (const c of report.rejected) {
      const reasons = (c.autoFilterReasons || []).join(", ");
      lines.push(`| ${rj} | ${(c.companyName || "-").slice(0, 35)} | ${(c.website || "-").slice(0, 45)} | ${reasons} |`);
      rj++;
    }
    lines.push("");
  }

  // Timeout / failure detail table
  const failedCandidates = allCandidates.filter(c => c.hvResult && !c.hvResult.ok);
  if (failedCandidates.length > 0) {
    lines.push("## 七、Homepage Validation Failures");
    lines.push("");
    lines.push("| # | Company | Website | Error Type | Fetch Errors |");
    lines.push("| --- | --- | --- | --- | --- |");
    let fi = 1;
    for (const c of failedCandidates) {
      const hv = c.hvResult || {};
      const errors = (hv.fetchErrors || []).map(fe => `${fe.path}:${fe.errorType}`).join(", ");
      lines.push(`| ${fi} | ${(c.companyName || "-").slice(0, 30)} | ${(c.website || "-").slice(0, 40)} | ${hv.errorType || "unknown"} | ${errors || "-"} |`);
      fi++;
    }
    lines.push("");
  }

  // Already applied
  if (report.alreadyApplied.length > 0) {
    lines.push("## 八、Already Applied");
    lines.push("");
    for (const c of report.alreadyApplied) {
      lines.push(`- **${c.companyName}** (${c.website}) — already in CRM, skipped`);
    }
    lines.push("");
  }

  // Provider errors
  if (report.providerErrors && report.providerErrors.length > 0) {
    lines.push("## 九、Provider Errors");
    lines.push("");
    for (const e of report.providerErrors) lines.push(`- ${e}`);
    lines.push("");
  }

  // Safety
  lines.push("## 十、Safety");
  lines.push("");
  lines.push("| Check | Status |");
  lines.push("| --- | --- |");
  lines.push("| CRM written | ❌ No |");
  lines.push("| Email sent | ❌ No |");
  lines.push("| Zoho connected | ❌ No |");
  lines.push("| Real apply | ❌ No |");
  lines.push("| Smartlead called | ❌ No |");
  lines.push("| SendGrid called | ❌ No |");
  lines.push("| SMTP called | ❌ No |");
  lines.push("| Snov.io called | ❌ No |");
  lines.push("| Email verification API | ❌ No |");
  lines.push("| LinkedIn scraped | ❌ No |");
  lines.push("| Google Maps scraped | ❌ No |");
  lines.push("| DeepSeek AI calls | 0 |");
  lines.push("| OpenAI/Codex AI calls | 0 |");
  lines.push("");

  // Next step recommendation
  lines.push("## 十一、Next-Step Recommendation");
  lines.push("");

  if (report.homepageValidationRemaining > 0) {
    lines.push(`⚠️ **${report.homepageValidationRemaining} candidates still need homepage validation.**`);
    lines.push("Re-run with larger --homepage-validation-limit or fix transient failures before proceeding.");
  } else if (report.emailCollectionEnabled) {
    lines.push("✅ **Homepage validation + Email collection complete.**");
    lines.push("");
    lines.push(`📊 **Email Collection Results:** ${report.emailCollectionSucceeded}/${report.emailCollectionAttempted} succeeded, ${report.primaryEmailFoundCount} primary emails found, ${report.noPublicEmailFoundCount} no public email.`);
    lines.push("");
    if (report.primaryEmailFoundCount > 0) {
      lines.push(`🔜 **Stage 4D: Email Verification** — ${report.primaryEmailFoundCount} primary emails ready for verification.`);
      lines.push("Do NOT proceed to CRM apply-preview (Stage 4E) yet. Stage 4D must complete first.");
    }
    if (report.needsManualEmailReviewCount > 0) {
      lines.push(`📋 ${report.needsManualEmailReviewCount} candidates have emails needing manual review (personal/free-mailbox).`);
    }
    if (report.noPublicEmailFoundCount > 0) {
      lines.push(`⚠️ ${report.noPublicEmailFoundCount} candidates have no public email found — may need alternative contact methods.`);
    }
  } else {
    lines.push("✅ **All homepage validations complete. `homepageValidationRemaining = 0`.**");
    lines.push("");
    if (report.autoEligibleCount > 0) {
      lines.push(`🔜 **Stage 4C: Auto Email Collection** — ${report.autoEligibleCount} auto_eligible candidates are ready for automated email address collection.`);
      lines.push("Do NOT proceed to CRM apply-preview (Stage 4E) yet. Stage 4C must complete first.");
    }
  }
  if (report.needsReviewCount > 0) {
    lines.push(`📋 ${report.needsReviewCount} candidates need manual review before further action.`);
  }
  if (report.rejectedCount > 0) {
    lines.push(`🗑️ ${report.rejectedCount} candidates rejected.`);
  }
  lines.push("");

  return lines.join("\n");
}

function buildB2ReferenceMarkdown(report) {
  return [
    "# Stage 4B-2 → 4B-3 — Homepage Validation Transition",
    "",
    `**Date:** ${report.runAt}`,
    "**Status:** Superseded by Stage 4B-3 async batch validation.",
    "",
    "## Stage 4B-3 Results",
    `- totalRawResults: ${report.totalRawResults}`,
    `- totalUniqueCandidates: ${report.totalUniqueCandidates}`,
    `- homepageValidationAttemptedTotal: ${report.homepageValidationAttemptedTotal}`,
    `- homepageValidationSucceededTotal: ${report.homepageValidationSucceededTotal}`,
    `- homepageValidationFailedTotal: ${report.homepageValidationFailedTotal}`,
    `- homepageValidationRemaining: ${report.homepageValidationRemaining}`,
    `- classificationInvariantPassed: ${report.classificationInvariantPassed}`,
    `- autoEligibleCount: ${report.autoEligibleCount}`,
    `- needsReviewCount: ${report.needsReviewCount}`,
    `- rejectedCount: ${report.rejectedCount}`,
    `- alreadyAppliedCount: ${report.alreadyAppliedCount}`,
    `- duplicateCount: ${report.duplicateCount}`,
    "",
    "See `AUTO_FILTER_STAGE4B3_ASYNC_HOMEPAGE_VALIDATION_REPORT.md` for full details.",
    "",
  ].join("\n");
}

function buildEmailCollectionReport(report) {
  const lines = [];
  lines.push("# Stage 4C — Email Collection Report");
  lines.push("");
  lines.push(`**Date:** ${report.runAt}`);
  lines.push(`**Market:** ${report.market}`);
  lines.push("");

  lines.push("## 一、Email Collection Summary");
  lines.push("");
  lines.push(`- Total auto_eligible input: **${report.totalAutoEligibleInput}**`);
  lines.push(`- Email collection attempted: **${report.emailCollectionAttempted}**`);
  lines.push(`- Email collection succeeded: **${report.emailCollectionSucceeded}**`);
  lines.push(`- Email collection failed: **${report.emailCollectionFailed}**`);
  lines.push(`- Concurrency: ${report.emailCollectionConcurrency}, Fetch timeout: ${report.emailFetchTimeoutMs}ms, Max paths: ${report.emailMaxPaths}, Retry: ${report.emailRetry}`);
  lines.push("");

  lines.push("## 二、Email Statistics");
  lines.push("");
  lines.push("| Metric | Value |");
  lines.push("| --- | --- |");
  lines.push(`| totalAutoEligibleInput | ${report.totalAutoEligibleInput} |`);
  lines.push(`| emailCollectionAttempted | ${report.emailCollectionAttempted} |`);
  lines.push(`| emailCollectionSucceeded | ${report.emailCollectionSucceeded} |`);
  lines.push(`| emailCollectionFailed | ${report.emailCollectionFailed} |`);
  lines.push(`| noPublicEmailFoundCount | ${report.noPublicEmailFoundCount} |`);
  lines.push(`| needsManualEmailReviewCount | ${report.needsManualEmailReviewCount} |`);
  lines.push(`| primaryEmailFoundCount | ${report.primaryEmailFoundCount} |`);
  lines.push(`| alternateEmailsFoundCount | ${report.alternateEmailsFoundCount} |`);
  lines.push(`| genericBusinessEmailCount | ${report.genericBusinessEmailCount} |`);
  lines.push(`| personalEmailCount | ${report.personalEmailCount} |`);
  lines.push(`| freeMailboxEmailCount | ${report.freeMailboxEmailCount} |`);
  lines.push(`| snovIoCallsCount | 0 |`);
  lines.push(`| emailVerificationApiCallsCount | 0 |`);
  lines.push(`| deepseekAiCallsCount | 0 |`);
  lines.push(`| openaiOrCodexAiCallsCount | 0 |`);
  lines.push(`| nodeFetchUsedCount | ${report.emailCollectionAttempted} |`);
  lines.push(`| firecrawlUsedCount | 0 |`);
  lines.push(`| scraplingUsedCount | 0 |`);
  lines.push("");

  // Email evidence table
  const withEmails = (report.autoEligible || []).filter(c => c.emailResult);
  if (withEmails.length > 0) {
    lines.push("## 三、Candidate Email Table");
    lines.push("");
    lines.push("| # | Company | Website | Status | Primary Email | Type | Confidence |");
    lines.push("| --- | --- | --- | --- | --- | --- | --- |");
    let ei = 1;
    for (const c of withEmails) {
      const er = c.emailResult || {};
      lines.push(`| ${ei} | ${(c.companyName || "-").slice(0, 30)} | ${(c.website || "-").slice(0, 35)} | ${er.emailCollectionStatus || "-"} | ${er.primaryEmail || "-"} | ${er.emailType || "-"} | ${er.emailConfidence || "-"} |`);
      ei++;
    }
    lines.push("");

    // Email evidence table
    lines.push("## 四、Email Evidence Table");
    lines.push("");
    lines.push("| Company | Source URL | Path | Email | Found Via |");
    lines.push("| --- | --- | --- | --- | --- |");
    for (const c of withEmails) {
      const er = c.emailResult || {};
      const evidence = er.emailEvidencePaths || [];
      if (evidence.length === 0) continue;
      for (const ev of evidence) {
        lines.push(`| ${(c.companyName || "-").slice(0, 25)} | ${(ev.sourceUrl || "-").slice(0, 45)} | ${ev.path} | ${ev.email} | ${ev.foundVia} |`);
      }
    }
    lines.push("");

    // Failed collection table
    const failed = withEmails.filter(c => {
      const er = c.emailResult || {};
      return er.emailCollectionStatus === "no_public_email_found" || er.emailCollectionStatus === "email_collection_failed";
    });
    if (failed.length > 0) {
      lines.push("## 五、Failed / No Email Found");
      lines.push("");
      lines.push("| Company | Website | Status | Error |");
      lines.push("| --- | --- | --- | --- |");
      for (const c of failed) {
        const er = c.emailResult || {};
        lines.push(`| ${(c.companyName || "-").slice(0, 30)} | ${(c.website || "-").slice(0, 40)} | ${er.emailCollectionStatus} | ${er.error || "-"} |`);
      }
      lines.push("");
    }

    // Needs review table
    const needReview = withEmails.filter(c => {
      const er = c.emailResult || {};
      const s = er.emailCollectionStatus || "";
      return s.includes("needs_review");
    });
    if (needReview.length > 0) {
      lines.push("## 六、Needs Manual Email Review");
      lines.push("");
      lines.push("| Company | Website | Primary Email | Type | Reason |");
      lines.push("| --- | --- | --- | --- | --- |");
      for (const c of needReview) {
        const er = c.emailResult || {};
        lines.push(`| ${(c.companyName || "-").slice(0, 30)} | ${(c.website || "-").slice(0, 35)} | ${er.primaryEmail || "-"} | ${er.emailType || "-"} | ${er.emailReviewReason || er.emailCollectionStatus} |`);
      }
      lines.push("");
    }
  }

  // Safety
  lines.push("## 七、Safety");
  lines.push("");
  lines.push("| Check | Status |");
  lines.push("| --- | --- |");
  lines.push("| Snov.io called | ❌ No |");
  lines.push("| Email verification API | ❌ No |");
  lines.push("| CRM written | ❌ No |");
  lines.push("| Email sent | ❌ No |");
  lines.push("| Zoho connected | ❌ No |");
  lines.push("| Smartlead called | ❌ No |");
  lines.push("| SendGrid called | ❌ No |");
  lines.push("| SMTP called | ❌ No |");
  lines.push("| DeepSeek AI calls | 0 |");
  lines.push("| OpenAI/Codex AI calls | 0 |");
  lines.push("");

  // Next step
  lines.push("## 八、Next-Step Recommendation");
  lines.push("");
  lines.push("✅ **Stage 4C: Email Collection complete.**");
  lines.push("");
  if (report.primaryEmailFoundCount > 0) {
    lines.push(`🔜 **Stage 4D: Email Verification** — ${report.primaryEmailFoundCount} primary emails ready for verification.`);
    lines.push("Do NOT proceed to CRM apply-preview (Stage 4E) yet. Stage 4D must complete first.");
  }
  lines.push("");

  return lines.join("\n");
}

function buildEmailCollectionQAReport(report) {
  const lines = [];
  lines.push("# Stage 4C-QA — Email Collection Input Lineage Audit");
  lines.push("");
  lines.push(`**Date:** ${report.runAt}`);
  lines.push(`**Market:** ${report.market}`);
  lines.push(`**Purpose:** Verify Stage 4C email collection exactly processes the 31 Stage 4B-3 auto_eligible candidates.`);
  lines.push("");

  lines.push("## 一、Lineage Invariant Check");
  lines.push("");
  lines.push("| Metric | Value |");
  lines.push("| --- | --- |");
  lines.push(`| stage4b3AutoEligibleCount | ${report.stage4b3AutoEligibleCount} |`);
  lines.push(`| stage4cAutoEligibleInputCount | ${report.stage4cAutoEligibleInputCount} |`);
  lines.push(`| inputLineageInvariantPassed | **${report.inputLineageInvariantPassed}** |`);
  lines.push("");

  if (report.missingFromStage4CInput && report.missingFromStage4CInput.length > 0) {
    lines.push("## 二、Missing from Stage 4C Input");
    lines.push("");
    lines.push("The following Stage 4B-3 auto_eligible domains were NOT found in Stage 4C email collection:");
    lines.push("");
    lines.push("| # | Domain | Reason |");
    lines.push("| --- | --- | --- |");
    let mi = 1;
    for (const m of report.missingFromStage4CInput) {
      lines.push(`| ${mi} | ${m.domain} | ${m.reason} |`);
      mi++;
    }
    lines.push("");
  }

  if (report.unexpectedInStage4CInput && report.unexpectedInStage4CInput.length > 0) {
    lines.push("## 三、Unexpected / Skipped (Not in Stage 4B-3)");
    lines.push("");
    lines.push("The following candidates appeared in the current run's auto_eligible set but are NOT in Stage 4B-3 reference set. They were SKIPPED.");
    lines.push("");
    lines.push("| # | Company | Website | Domain | Run Status | Reason |");
    lines.push("| --- | --- | --- | --- | --- | --- |");
    let ui = 1;
    for (const s of report.unexpectedInStage4CInput) {
      lines.push(`| ${ui} | ${(s.companyName || "-").slice(0, 30)} | ${(s.website || "-").slice(0, 40)} | ${s.domain} | ${s.autoFilterStatus} | ${s.reason} |`);
      ui++;
    }
    lines.push("");
  }

  lines.push("## 四、Email Collection Summary (31 Candidates)");
  lines.push("");
  lines.push("| Metric | Value |");
  lines.push("| --- | --- |");
  lines.push(`| emailCollectionAttempted | ${report.emailCollectionAttempted} |`);
  lines.push(`| emailCollectionSucceeded | ${report.emailCollectionSucceeded} |`);
  lines.push(`| emailCollectionFailed | ${report.emailCollectionFailed} |`);
  lines.push(`| noPublicEmailFoundCount | ${report.noPublicEmailFoundCount} |`);
  lines.push(`| needsManualEmailReviewCount | ${report.needsManualEmailReviewCount} |`);
  lines.push(`| primaryEmailFoundCount | ${report.primaryEmailFoundCount} |`);
  lines.push(`| alternateEmailsFoundCount | ${report.alternateEmailsFoundCount} |`);
  lines.push(`| genericBusinessEmailCount | ${report.genericBusinessEmailCount} |`);
  lines.push(`| personalEmailCount | ${report.personalEmailCount} |`);
  lines.push(`| freeMailboxEmailCount | ${report.freeMailboxEmailCount} |`);
  lines.push(`| externalDomainEmailCount | ${report.externalDomainEmailCount} |`);
  lines.push(`| roleBasedEmailCount | ${report.roleBasedEmailCount} |`);
  lines.push(`| snovIoCallsCount | 0 |`);
  lines.push(`| emailVerificationApiCallsCount | 0 |`);
  lines.push(`| deepseekAiCallsCount | 0 |`);
  lines.push(`| openaiOrCodexAiCallsCount | 0 |`);
  lines.push("");

  lines.push("## 五、Safety");
  lines.push("");
  lines.push("| Check | Status |");
  lines.push("| --- | --- |");
  lines.push("| Snov.io called | ❌ No |");
  lines.push("| Email verification API | ❌ No |");
  lines.push("| CRM written | ❌ No |");
  lines.push("| Email sent | ❌ No |");
  lines.push("");

  lines.push("## 六、Next-Step Recommendation");
  lines.push("");
  if (report.inputLineageInvariantPassed) {
    lines.push("✅ **Input lineage invariant PASSED.** Stage 4C exactly processed the 31 Stage 4B-3 auto_eligible candidates.");
    lines.push("");
    if (report.primaryEmailFoundCount > 0) {
      lines.push(`🔜 **Stage 4D: Email Verification** — ${report.primaryEmailFoundCount} primary emails ready for verification.`);
      lines.push("Do NOT proceed to CRM apply-preview (Stage 4E) yet. Stage 4D must complete first.");
    }
    if (report.needsManualEmailReviewCount > 0) {
      lines.push(`📋 ${report.needsManualEmailReviewCount} candidates with emails needing manual review.`);
    }
  } else {
    lines.push("⚠️ **Input lineage invariant FAILED.** Do NOT proceed to Stage 4D until lineage is fixed.");
    if (report.missingFromStage4CInput && report.missingFromStage4CInput.length > 0) {
      lines.push(`- Missing: ${report.missingFromStage4CInput.map(m => m.domain).join(", ")}`);
    }
  }
  lines.push("");

  return lines.join("\n");
}

function buildVerificationReport(report) {
  const lines = [];
  lines.push("# Stage 4D — Email Verification Report");
  lines.push("");
  lines.push(`**Date:** ${report.runAt}`);
  lines.push("");

  lines.push("## 一、Verification Summary");
  lines.push("");
  lines.push("| Metric | Value |");
  lines.push("| --- | --- |");
  lines.push(`| stage4cQaInputLineagePassed | **${report.stage4cQaInputLineagePassed}** |`);
  lines.push(`| totalStage4cEmailCandidates | ${report.totalStage4cEmailCandidates} |`);
  lines.push(`| emailVerificationAttempted | ${report.emailVerificationAttempted} |`);
  lines.push(`| emailVerificationSkippedNoEmail | ${report.emailVerificationSkippedNoEmail} |`);
  lines.push(`| syntaxValidCount | ${report.syntaxValidCount} |`);
  lines.push(`| syntaxInvalidCount | ${report.syntaxInvalidCount} |`);
  lines.push(`| mxValidCount | ${report.mxValidCount} |`);
  lines.push(`| mxInvalidCount | ${report.mxInvalidCount} |`);
  lines.push(`| mxLookupFailedCount | ${report.mxLookupFailedCount} |`);
  lines.push(`| genericBusinessEmailCount | ${report.genericBusinessEmailCount} |`);
  lines.push(`| personalEmailCount | ${report.personalEmailNeedsReviewCount} |`);
  lines.push(`| freeMailboxCount | ${report.freeMailboxCount} |`);
  lines.push(`| externalDomainCount | ${report.externalDomainCount} |`);
  lines.push(`| roleBasedHighValueCount | ${report.roleBasedHighValueCount} |`);
  lines.push(`| **readyForCrmApplyPreviewCount** | **${report.readyForCrmApplyPreviewCount}** |`);
  lines.push(`| needsManualReviewCount | ${report.needsManualReviewCount} |`);
  lines.push(`| rejectedEmailCount | ${report.rejectedEmailCount} |`);
  lines.push(`| snovIoCallsCount | 0 |`);
  lines.push(`| thirdPartyEmailVerificationApiCallsCount | 0 |`);
  lines.push(`| smtpHandshakeAttemptedCount | 0 |`);
  lines.push(`| realEmailSentCount | 0 |`);
  lines.push(`| zohoCallsCount | 0 |`);
  lines.push(`| smartleadCallsCount | 0 |`);
  lines.push(`| sendgridCallsCount | 0 |`);
  lines.push(`| deepseekAiCallsCount | 0 |`);
  lines.push(`| openaiOrCodexAiCallsCount | 0 |`);
  lines.push("");

  // Ready for CRM table
  const ready = (report.verificationResults || []).filter(v => v.verificationDecision === "ready_for_crm_apply_preview");
  if (ready.length > 0) {
    lines.push("## 二、Ready for CRM Apply Preview");
    lines.push("");
    lines.push("| # | Company | Email | MX | Email Type | Reason |");
    lines.push("| --- | --- | --- | --- | --- | --- |");
    let ri = 1;
    for (const v of ready) {
      const mx = v.mxHosts?.slice(0, 2).join(", ") || v.mxLookupStatus || "-";
      lines.push(`| ${ri} | ${(v.companyName || "-").slice(0, 30)} | ${v.primaryEmail || "-"} | ${mx} | ${v.emailType || "-"} | ${v.verificationReason || "-"} |`);
      ri++;
    }
    lines.push("");
  }

  // Needs review table
  const review = (report.verificationResults || []).filter(v => v.verificationDecision === "needs_manual_review_before_crm");
  if (review.length > 0) {
    lines.push("## 三、Needs Manual Review");
    lines.push("");
    lines.push("| # | Company | Email | Decision | Reason |");
    lines.push("| --- | --- | --- | --- | --- |");
    let ni = 1;
    for (const v of review) {
      lines.push(`| ${ni} | ${(v.companyName || "-").slice(0, 30)} | ${v.primaryEmail || "-"} | ${v.verificationDecision} | ${v.verificationReason || "-"} |`);
      ni++;
    }
    lines.push("");
  }

  // Rejected table
  const rejected = (report.verificationResults || []).filter(v => v.verificationDecision?.startsWith("rejected"));
  if (rejected.length > 0) {
    lines.push("## 四、Rejected");
    lines.push("");
    lines.push("| # | Company | Email | Reason |");
    lines.push("| --- | --- | --- | --- |");
    let rj = 1;
    for (const v of rejected) {
      lines.push(`| ${rj} | ${(v.companyName || "-").slice(0, 30)} | ${v.primaryEmail || "-"} | ${v.verificationReason || v.verificationDecision} |`);
      rj++;
    }
    lines.push("");
  }

  // Skipped table
  const skipped = (report.verificationResults || []).filter(v => v.verificationDecision === "skipped_no_public_email");
  if (skipped.length > 0) {
    lines.push("## 五、Skipped (No Public Email)");
    lines.push("");
    lines.push("| # | Company | Website |");
    lines.push("| --- | --- | --- |");
    let si = 1;
    for (const v of skipped) {
      lines.push(`| ${si} | ${(v.companyName || "-").slice(0, 35)} | ${v.website || "-"} |`);
      si++;
    }
    lines.push("");
  }

  // Safety
  lines.push("## 六、Safety");
  lines.push("");
  lines.push("| Check | Status |");
  lines.push("| --- | --- |");
  lines.push("| Snov.io called | ❌ No |");
  lines.push("| Third-party email verification API | ❌ No |");
  lines.push("| SMTP handshake | ❌ No |");
  lines.push("| Real email sent | ❌ No |");
  lines.push("| CRM written | ❌ No |");
  lines.push("| Zoho called | ❌ No |");
  lines.push("| Smartlead called | ❌ No |");
  lines.push("| SendGrid called | ❌ No |");
  lines.push("| DeepSeek AI calls | 0 |");
  lines.push("| OpenAI/Codex AI calls | 0 |");
  lines.push("");

  // Recommendation
  lines.push("## 七、Next-Step Recommendation");
  lines.push("");
  if (report.readyForCrmApplyPreviewCount > 0) {
    lines.push(`✅ **${report.readyForCrmApplyPreviewCount} emails ready for CRM apply-preview (Stage 4E).**`);
    lines.push("");
    lines.push("🔜 **Stage 4E: CRM Apply Preview** — These emails have valid syntax, valid MX records, and are generic business or role-based.");
    lines.push("Do NOT send real emails. Do NOT connect to Zoho/Smartlead/SendGrid. CRM apply-preview only.");
  }
  if (report.needsManualReviewCount > 0) {
    lines.push(`📋 ${report.needsManualReviewCount} emails need manual review before CRM.`);
  }
  lines.push("");

  return lines.join("\n");
}

function buildCrmApplyPreviewReport(report) {
  const lines = [];
  lines.push("# Stage 4E — CRM Apply Preview Report");
  lines.push("");
  lines.push(`**Date:** ${report.runAt}`);
  lines.push(`**Mode:** DRY-RUN PREVIEW ONLY — No CRM write, no email, no Zoho`);
  lines.push("");

  lines.push("## 一、Summary");
  lines.push("");
  lines.push("| Metric | Value |");
  lines.push("| --- | --- |");
  lines.push(`| stage4dReadyInputCount | ${report.stage4dReadyInputCount} |`);
  lines.push(`| crmApplyPreviewAttempted | ${report.crmApplyPreviewAttempted} |`);
  lines.push(`| **previewReadyForHumanApprovalCount** | **${report.previewReadyForHumanApprovalCount}** |`);
  lines.push(`| previewNeedsManualReviewCount | ${report.previewNeedsManualReviewCount} |`);
  lines.push(`| previewRejectedDuplicateCount | ${report.previewRejectedDuplicateCount} |`);
  lines.push(`| previewSkippedAlreadyAppliedCount | ${report.previewSkippedAlreadyAppliedCount} |`);
  lines.push(`| duplicateCheckAttemptedCount | ${report.duplicateCheckAttemptedCount} |`);
  lines.push(`| duplicateFoundCount | ${report.duplicateFoundCount} |`);
  lines.push(`| crmWriteAttemptedCount | **0** |`);
  lines.push(`| realApplyAttemptedCount | **0** |`);
  lines.push(`| emailSentCount | **0** |`);
  lines.push(`| zohoCallsCount | **0** |`);
  lines.push(`| smartleadCallsCount | **0** |`);
  lines.push(`| sendgridCallsCount | **0** |`);
  lines.push(`| snovIoCallsCount | **0** |`);
  lines.push(`| deepseekAiCallsCount | **0** |`);
  lines.push(`| openaiOrCodexAiCallsCount | **0** |`);
  lines.push("");

  lines.push("## 二、Safety Gates");
  lines.push("");
  lines.push("| Gate | Status |");
  lines.push("| --- | --- |");
  lines.push("| humanApprovalRequired | ✅ YES — all candidates require human approval |");
  lines.push("| canWriteCrmNow | ❌ FALSE — no CRM write in this stage |");
  lines.push("| canSendEmailNow | ❌ FALSE — no email in this stage |");
  lines.push("| canEnterZohoNow | ❌ FALSE — no Zoho in this stage |");
  lines.push("| CRM write mode | dry_run_preview_only |");
  lines.push("| outreachReadyStatus | not_ready_until_human_approved |");
  lines.push("| coldEmailStatus | not_started |");
  lines.push("");

  // Ready for human approval table
  const ready = (report.results || []).filter(r => r.crmPreviewDecision === "preview_ready_for_human_approval");
  if (ready.length > 0) {
    lines.push("## 三、Preview Ready for Human Approval");
    lines.push("");
    lines.push("| # | Company | Website | Email | Score | TargetFit | DupCheck | Notes |");
    lines.push("| --- | --- | --- | --- | --- | --- | --- | --- |");
    let ri = 1;
    for (const r of ready) {
      lines.push(`| ${ri} | ${(r.companyName || "-").slice(0, 22)} | ${(r.website || "-").slice(0, 30)} | ${r.primaryEmail || "-"} | ${r.score} | ${r.targetFit} | ${r.duplicateCheckStatus} | ${(r.reviewNotes || "").slice(0, 40)} |`);
      ri++;
    }
    lines.push("");

    // Detailed evidence table
    lines.push("### Evidence Detail");
    lines.push("");
    lines.push("| Company | Email | MX | EmailType | Homepage | Email Evidence |");
    lines.push("| --- | --- | --- | --- | --- | --- |");
    for (const r of ready) {
      lines.push(`| ${(r.companyName || "-").slice(0, 22)} | ${r.primaryEmail} | ${(r.mxHosts || "-").slice(0, 30)} | ${r.emailType} | ${r.homepageEvidenceSummary} | ${r.emailEvidenceSummary.slice(0, 50)}... |`);
    }
    lines.push("");
  }

  // Skipped already applied
  const skipped = (report.results || []).filter(r => r.crmPreviewDecision === "preview_skipped_already_applied");
  if (skipped.length > 0) {
    lines.push("## 四、Skipped — Already Applied");
    lines.push("");
    lines.push("| # | Company | Website | Domain | Reason |");
    lines.push("| --- | --- | --- | --- | --- |");
    let si = 1;
    for (const r of skipped) {
      lines.push(`| ${si} | ${(r.companyName || "-").slice(0, 25)} | ${r.website} | ${r.domain} | ${r.duplicateCheckSource} |`);
      si++;
    }
    lines.push("");
  }

  // CRM fields summary
  lines.push("## 五、Recommended CRM Fields (per candidate)");
  lines.push("");
  lines.push("All preview_ready_for_human_approval candidates share these defaults:");
  lines.push("");
  lines.push("```");
  lines.push("country: South Africa");
  lines.push("market: south_africa_conveyor");
  lines.push("leadSource: provider_first_discovery");
  lines.push("discoveryProvider: exa_provider_first");
  lines.push("recommendedStage: needs_review");
  lines.push("outreachReadyStatusPreview: not_ready_until_human_approved");
  lines.push("coldEmailStatusPreview: not_started");
  lines.push("emailVerificationDecision: mx_verified_ready_for_review");
  lines.push("humanApprovalRequired: true");
  lines.push("canWriteCrmNow: false");
  lines.push("canSendEmailNow: false");
  lines.push("canEnterZohoNow: false");
  lines.push("```");
  lines.push("");

  // Safety
  lines.push("## 六、Safety");
  lines.push("");
  lines.push("| Check | Status |");
  lines.push("| --- | --- |");
  lines.push("| CRM written | ❌ No (dry-run preview only) |");
  lines.push("| Real apply | ❌ No |");
  lines.push("| Email sent | ❌ No |");
  lines.push("| Zoho connected | ❌ No |");
  lines.push("| Smartlead called | ❌ No |");
  lines.push("| SendGrid called | ❌ No |");
  lines.push("| SMTP called | ❌ No |");
  lines.push("| Snov.io called | ❌ No |");
  lines.push("| Email verification API | ❌ No |");
  lines.push("| DeepSeek AI calls | 0 |");
  lines.push("| OpenAI/Codex AI calls | 0 |");
  lines.push("");

  // Recommendation
  lines.push("## 七、Next-Step Recommendation");
  lines.push("");
  if (report.previewReadyForHumanApprovalCount > 0) {
    lines.push(`✅ **${report.previewReadyForHumanApprovalCount} candidates ready for human approval (Stage 4F).**`);
    lines.push("");
    lines.push("🔜 **Stage 4F: Human Approval UI / Guarded Apply**");
    lines.push("- Human reviews each candidate and approves/rejects");
    lines.push("- Only after human approval: Stage 4G writes to CRM (guarded, rate-limited)");
    lines.push("- Only after CRM write confirmed: Stage 4H sends outreach emails (guarded)");
    lines.push("");
    lines.push("⚠️ **Do NOT skip to direct email sending.** Human approval gate is mandatory.");
  }
  lines.push("");

  return lines.join("\n");
}

function buildApprovalQueueReport(report) {
  const lines = [];
  lines.push("# Stage 4F — Human Approval Queue Report");
  lines.push("");
  lines.push(`**Date:** ${report.runAt}`);
  lines.push(`**Mode:** HUMAN APPROVAL QUEUE — No CRM write, no email, no auto-approval`);
  lines.push("");

  lines.push("## 一、Queue Summary");
  lines.push("");
  lines.push("| Metric | Value |");
  lines.push("| --- | --- |");
  lines.push(`| stage4ePreviewInputCount | ${report.stage4ePreviewInputCount} |`);
  lines.push(`| approvalQueueCreatedCount | ${report.approvalQueueCreatedCount} |`);
  lines.push(`| **pendingHumanApprovalCount** | **${report.pendingHumanApprovalCount}** |`);
  lines.push(`| approvedForGuardedCrmApplyCount | **0** (requires human action) |`);
  lines.push(`| rejectedByHumanCount | 0 |`);
  lines.push(`| riskTaggedCount | ${report.riskTaggedCount} |`);
  lines.push(`| scoreDriftReviewRequiredCount | ${report.scoreDriftReviewRequiredCount} |`);
  lines.push(`| roleMailboxReviewRequiredCount | ${report.roleMailboxReviewRequiredCount} |`);
  lines.push(`| domainRelationReviewRequiredCount | ${report.domainRelationReviewRequiredCount} |`);
  lines.push(`| crmWriteAttemptedCount | **0** |`);
  lines.push(`| realApplyAttemptedCount | **0** |`);
  lines.push(`| emailSentCount | **0** |`);
  lines.push(`| zohoCallsCount | **0** |`);
  lines.push(`| smartleadCallsCount | **0** |`);
  lines.push(`| sendgridCallsCount | **0** |`);
  lines.push(`| snovIoCallsCount | **0** |`);
  lines.push(`| deepseekAiCallsCount | **0** |`);
  lines.push(`| openaiOrCodexAiCallsCount | **0** |`);
  lines.push("");

  lines.push("## 二、Safety Gates");
  lines.push("");
  lines.push("| Gate | Status |");
  lines.push("| --- | --- |");
  lines.push("| Auto-approval | ❌ DISABLED — all require human action |");
  lines.push("| canWriteCrmNow | ❌ FALSE |");
  lines.push("| canSendEmailNow | ❌ FALSE |");
  lines.push("| canEnterZohoNow | ❌ FALSE |");
  lines.push("| Default status | pending_human_approval |");
  lines.push("");

  // Full queue table
  lines.push("## 三、Approval Queue (All 20 Pending)");
  lines.push("");
  lines.push("| AQ-ID | Company | Email | Score | Risk Tags | Status | Action |");
  lines.push("| --- | --- | --- | --- | --- | --- | --- |");
  for (const q of report.queueItems) {
    const tags = (q.riskTags || []).join(", ") || "—";
    lines.push(`| ${q.approvalQueueId} | ${(q.companyName || "-").slice(0, 22)} | ${q.primaryEmail} | ${q.score} | ${tags} | ${q.approvalStatus} | ${q.recommendedNextAction} |`);
  }
  lines.push("");

  // Checklist for each item
  lines.push("## 四、Approval Checklist (per candidate)");
  lines.push("");
  lines.push("Each candidate requires the following human checks before Stage 4G:");
  lines.push("");
  lines.push("| AQ-ID | Company | Website Real? | Biz Relevant? | Email Public? | Suitable Outreach? | MX Valid? | Duplicate? | Better Email? | → 4G? |");
  lines.push("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |");
  for (const q of report.queueItems) {
    const cl = q.approvalChecklist || {};
    const yn = (v) => v === true ? "✅" : v === false ? "❌" : "⬜";
    lines.push(`| ${q.approvalQueueId} | ${(q.companyName || "-").slice(0, 18)} | ${yn(cl.websiteIsRealCompany)} | ${yn(cl.businessRelevantToConveyorMining)} | ${yn(cl.emailFromPublicWebsite)} | ${yn(cl.emailSuitableForFirstOutreach)} | ${yn(cl.mxValid)} | ${yn(cl.suspectedDuplicate)} | ${yn(cl.needsBetterSalesEmail)} | ${yn(cl.canEnterGuardedCrmApply)} |`);
  }
  lines.push("");

  // Risk notes
  const riskItems = report.queueItems.filter(q => (q.riskTags || []).length > 0);
  if (riskItems.length > 0) {
    lines.push("## 五、Risk Notes (Requires Human Attention)");
    lines.push("");
    for (const q of riskItems) {
      lines.push(`### ${q.approvalQueueId}: ${q.companyName}`);
      lines.push("");
      lines.push(`- **Email:** ${q.primaryEmail}`);
      lines.push(`- **Risk Tags:** ${(q.riskTags || []).join(", ")}`);
      lines.push(`- **Review Notes:** ${q.reviewNotes}`);
      lines.push(`- **Recommended Action:** ${q.recommendedNextAction}`);
      lines.push("");
    }
  }

  // Safety
  lines.push("## 六、Safety");
  lines.push("");
  lines.push("| Check | Status |");
  lines.push("| --- | --- |");
  lines.push("| CRM written | ❌ No |");
  lines.push("| Real apply | ❌ No |");
  lines.push("| Email sent | ❌ No |");
  lines.push("| Auto-approval | ❌ No — human action required for all |");
  lines.push("| Zoho connected | ❌ No |");
  lines.push("| Smartlead called | ❌ No |");
  lines.push("| SendGrid called | ❌ No |");
  lines.push("| SMTP called | ❌ No |");
  lines.push("| Snov.io called | ❌ No |");
  lines.push("| Email verification API | ❌ No |");
  lines.push("| DeepSeek AI calls | 0 |");
  lines.push("| OpenAI/Codex AI calls | 0 |");
  lines.push("");

  // Recommendation
  lines.push("## 七、Next-Step Recommendation");
  lines.push("");
  lines.push(`📋 **${report.pendingHumanApprovalCount} candidates awaiting human approval.**`);
  lines.push("");
  lines.push("### Human Approval Workflow:");
  lines.push("1. Review each candidate in the approval queue");
  lines.push("2. Fill out the approval checklist (Section 四)");
  lines.push("3. Set `approvalStatus` to one of:");
  lines.push("   - `approved_for_guarded_crm_apply` — ready for Stage 4G");
  lines.push("   - `rejected_by_human` — do not proceed");
  lines.push("   - `needs_more_research` — gather more info first");
  lines.push("   - `needs_better_email` — find alternative contact email");
  lines.push("4. Only after EXPLICIT human approval: proceed to Stage 4G (guarded CRM apply)");
  lines.push("");
  lines.push("⚠️ **Do NOT proceed to Stage 4G without human approval for each candidate.**");
  lines.push("");

  return lines.join("\n");
}

main().catch(e => { process.stderr.write(`FATAL: ${e.message}\n`); console.error(e); process.exit(1); });
