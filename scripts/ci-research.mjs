#!/usr/bin/env node
/**
 * OpenClaw CI Research Orchestrator v2
 *
 * Reads provider configs from OpenClaw's plugin system (openclaw.json).
 * CRM passes only company data — zero keys, zero env.
 *
 * Providers registered in openclaw.json:
 *   - exa       (plugin, webSearch apiKey in config)
 *   - tavily    (plugin, default search provider)
 *   - firecrawl (plugin, webSearch apiKey in config)
 *
 * Safety: zero DB writes, zero emails, zero campaigns. Keys never returned.
 */

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createMandatoryProviderTelemetry,
  evaluateRequiredProviderGate,
  mergeAndDedupeProviderCandidates,
  recordProviderAttempt,
  requiredProviderCounts,
} from "./required-provider-gate.mjs";
import { runScraplingAdapter } from "./scrapling-adapter.mjs";

// ═══════════════════════════════════════════════════════════════
// Provider config loader (from OpenClaw registry)
// ═══════════════════════════════════════════════════════════════

const OC_DIR = join(homedir(), ".openclaw");

function firstExistingPath(paths) {
  return paths.find((candidate) => candidate && existsSync(candidate)) || null;
}

function loadProviderConfigs() {
  const providers = { exa: null, tavily: null, firecrawl: null, scrapling: null };

  try {
    const raw = readFileSync(join(OC_DIR, "openclaw.json"), "utf-8");
    const cfg = JSON.parse(raw);

    // OpenClaw plugin entries: cfg.plugins.entries[providerName]
    const entries = cfg?.plugins?.entries || {};

    for (const name of ["exa", "tavily", "firecrawl"]) {
      const entry = entries[name];
      if (!entry || !entry.enabled) continue;

      const ws = entry.config?.webSearch;
      const wf = entry.config?.webFetch;

      // Prefer webFetch config, fall back to webSearch
      const apiKey = wf?.apiKey || ws?.apiKey || null;

      providers[name] = {
        name,
        enabled: true,
        apiKey,
        maxResults: 5,
        timeoutSeconds: 30,
        baseUrl: null,
      };
    }

    // Tavily: also check env and secrets file
    if (providers.tavily && !providers.tavily.apiKey) {
      try {
        const sec = readFileSync(join(OC_DIR, "secrets", "tavily.env"), "utf-8");
        const m = sec.match(/^TAVILY_API_KEY="?([^"\n]+)"?$/m) || sec.match(/^TAVILY_API_KEY=(\S+)/m);
        if (m) providers.tavily.apiKey = m[1].trim();
      } catch {}
      if (!providers.tavily.apiKey) {
        providers.tavily.apiKey = process.env.TAVILY_API_KEY || null;
      }
    }

    // Exa: also check env
    if (providers.exa && !providers.exa.apiKey) {
      providers.exa.apiKey = process.env.EXA_API_KEY || null;
    }

    // Firecrawl: also check env and workspace/env
    if (providers.firecrawl && !providers.firecrawl.apiKey) {
      try {
        const wsenv = readFileSync(join(OC_DIR, "workspace", ".env"), "utf-8");
        const m = wsenv.match(/^FIRECRAWL_API_KEY=(\S+)/m);
        if (m) providers.firecrawl.apiKey = m[1].trim();
      } catch {}
      if (!providers.firecrawl.apiKey) {
        providers.firecrawl.apiKey = process.env.FIRECRAWL_API_KEY || null;
      }
    }
  } catch (e) {
    // Config file missing — fall back to env + secrets files
    function loadSecretKey(filename, varname) {
      try {
        const sec = readFileSync(join(OC_DIR, "secrets", filename), "utf-8");
        const m = sec.match(new RegExp(`^${varname}="?([^"\\n]+)"?$`, "m")) || sec.match(new RegExp(`^${varname}=(\\S+)`, "m"));
        if (m) return m[1].trim();
      } catch {}
      return null;
    }
    const exaKey = process.env.EXA_API_KEY || loadSecretKey("exa.env", "EXA_API_KEY");
    const tavilyKey = process.env.TAVILY_API_KEY || loadSecretKey("tavily.env", "TAVILY_API_KEY");
    const fcKey = process.env.FIRECRAWL_API_KEY || loadSecretKey("firecrawl.env", "FIRECRAWL_API_KEY");
    if (exaKey) providers.exa = { name: "exa", enabled: true, apiKey: exaKey, maxResults: 5, timeoutSeconds: 30, baseUrl: null };
    if (tavilyKey) providers.tavily = { name: "tavily", enabled: true, apiKey: tavilyKey, maxResults: 5, timeoutSeconds: 30, baseUrl: null };
    if (fcKey) providers.firecrawl = { name: "firecrawl", enabled: true, apiKey: fcKey, maxResults: 5, timeoutSeconds: 30, baseUrl: null };
  }

  const scraplingPythonBin = process.env.SCRAPLING_PYTHON_BIN || firstExistingPath([
    join(OC_DIR, "scrapling-venv", "bin", "python"),
    "/mnt/d/APP/scrapling/Scrapling-main/.venv/bin/python",
    "/home/linziyao/work/AAAconveyor_crm/.venv-scrapling/bin/python",
  ]) || "python3";
  const scraplingScript = process.env.SCRAPLING_FETCH_SCRIPT || "/home/linziyao/work/AAAconveyor_crm/scripts/scrapling_local_fetch.py";
  providers.scrapling = {
    name: "scrapling",
    enabled: existsSync(scraplingPythonBin) || scraplingPythonBin === "python3",
    pythonBin: scraplingPythonBin,
    adapterPath: join(new URL(".", import.meta.url).pathname, "scrapling-adapter.mjs"),
    scriptPath: scraplingScript,
    timeoutSeconds: 15,
  };

  return providers;
}

const PROVIDER_CFG = loadProviderConfigs();

// ═══════════════════════════════════════════════════════════════
// Provider implementations (thin wrappers around OpenClaw plugins)
// ═══════════════════════════════════════════════════════════════

export async function exaSearch(query, maxResults, cfg = PROVIDER_CFG.exa) {
  const apiKey = cfg?.apiKey || process.env.EXA_API_KEY;
  if (!apiKey) throw new Error("exa:no_api_key");

  const response = await fetch("https://api.exa.ai/search", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": apiKey },
    body: JSON.stringify({
      query,
      numResults: maxResults,
      type: "auto",
      contents: { text: { maxCharacters: 800 } },
    }),
    signal: AbortSignal.timeout((cfg?.timeoutSeconds || 15) * 1000),
  });

  if (!response.ok) throw new Error(`Exa HTTP ${response.status}`);
  const data = await response.json();
  return (data.results || []).map((hit) => normalizeHit(hit, query, "exa"));
}

async function tavilySearch(query, maxResults, cfg) {
  const apiKey = cfg?.apiKey || process.env.TAVILY_API_KEY;
  if (!apiKey) throw new Error("tavily:no_api_key");

  const response = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      api_key: apiKey,
      query,
      max_results: maxResults,
      search_depth: "basic",
    }),
    signal: AbortSignal.timeout((cfg?.timeoutSeconds || 30) * 1000),
  });

  if (!response.ok) throw new Error(`Tavily HTTP ${response.status}`);
  const data = await response.json();
  return (data.results || []).map((hit) => normalizeHit({
    title: hit.title, url: hit.url, text: hit.content, publishedDate: hit.published_date,
  }, query, "tavily"));
}

export async function firecrawlExtract(url, cfg = PROVIDER_CFG.firecrawl) {
  const apiKey = cfg?.apiKey || process.env.FIRECRAWL_API_KEY;
  if (!apiKey) throw new Error("firecrawl:no_api_key");

  const response = await fetch("https://api.firecrawl.dev/v1/scrape", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${apiKey}` },
    body: JSON.stringify({ url, formats: ["markdown"] }),
    signal: AbortSignal.timeout((cfg?.timeoutSeconds || 30) * 1000),
  });

  if (!response.ok) throw new Error(`Firecrawl HTTP ${response.status}`);
  const data = await response.json();
  return {
    title: data?.data?.metadata?.title || "",
    sourceUrl: url,
    sourceDomain: (() => { try { return new URL(url).hostname; } catch { return ""; } })(),
    publishedAt: data?.data?.metadata?.publishedAt || null,
    contentExcerpt: (data?.data?.markdown || "").slice(0, 2000),
  };
}

async function firecrawlSearch(query, maxResults, cfg) {
  const apiKey = cfg?.apiKey || process.env.FIRECRAWL_API_KEY;
  if (!apiKey) throw new Error("firecrawl:no_api_key");

  const response = await fetch("https://api.firecrawl.dev/v1/search", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${apiKey}` },
    body: JSON.stringify({
      query,
      limit: maxResults,
      scrapeOptions: { formats: ["markdown"] },
    }),
    signal: AbortSignal.timeout((cfg?.timeoutSeconds || 30) * 1000),
  });

  if (!response.ok) throw new Error(`Firecrawl Search HTTP ${response.status}`);
  const data = await response.json();
  return (data?.data || data?.results || []).map((hit) => normalizeHit({
    title: hit.title || hit.metadata?.title,
    url: hit.url,
    text: hit.markdown || hit.description || hit.content,
    publishedDate: hit.publishedAt,
  }, query, "firecrawl_search"));
}

async function nodeFetchPage(url, timeoutMs = 5000) {
  const response = await fetch(url, {
    method: "GET",
    headers: { "User-Agent": "OpenClaw provider-gate dry-run/1.0" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await response.text();
  return { status: response.status, ok: response.ok, contentLength: text.length, text: text.slice(0, 1200) };
}

export async function scraplingFetch(url, cfg = PROVIDER_CFG.scrapling, requestId = null) {
  const result = await runScraplingAdapter({
    url,
    operation: "fetch",
    timeoutMs: (cfg?.timeoutSeconds || 15) * 1000,
    requestId,
  });
  if (!result.success) {
    throw new Error(`${result.errorCode}:${result.errorMessage || "scrapling failed"}`);
  }
  return result;
}

export function researchProviderConfigurationStatus() {
  return {
    scrapling: Boolean(PROVIDER_CFG.scrapling?.enabled),
    exa: Boolean(PROVIDER_CFG.exa?.enabled && PROVIDER_CFG.exa?.apiKey),
    firecrawl: Boolean(PROVIDER_CFG.firecrawl?.enabled && PROVIDER_CFG.firecrawl?.apiKey),
  };
}

export async function fetchResearchUrlWithExa(url, timeoutMs = 15000) {
  const cfg = { ...PROVIDER_CFG.exa, timeoutSeconds: Math.max(1, Math.ceil(timeoutMs / 1000)) };
  const parsed = new URL(url);
  const hits = await exaSearch(`site:${parsed.hostname} "${parsed.pathname || "/"}"`, 3, cfg);
  const normalized = url.replace(/\/+$/, "").toLowerCase();
  const selected = hits.find((hit) => String(hit.sourceUrl || "").replace(/\/+$/, "").toLowerCase() === normalized)
    || hits.find((hit) => {
      try { return new URL(hit.sourceUrl).hostname.replace(/^www\./, "") === parsed.hostname.replace(/^www\./, ""); } catch { return false; }
    })
    || null;
  if (!selected) throw new Error("EXA_NO_CONTENT_FOR_URL");
  return selected;
}

export async function fetchResearchUrlWithFirecrawl(url, timeoutMs = 30000) {
  const cfg = { ...PROVIDER_CFG.firecrawl, timeoutSeconds: Math.max(1, Math.ceil(timeoutMs / 1000)) };
  return firecrawlExtract(url, cfg);
}

// ═══════════════════════════════════════════════════════════════
// Helpers
// ═══════════════════════════════════════════════════════════════

function normalizeHit(hit, query, provider) {
  let domain = "";
  try { domain = new URL(hit.url || "").hostname; } catch {}
  return {
    title: hit.title || "",
    sourceUrl: hit.url || "",
    sourceDomain: domain,
    publishedAt: hit.publishedDate || null,
    retrievedAt: new Date().toISOString(),
    contentExcerpt: (hit.text || hit.content || hit.snippet || "").slice(0, 800),
    queryUsed: query,
    discoveredBy: provider,
    extractedBy: provider + "_content",
    identityMatch: "unverified",
    confidence: 0.5,
  };
}

function buildQueries(taskType, company) {
  const name = company.companyName;
  const domain = company.domain || "";
  const country = company.country || "";

  switch (taskType) {
    case "company_identity_research":
      return [`"${name}"`, `site:${domain}`, `${name} company`].filter(Boolean);
    case "company_recent_activity_research":
      return [`"${name}" news`, `"${name}" project expansion`, `"${name}" new product`, domain ? `site:${domain} news` : null].filter(Boolean);
    case "company_profile_research":
      return [domain ? `site:${domain} about` : null, domain ? `site:${domain} products` : null, `"${name}" profile`].filter(Boolean);
    case "distributor_market_research":
      return [`conveyor belt supplier ${country}`, `conveyor belt brands ${country}`, `conveyor belt price ${country}`];
    case "local_price_research":
      return [`conveyor belt price list ${country}`, `conveyor belting cost per meter ${country}`, `rubber conveyor belt wholesale price ${country}`];
    default:
      return [`"${name}"`, domain ? `site:${domain}` : ""].filter(Boolean);
  }
}

function selectProviders(taskType) {
  // Smart routing based on task type
  switch (taskType) {
    case "company_identity_research":
      return { search: ["exa", "tavily"], extract: [] };
    case "company_recent_activity_research":
      return { search: ["exa", "tavily"], extract: ["firecrawl"] };
    case "company_profile_research":
      return { search: ["exa"], extract: ["firecrawl"] };
    case "customer_type_research":
      return { search: ["exa", "tavily"], extract: ["firecrawl"] };
    case "distributor_market_research":
      return { search: ["exa", "tavily"], extract: ["firecrawl"] };
    case "local_price_research":
      return { search: ["exa", "tavily"], extract: ["firecrawl"] };
    case "source_page_extract":
      return { search: [], extract: ["firecrawl"] };
    default:
      return { search: ["exa"], extract: [] };
  }
}

async function executeMandatoryProviderDiscovery(req) {
  const t0 = Date.now();
  const telemetry = createMandatoryProviderTelemetry();
  const maxResults = Math.min(req.maxResults || 3, 3);
  const company = req.company || {};
  const query = req.query || `${company.country || "South Africa"} quarry cement mining conveyor`;
  const requestId = createHash("sha256").update(`mandatory:${query}:${Date.now()}`).digest("hex").slice(0, 16);
  const candidateGroups = [];
  const errors = [];

  const exaCfg = PROVIDER_CFG.exa;
  const exaAttempt = recordProviderAttempt(telemetry, "exa", "search", { requestCorrelationId: requestId });
  try {
    if (!exaCfg?.enabled) throw new Error("exa:not_configured");
    const hits = await exaSearch(query, maxResults, exaCfg);
    candidateGroups.push(hits);
    exaAttempt.finish("success", { resultCount: hits.length, requestCorrelationId: requestId });
  } catch (error) {
    errors.push(`exa:${error.message}`);
    exaAttempt.finish("failure", { errorCode: error.message, requestCorrelationId: requestId });
  }

  const tavilyCfg = PROVIDER_CFG.tavily;
  const tavilyAttempt = recordProviderAttempt(telemetry, "tavily", "search", { requestCorrelationId: requestId });
  try {
    if (!tavilyCfg?.enabled) throw new Error("tavily:not_configured");
    const hits = await tavilySearch(query, maxResults, tavilyCfg);
    candidateGroups.push(hits);
    tavilyAttempt.finish("success", { resultCount: hits.length, requestCorrelationId: requestId });
  } catch (error) {
    errors.push(`tavily:${error.message}`);
    tavilyAttempt.finish("failure", { errorCode: error.message, requestCorrelationId: requestId });
  }

  const firecrawlCfg = PROVIDER_CFG.firecrawl;
  const firecrawlSearchAttempt = recordProviderAttempt(telemetry, "firecrawl", "search", { requestCorrelationId: requestId });
  try {
    if (!firecrawlCfg?.enabled) throw new Error("firecrawl:not_configured");
    const hits = await firecrawlSearch(query, maxResults, firecrawlCfg);
    candidateGroups.push(hits);
    firecrawlSearchAttempt.finish("success", { resultCount: hits.length, requestCorrelationId: requestId });
  } catch (error) {
    errors.push(`firecrawl_search:${error.message}`);
    firecrawlSearchAttempt.finish("failure", { errorCode: error.message, requestCorrelationId: requestId });
  }

  const merged = mergeAndDedupeProviderCandidates(candidateGroups).slice(0, Math.min(req.candidateLimit || 10, 10));
  const firstExtractUrl = merged.find((item) => item.sourceUrl)?.sourceUrl || req.extractUrl || "https://example.com/";

  const firecrawlExtractAttempt = recordProviderAttempt(telemetry, "firecrawl", "scrape", { requestCorrelationId: requestId });
  try {
    if (!firecrawlCfg?.enabled) throw new Error("firecrawl:not_configured");
    const extracted = await firecrawlExtract(firstExtractUrl, firecrawlCfg);
    firecrawlExtractAttempt.finish("success", {
      contentLength: extracted.contentExcerpt.length,
      requestCorrelationId: requestId,
    });
  } catch (error) {
    errors.push(`firecrawl_extract:${error.message}`);
    firecrawlExtractAttempt.finish("failure", { errorCode: error.message, requestCorrelationId: requestId });
  }

  const scraplingCfg = PROVIDER_CFG.scrapling;
  const scraplingAttempt = recordProviderAttempt(telemetry, "scrapling", "fetch", { requestCorrelationId: requestId });
  try {
    if (!scraplingCfg?.enabled) throw new Error("scrapling:not_configured");
    const fetched = await scraplingFetch(firstExtractUrl, scraplingCfg, requestId);
    scraplingAttempt.finish("success", {
      contentLength: fetched.contentLength,
      requestCorrelationId: requestId,
    });
  } catch (error) {
    errors.push(`scrapling:${error.message}`);
    scraplingAttempt.finish("failure", { errorCode: error.message, requestCorrelationId: requestId });
  }

  const nodeAttempt = recordProviderAttempt(telemetry, "node_fetch", "fetch", { requestCorrelationId: requestId });
  try {
    const fetched = await nodeFetchPage(firstExtractUrl);
    nodeAttempt.finish(fetched.ok ? "success" : "failure", {
      contentLength: fetched.contentLength,
      errorCode: fetched.ok ? null : `HTTP_${fetched.status}`,
      requestCorrelationId: requestId,
    });
  } catch (error) {
    errors.push(`node_fetch:${error.message}`);
    nodeAttempt.finish("failure", { errorCode: error.message, requestCorrelationId: requestId });
  }

  const gate = evaluateRequiredProviderGate(telemetry, {
    qualifiedCustomers: merged.length,
    queryPlanExecuted: true,
    candidatesExhausted: true,
  });
  const counts = requiredProviderCounts(telemetry);
  const artifactDir = req.artifactDir || null;
  const artifactPath = artifactDir ? join(artifactDir, "openclaw-mandatory-provider-dry-run.json") : null;
  const result = {
    requestId,
    taskType: req.taskType,
    status: gate.requiredProviderGate === "PASS" ? "completed" : "blocked",
    providerSelectionReason: "mandatory:exa+tavily+firecrawl_search+firecrawl_extract+scrapling",
    queriesAttempted: [query],
    results: merged,
    errors,
    providerTrace: telemetry.receipts,
    providerGate: gate,
    metrics: {
      exaCalls: telemetry.exa.calls,
      exaSuccesses: telemetry.exa.successes,
      exaFailures: telemetry.exa.failures,
      exaCandidatesContributed: telemetry.exa.candidatesContributed,
      tavilyCalls: telemetry.tavily.calls,
      tavilySuccesses: telemetry.tavily.successes,
      tavilyFailures: telemetry.tavily.failures,
      tavilyCandidatesContributed: telemetry.tavily.candidatesContributed,
      firecrawlSearchCalls: telemetry.firecrawlSearch.calls,
      firecrawlSearchSuccesses: telemetry.firecrawlSearch.successes,
      firecrawlExtractCalls: telemetry.firecrawlExtract.calls,
      firecrawlExtractSuccesses: telemetry.firecrawlExtract.successes,
      firecrawlCandidatesContributed: telemetry.firecrawlSearch.candidatesContributed,
      firecrawlPagesExtracted: telemetry.firecrawlExtract.pagesExtracted,
      scraplingCalls: telemetry.scrapling.calls,
      scraplingSuccesses: telemetry.scrapling.successes,
      scraplingFailures: telemetry.scrapling.failures,
      scraplingPagesFetched: telemetry.scrapling.pagesFetched,
      nodeFetchCalls: telemetry.nodeFetch.calls,
      nodeFetchSuccesses: telemetry.nodeFetch.successes,
      nodeFetchFailures: telemetry.nodeFetch.failures,
      candidatesFound: merged.length,
      candidatesAfterDedupe: merged.length,
      qualifiedCustomers: 0,
      providerOnlyRecoveries: 0,
      unresolvedWebsites: 0,
      elapsedMs: Date.now() - t0,
      ...counts,
    },
    safety: {
      databaseWritten: false,
      campaignCreated: false,
      draftWritten: false,
      researchProviderCalled: telemetry.receipts.length > 0,
      mailProviderCalled: false,
      emailSent: false,
    },
  };

  if (artifactPath) {
    mkdirSync(artifactDir, { recursive: true });
    writeFileSync(artifactPath, JSON.stringify(result, null, 2));
    result.artifactPath = artifactPath;
  }

  return result;
}

// ═══════════════════════════════════════════════════════════════
// Main orchestrator
// ═══════════════════════════════════════════════════════════════

async function executeTask(req) {
  if (req.requireMandatoryProviders === true || req.taskType === "customer_discovery_required_providers") {
    return executeMandatoryProviderDiscovery(req);
  }

  const maxResults = Math.min(req.maxResults || 5, 10);
  const providersAttempted = [];
  const providersSucceeded = [];
  const errors = [];
  const metrics = { exaCalls: 0, tavilyCalls: 0, firecrawlCalls: 0, pageFetchCalls: 0, cacheHits: 0, duplicateUrlsAvoided: 0, elapsedMs: 0, estimatedCost: 0 };

  const t0 = Date.now();
  const results = [];
  const seenUrls = new Set();
  const queries = buildQueries(req.taskType, req.company);
  const route = selectProviders(req.taskType);
  const reasonParts = [];

  // ── Phase 1: Search (Exa + Tavily) ──
  for (const pname of route.search) {
    const cfg = PROVIDER_CFG[pname];
    if (!cfg || !cfg.enabled) { errors.push(pname + ":not_configured"); continue; }
    providersAttempted.push(pname);

    for (const q of queries.slice(0, 4)) {
      if (results.length >= maxResults * 3 && metrics.exaCalls > 0 && metrics.tavilyCalls > 0) break;
      try {
        if (pname === "exa") {
          metrics.exaCalls++;
          const hits = await exaSearch(q, maxResults, cfg);
          for (const hit of hits) {
            if (seenUrls.has(hit.sourceUrl)) { metrics.duplicateUrlsAvoided++; continue; }
            seenUrls.add(hit.sourceUrl);
            results.push(hit);
          }
        } else if (pname === "tavily") {
          metrics.tavilyCalls++;
          const hits = await tavilySearch(q, maxResults, cfg);
          for (const hit of hits) {
            if (seenUrls.has(hit.sourceUrl)) { metrics.duplicateUrlsAvoided++; continue; }
            seenUrls.add(hit.sourceUrl);
            results.push(hit);
          }
        }
        if (!providersSucceeded.includes(pname)) { providersSucceeded.push(pname); reasonParts.push(pname); }
      } catch (e) {
        errors.push(pname + ":" + q.slice(0, 30) + ": " + e.message);
      }
    }
  }

  // ── Phase 2: Extract (Firecrawl on top results) ──
  for (const pname of route.extract) {
    const cfg = PROVIDER_CFG[pname];
    if (!cfg || !cfg.enabled) { errors.push(pname + ":not_configured"); continue; }
    if (!providersAttempted.includes(pname)) providersAttempted.push(pname);

    // Extract top 3 results that are company-owned domains
    const toExtract = results.filter(r => {
      const d = r.sourceDomain;
      return d && !d.includes("linkedin") && !d.includes("facebook") && !d.includes("twitter");
    }).slice(0, 3);

    for (const r of toExtract) {
      try {
        if (pname === "firecrawl") {
          metrics.firecrawlCalls++;
          const extracted = await firecrawlExtract(r.sourceUrl, cfg);
          if (extracted.contentExcerpt) {
            r.extractedBy = "firecrawl";
            r.contentExcerpt = extracted.contentExcerpt;
            r.publishedAt = extracted.publishedAt || r.publishedAt;
          }
          if (!providersSucceeded.includes("firecrawl")) { providersSucceeded.push("firecrawl"); reasonParts.push("firecrawl"); }
        }
      } catch (e) {
        errors.push(pname + ":" + r.sourceUrl.slice(0, 40) + ": " + e.message);
      }
    }
  }

  metrics.elapsedMs = Date.now() - t0;
  metrics.estimatedCost = Math.round((metrics.exaCalls * 0.001 + metrics.tavilyCalls * 0.005 + metrics.firecrawlCalls * 0.002) * 1000) / 1000;

  const status = providersSucceeded.length > 0
    ? (errors.length > providersSucceeded.length ? "partial" : "completed")
    : "blocked";

  // ═══════════════════════════════════════════════════════════════
  // Post-processing: freshness, dedup, price relevance
  // ═══════════════════════════════════════════════════════════════
  const asOfDate = req.asOfDate || new Date().toISOString().slice(0, 10);
  const companyName = req.company.companyName;
  const officialDomain = req.company.domain || "";
  const analysis = postProcessResults(results, req.taskType, asOfDate, companyName, officialDomain);

  return {
    requestId: createHash("sha256").update(req.taskType + ":" + req.company.companyName + ":" + Date.now()).digest("hex").slice(0, 16),
    taskType: req.taskType,
    status,
    providersAttempted: [...new Set(providersAttempted)],
    providersSucceeded: [...new Set(providersSucceeded)],
    providerSelectionReason: reasonParts.length > 0 ? reasonParts.join("+") : "none_available",
    queriesAttempted: queries,
    results,
    analysis,
    errors,
    metrics,
    safety: { databaseWritten: false, campaignCreated: false, draftWritten: false, researchProviderCalled: providersSucceeded.length > 0, mailProviderCalled: false, emailSent: false },
  };
}

// ═══════════════════════════════════════════════════════════════
// Post-processing: freshness, event dedup, price relevance
// ═══════════════════════════════════════════════════════════════

function computeFreshnessBucket(asOfDate, publishedAt) {
  if (!publishedAt) return "date_unverified";
  const pubDate = new Date(publishedAt);
  const asOf = new Date(asOfDate);
  if (isNaN(pubDate.getTime())) return "date_unverified";
  if (pubDate > asOf) return "invalid_future_date";
  const ageDays = Math.floor((asOf.getTime() - pubDate.getTime()) / 86400000);
  if (ageDays <= 90) return "last_90_days";
  if (ageDays <= 180) return "days_91_to_180";
  return "older_background";
}

function generateEventKey(result, companyName) {
  const title = (result.title || "").toLowerCase();
  const excerpt = (result.contentExcerpt || "").slice(0, 200).toLowerCase();
  const normCompany = companyName.toLowerCase().replace(/[^a-z0-9\s]/g, "").replace(/\s+/g, " ").trim();

  // Extract key entities: company mentions, action verbs, subject nouns
  const actions = ["enter", "launch", "expand", "partner", "partnership", "acquire", "open", "announce", "appoint", "invest", "secure", "win", "complete", "release", "introduce"];

  // Also extract key named entities (all-caps acronyms, brand names) from title+excerpt for better event matching
  const entityMatches = [...(title + " " + excerpt).matchAll(/\b([A-Z]{2,6}|SAER|Rexnord|ABB|FAG|Bauer|SKF|NSK|i\.?Mak)\b/gi)];
  const entities = [...new Set([...entityMatches].map(m => m[1].toLowerCase()))];
  const foundActions = actions.filter(a => title.includes(a) || excerpt.includes(a));

  // Extract capitalized noun phrases from title as event subjects
  const titleWords = title.split(/\s+/);
  const properNouns = titleWords.filter(w => /^[A-Z][a-z]{2,}$/.test(w) && w.length > 2 && !["The","And","For","With","Its","Has","New"].includes(w));

  // Build event key from company + entity + action
  const entityKey = entities.sort().join("_");
  const actionKey = foundActions.slice(0, 2).join("_");
  // Use entities as primary key when available (more reliable than title words)
  return [normCompany, entityKey || actionKey, actionKey].filter(Boolean).join("|");
}

function deduplicateEvents(results, companyName) {
  const eventMap = new Map();
  for (const r of results) {
    const key = generateEventKey(r, companyName);
    if (!key || key === companyName.toLowerCase()) continue; // skip non-event results
    if (eventMap.has(key)) {
      eventMap.get(key).supportingSources.push(r.sourceUrl);
    } else {
      eventMap.set(key, { primarySource: r.sourceUrl, supportingSources: [], result: r });
    }
  }

  const uniqueEvents = [];
  const duplicateEvents = [];
  for (const [eventKey, entry] of eventMap) {
    uniqueEvents.push({ eventKey, ...entry });
    if (entry.supportingSources.length > 0) {
      duplicateEvents.push({ eventKey, sourceCount: entry.supportingSources.length, sources: entry.supportingSources });
    }
  }
  return { uniqueEvents, duplicateEvents, uniqueEventCount: uniqueEvents.length, duplicateEventCount: duplicateEvents.length };
}

function classifyPriceRelevance(result, targetCategory) {
  const excerpt = (result.contentExcerpt || "").toLowerCase();
  const title = (result.title || "").toLowerCase();

  const materialRubber = /\b(rubber|rubber compound|natural rubber|sbr|nbr|neoprene)\b/i;
  const materialPU = /\b(pu|polyurethane|pom|plastic|pvc|modular)\b/i;

  const observedMaterial = materialRubber.test(excerpt + title) ? "rubber"
    : materialPU.test(excerpt + title) ? "pu_pom_plastic" : "unknown";

  const materialMatch = targetCategory.includes("rubber") && observedMaterial === "rubber";
  const constructionMatch = !materialPU.test(excerpt + title);
  const applicationMatch = /\b(heavy.?duty|industrial|mining|quarry|bulk|conveyor)\b/i.test(excerpt + title);

  const comparisonEligible = materialMatch && constructionMatch && (observedMaterial !== "unknown");
  const rejectionReason = !comparisonEligible
    ? (observedMaterial === "pu_pom_plastic" ? "product_category_or_material_mismatch"
      : observedMaterial === "unknown" ? "unknown_material" : "specification_insufficient")
    : null;

  return {
    targetProductCategory: targetCategory,
    observedProductCategory: observedMaterial === "rubber" ? "industrial_rubber_conveyor_belt" : "non_target_material",
    materialMatch,
    constructionMatch,
    applicationMatch,
    specificationComparable: materialMatch,
    unitComparable: /\b(per meter|per metre|\/m|per roll)\b/i.test(excerpt + title),
    comparisonEligible,
    rejectionReason,
  };
}

function checkEventIdentity(result, companyName, officialDomain) {
  const title = (result.title || "").toLowerCase();
  const excerpt = (result.contentExcerpt || "").toLowerCase();
  const domain = (result.sourceDomain || "").toLowerCase();

  // Build company name variants for matching
  const normCompany = companyName.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const companyWords = normCompany.split(/\s+/).filter(w => w.length > 3);
  const shortName = companyWords.slice(0, 2).join(" "); // e.g., "bearings international"

  // Check: does this result actually mention the target company?
  const companyMentioned = title.includes(shortName) || excerpt.includes(shortName) ||
    companyWords.every(w => title.includes(w)) || companyWords.every(w => excerpt.includes(w));

  // Check: is this from the official domain?
  const officialSource = officialDomain && domain.includes(officialDomain.replace(/^www\./, ""));

  // Check: is this about a DIFFERENT company with similar name?
  const conflictingNames = [
    { pattern: /\bRBC Bearings\b/i, issue: "RBC Bearings (US parent, different company)" },
    { pattern: /\bRexnord\b/i, issue: "Rexnord brand news, not Bearings International corporate event" },
    { pattern: /\bRBC\b(?!.*Bearings International)/i, issue: "RBC Bearings Inc investor news, not BI South Africa" },
  ];
  const conflict = conflictingNames.find(c => c.pattern.test(title + " " + excerpt));

  // Determine identity match
  let identityMatch, accepted, rejectionReason;
  if (conflict) {
    identityMatch = "mismatch";
    accepted = false;
    rejectionReason = conflict.issue;
  } else if (officialSource) {
    identityMatch = "exact_domain";
    accepted = true;
    rejectionReason = null;
  } else if (companyMentioned) {
    identityMatch = "company_name_and_country_match";
    accepted = true;
    rejectionReason = null;
  } else if (!companyMentioned && (title.includes("bearing") || title.includes("conveyor"))) {
    identityMatch = "ambiguous";
    accepted = false;
    rejectionReason = "industry_news_without_target_company_evidence";
  } else {
    identityMatch = "mismatch";
    accepted = false;
    rejectionReason = "no_target_company_mention";
  }

  return { identityMatch, acceptedAsCompanySignal: accepted, rejectionReason, companyMentioned, officialSource, conflictName: conflict?.issue || null };
}

function postProcessResults(results, taskType, asOfDate, companyName, officialDomain) {
  const analysis = {
    freshness: { last_90_days: 0, days_91_to_180: 0, older_background: 0, date_unverified: 0, invalid_future_date: 0, items: [] },
    eventDedup: { uniqueEventCount: 0, duplicateEventCount: 0, uniqueEvents: [], duplicateEvents: [] },
    priceRelevance: { formalTargetPriceEvidenceCount: 0, outOfScopePriceReferenceCount: 0, items: [], priceVisibility: "insufficient" },
  };

  const TARGET_CATEGORY = "industrial rubber conveyor belt";

  // ── Freshness bucketing ──
  for (const r of results) {
    const bucket = computeFreshnessBucket(asOfDate, r.publishedAt);
    r.freshnessBucket = bucket;
    if (analysis.freshness[bucket] !== undefined) analysis.freshness[bucket]++;
    analysis.freshness.items.push({ title: (r.title || "").slice(0, 60), sourceUrl: r.sourceUrl, publishedAt: r.publishedAt, freshnessBucket: bucket });
  }

  // ── Event identity gate (for recent_activity task) ──
  analysis.eventIdentity = { accepted: 0, rejected: 0, items: [] };
  if (taskType === "company_recent_activity_research") {
    for (const r of results) {
      const idCheck = checkEventIdentity(r, companyName, officialDomain);
      r.eventIdentity = idCheck;
      if (idCheck.acceptedAsCompanySignal) {
        analysis.eventIdentity.accepted++;
      } else {
        analysis.eventIdentity.rejected++;
      }
      analysis.eventIdentity.items.push({
        title: (r.title || "").slice(0, 60),
        accepted: idCheck.acceptedAsCompanySignal,
        identityMatch: idCheck.identityMatch,
        rejectionReason: idCheck.rejectionReason,
      });
    }
  }

  // ── Event dedup (only for recent_activity task) ──
  if (taskType === "company_recent_activity_research") {
    const dedup = deduplicateEvents(results, companyName);
    analysis.eventDedup.uniqueEventCount = dedup.uniqueEventCount;
    analysis.eventDedup.duplicateEventCount = dedup.duplicateEventCount;
    analysis.eventDedup.uniqueEvents = dedup.uniqueEvents.map(e => ({ eventKey: e.eventKey, primarySource: e.primarySource, supportingSources: e.supportingSources }));
    analysis.eventDedup.duplicateEvents = dedup.duplicateEvents;

    // Enrich results with dedup info
    for (const r of results) {
      const key = generateEventKey(r, companyName);
      const event = dedup.uniqueEvents.find(e => e.eventKey === key);
      if (event) {
        r.eventKey = key;
        r.isDuplicateEvent = event.supportingSources.includes(r.sourceUrl);
        r.primaryEventSource = event.primarySource;
      }
    }
  }

  // ── Price relevance gate ──
  if (taskType === "local_price_research") {
    for (const r of results) {
      const relevance = classifyPriceRelevance(r, TARGET_CATEGORY);
      r.priceRelevance = relevance;
      if (relevance.comparisonEligible) {
        analysis.priceRelevance.formalTargetPriceEvidenceCount++;
      } else {
        analysis.priceRelevance.outOfScopePriceReferenceCount++;
      }
      analysis.priceRelevance.items.push({
        title: (r.title || "").slice(0, 60),
        sourceUrl: r.sourceUrl,
        comparisonEligible: relevance.comparisonEligible,
        rejectionReason: relevance.rejectionReason,
        observedMaterial: relevance.observedProductCategory,
      });
    }
    analysis.priceRelevance.priceVisibility = analysis.priceRelevance.formalTargetPriceEvidenceCount > 0 ? "partial" : "insufficient";
  }

  return analysis;
}

// ═══════════════════════════════════════════════════════════════
// Main
// ═══════════════════════════════════════════════════════════════

async function main() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  const input = Buffer.concat(chunks).toString("utf-8").trim();

  let req;
  try { req = JSON.parse(input); } catch {
    process.stderr.write(JSON.stringify({ error: "invalid_json_input" }));
    process.exit(1);
  }
  if (!req.taskType || !req.company?.companyName) {
    process.stderr.write(JSON.stringify({ error: "missing taskType or company.companyName" }));
    process.exit(1);
  }

  const result = await executeTask(req);
  process.stdout.write(JSON.stringify(result));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    process.stderr.write(JSON.stringify({ error: e.message }));
    process.exit(1);
  });
}
