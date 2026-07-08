#!/usr/bin/env node

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_REVIEW_QUEUE_DIR = "/home/linziyao/.openclaw/review-queue";
const DEFAULT_BACKUP_DIR = path.join(DEFAULT_REVIEW_QUEUE_DIR, "backups");
const DEFAULT_EXPORT_DIR = "/home/linziyao/.openclaw/exports";
const ALLOWED_STATUS_VALUES = new Set([
  "pending_review",
  "reviewed",
  "rejected",
  "needs_more_evidence",
]);
const ALLOWED_MARK_ACTIONS = new Set([
  "reviewed",
  "rejected",
  "needs_more_evidence",
]);
const FORBIDDEN_STATUS_VALUES = new Set([
  "approved_to_crm",
  "apply_to_crm",
  "sent_email",
  "exported_to_edm",
  "campaign_created",
]);
const EXPORT_CSV_HEADERS = [
  "id",
  "createdAt",
  "provider",
  "query",
  "companyName",
  "website",
  "country",
  "industry",
  "score",
  "decision",
  "status",
  "reviewAction",
  "reviewedAt",
  "reviewedBy",
  "notesText",
  "safety_realHttpCalled",
  "safety_databaseWritten",
  "safety_emailSent",
  "safety_snovioWritten",
  "safety_campaignCreated",
  "safety_crmApplied",
];

// ── homepage read-only validation constants ──
const HOMEPAGE_VALIDATION_DEFAULT_TIMEOUT_MS = 8000;
const HOMEPAGE_VALIDATION_DEFAULT_MAX_BYTES = 300000;
const HOMEPAGE_VALIDATION_DEFAULT_MAX_REDIRECTS = 2;
const HOMEPAGE_VALIDATION_MAX_TIMEOUT_MS = 8000;
const HOMEPAGE_VALIDATION_MAX_BYTES = 300000;
const HOMEPAGE_VALIDATION_MAX_REDIRECTS = 2;
const HOMEPAGE_VALIDATION_ALLOWED_CONTENT_TYPES = ["text/html", "text/plain"];
const HOMEPAGE_VALIDATION_DENIED_CONTENT_TYPES = [
  "application/pdf",
  "image/",
  "video/",
  "application/zip",
  "application/octet-stream",
  "application/json",
];
const HOMEPAGE_VALIDATION_DENIED_PATH_KEYWORDS = [
  "/login", "/signin", "/account", "/cart", "/checkout",
  "/admin", "/wp-admin", "/user", "/profile", "/privacy",
  "/terms", "/captcha", "/auth",
  "/contact", "/contact-us", "/about", "/products", "/product", "/services",
];
const HOMEPAGE_VALIDATION_DENIED_DOMAINS = [
  "duckduckgo.com", "google.com", "bing.com", "yahoo.com",
  "linkedin.com", "facebook.com", "instagram.com", "x.com", "twitter.com",
  "tiktok.com", "youtube.com", "whatsapp.com", "telegram.org",
  "alibaba.com", "made-in-china.com", "globalsources.com", "indiamart.com",
  "tradeindia.com", "europages.com",
];
const HOMEPAGE_VALIDATION_DENIED_DOMAIN_PATTERNS = [
  "yellowpages", "yelp", "kompass", "dnb.com", "zoominfo.com", "crunchbase.com",
];
const HOMEPAGE_VALIDATION_PROXY_ENV_ORDER = ["HTTPS_PROXY", "HTTP_PROXY", "ALL_PROXY"];
const HOMEPAGE_SIGNAL_INDUSTRY_KEYWORDS = [
  "mining", "conveyor", "belt", "industrial", "quarry", "cement",
  "materials", "handling", "conveyors", "belting",
];
const HOMEPAGE_SIGNAL_DISTRIBUTOR_KEYWORDS = [
  "supplier", "distributor", "supply", "broker", "trading",
  "wholesale", "export", "import", "supplies",
];
const HOMEPAGE_SIGNAL_MINING_KEYWORDS = [
  "mining", "mine", "quarry", "mineral",
];
const HOMEPAGE_SIGNAL_CONVEYOR_KEYWORDS = [
  "conveyor", "belt", "roller", "idler", "pulley",
];
const HOMEPAGE_VALIDATION_DECISIONS = new Set([
  "homepage_verified_needs_human_review",
  "homepage_inconclusive",
  "homepage_rejected_low_relevance",
]);

// ── outreach preview constants ──
const OUTREACH_PREVIEW_DEFAULT_DIR = "/home/linziyao/.openclaw/outreach-preview";
const OUTREACH_PREVIEW_COLD_EMAIL_CSV_HEADERS = [
  "email", "firstName", "lastName", "companyName", "website", "country",
  "industry", "targetFit", "sourceProvider", "reviewStatus",
  "homepageValidationDecision", "subject", "body", "personalizationReason", "riskNotes",
];

function readString(value, fallback = "") {
  return typeof value === "string" ? value.trim() : fallback;
}

function ensureValue(value, message) {
  if (!readString(value)) {
    throw new Error(message);
  }
  return readString(value);
}

function renderList(items) {
  return items.map((item) => `- ${item}`).join("\n");
}

function jsonBlock(value) {
  return ["```json", JSON.stringify(value, null, 2), "```"].join("\n");
}

function formatCompactDate(date = new Date()) {
  const yyyy = String(date.getFullYear());
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");
  const ss = String(date.getSeconds()).padStart(2, "0");
  return `${yyyy}${mm}${dd}-${hh}${min}${ss}`;
}

function normalizeStatus(value) {
  const status = ensureValue(value, "status is required").toLowerCase();
  if (FORBIDDEN_STATUS_VALUES.has(status)) {
    throw new Error(`forbidden status: ${status}`);
  }
  if (!ALLOWED_STATUS_VALUES.has(status)) {
    throw new Error(`unsupported status: ${status}`);
  }
  return status;
}

function normalizeMarkAction(value) {
  const action = ensureValue(value, "mark action is required").toLowerCase();
  if (FORBIDDEN_STATUS_VALUES.has(action)) {
    throw new Error(`forbidden status: ${action}`);
  }
  if (!ALLOWED_MARK_ACTIONS.has(action)) {
    throw new Error(`unsupported mark action: ${action}`);
  }
  return action;
}

function isSafeForLocalExportOrSummary(item) {
  const flags = item?.safetyFlags || {};
  // Write/send/CRM flags must ALWAYS be false — non-negotiable
  if (flags.databaseWritten !== false) return false;
  if (flags.emailSent !== false) return false;
  if (flags.snovioWritten !== false) return false;
  if (flags.campaignCreated !== false) return false;
  if (flags.crmApplied !== false) return false;

  // public-web-preview read-only: realHttpCalled=true is allowed with extended safeguards
  if (item?.provider === "public-web-preview") {
    if (flags.externalReadOnly !== true) return false;
    if (flags.publicWebOnly !== true) return false;
    if (!(flags.searchResultsOnly === undefined || flags.searchResultsOnly === true)) return false;
    if (!(flags.candidateSitesFetched === undefined || flags.candidateSitesFetched === false)) {
      return false;
    }
    if (flags.noLogin !== true) return false;
    if (flags.noBypass !== true) return false;
    return true;
  }

  // crm-preview / mock / brightdata: realHttpCalled must be false
  return flags.realHttpCalled === false;
}

// ── homepage read-only validation helpers ──

function ensureHomepageValidationEnabled(options = {}) {
  if (String(process.env.OPENCLAW_ENABLE_HOMEPAGE_READONLY_VALIDATION).toLowerCase() !== "true") {
    throw new Error(
      "homepage read-only validation is disabled. Set OPENCLAW_ENABLE_HOMEPAGE_READONLY_VALIDATION=true first."
    );
  }
  if (options.allowHomepageReadonly !== true) {
    throw new Error("homepage read-only validation requires --allow-homepage-readonly.");
  }
}

function parsePositiveInteger(value, fallback, max, label) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  if (parsed > max) {
    throw new Error(`${label || "value"} must be ${max} or less`);
  }
  return parsed;
}

function normalizeHomepageUrl(website) {
  const raw = readString(website);
  if (!raw) throw new Error("website is required for homepage validation");
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`invalid website URL: ${raw}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`website must be http or https: ${raw}`);
  }
  // Normalize to origin (strip path/query/fragment) for safety
  const normalized = `${parsed.protocol}//${parsed.hostname}/`;
  const wasPathStripped = parsed.pathname !== "/" || parsed.search !== "" || parsed.hash !== "";
  return { raw, normalized, hostname: parsed.hostname.toLowerCase(), wasPathStripped };
}

function isDeniedHomepageUrl(url) {
  const normalized = readString(url).toLowerCase();
  let parsed;
  try {
    parsed = new URL(normalized);
  } catch {
    return true; // can't parse → deny
  }
  const hostname = parsed.hostname.toLowerCase();

  // Check denied domains (exact or subdomain)
  if (HOMEPAGE_VALIDATION_DENIED_DOMAINS.some((d) => hostname === d || hostname.endsWith(`.${d}`))) {
    return true;
  }

  // Check denied domain patterns (substring match in hostname)
  if (HOMEPAGE_VALIDATION_DENIED_DOMAIN_PATTERNS.some((p) => hostname.includes(p))) {
    return true;
  }

  // Check denied path keywords
  const pathLower = parsed.pathname.toLowerCase();
  if (HOMEPAGE_VALIDATION_DENIED_PATH_KEYWORDS.some((kw) => pathLower.includes(kw))) {
    return true;
  }

  return false;
}

function resolveHomepageProxyConfig(env = process.env) {
  for (const source of HOMEPAGE_VALIDATION_PROXY_ENV_ORDER) {
    const rawValue = readString(env?.[source]);
    if (!rawValue) continue;
    let normalized;
    try {
      normalized = new URL(rawValue);
    } catch {
      throw new Error(`Invalid ${source} value for homepage validation proxy.`);
    }
    const protocol = normalized.protocol.toLowerCase();
    if (source === "ALL_PROXY" && protocol.startsWith("socks")) {
      throw new Error(
        "SOCKS proxy is not supported for homepage validation. Please set HTTPS_PROXY to an http proxy URL."
      );
    }
    if (protocol !== "http:" && protocol !== "https:") {
      throw new Error(
        `${source} must use an http or https proxy URL for homepage validation.`
      );
    }
    return {
      proxyUrl: normalized.toString(),
      info: {
        enabled: true,
        source,
        protocol: protocol.replace(/:$/, ""),
        host: normalized.hostname,
        port: normalized.port || (protocol === "https:" ? "443" : "80"),
        auth: normalized.username !== "" || normalized.password !== "",
      },
    };
  }
  return {
    proxyUrl: null,
    info: {
      enabled: false,
      source: "none",
      protocol: "",
      host: "",
      port: "",
      auth: false,
    },
  };
}

async function fetchHomepage(url, options = {}) {
  const method = readString(options.method || "GET", "GET").toUpperCase();
  if (method !== "GET") {
    throw new Error("homepage validation allows GET only");
  }

  const maxBytes = parsePositiveInteger(
    options.maxBytes,
    HOMEPAGE_VALIDATION_DEFAULT_MAX_BYTES,
    HOMEPAGE_VALIDATION_MAX_BYTES,
    "max-bytes"
  );
  const timeoutMs = parsePositiveInteger(
    options.timeoutMs,
    HOMEPAGE_VALIDATION_DEFAULT_TIMEOUT_MS,
    HOMEPAGE_VALIDATION_MAX_TIMEOUT_MS,
    "timeout-ms"
  );
  const maxRedirects = parsePositiveInteger(
    options.maxRedirects,
    HOMEPAGE_VALIDATION_DEFAULT_MAX_REDIRECTS,
    HOMEPAGE_VALIDATION_MAX_REDIRECTS,
    "max-redirects"
  );

  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    throw new Error("fetch is not available in this Node runtime");
  }

  const proxyConfig = resolveHomepageProxyConfig(options.proxyEnv || process.env);

  let resolvedFetch = fetchImpl;
  let dispatcher = null;
  if (proxyConfig.proxyUrl && !options.fetchImpl) {
    let undiciModule;
    try {
      undiciModule = await import("undici");
    } catch {
      throw new Error(
        "fetch proxy support requires undici ProxyAgent. Install undici or unset HTTPS_PROXY."
      );
    }
    if (typeof undiciModule?.ProxyAgent !== "function") {
      throw new Error("fetch proxy support requires undici ProxyAgent, but undici is not available.");
    }
    dispatcher = new undiciModule.ProxyAgent(proxyConfig.proxyUrl);
    if (typeof undiciModule?.fetch === "function") {
      resolvedFetch = undiciModule.fetch;
    }
  }

  let currentUrl = url;
  let redirectsRemaining = maxRedirects;
  let redirects = 0;
  const requestedUrl = url;

  while (true) {
    if (isDeniedHomepageUrl(currentUrl)) {
      throw new Error(`homepage validation blocked URL: ${currentUrl}`);
    }

    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timer = controller
      ? setTimeout(() => controller.abort(new Error(`homepage validation timeout after ${timeoutMs}ms`)), timeoutMs)
      : null;

    let response;
    try {
      response = await resolvedFetch(currentUrl, {
        method: "GET",
        redirect: "manual",
        headers: {
          "user-agent": "OpenClaw homepage-validation/0.1",
          "accept": "text/html,text/plain;q=0.9",
        },
        dispatcher,
        signal: controller?.signal,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`homepage validation request failed: ${message}`);
    } finally {
      if (timer) clearTimeout(timer);
    }

    const location =
      (typeof response?.headers?.get === "function" ? response.headers.get("location") : null) ||
      response?.headers?.location;
    if (response.status >= 300 && response.status < 400 && location) {
      if (redirectsRemaining <= 0) {
        throw new Error(`homepage validation blocked redirect chain longer than ${maxRedirects}`);
      }
      currentUrl = new URL(location, currentUrl).toString();
      redirectsRemaining -= 1;
      redirects += 1;
      continue;
    }

    if (!response.ok) {
      throw new Error(`homepage validation request failed with status ${response.status}`);
    }

    const contentType = (() => {
      if (typeof response?.headers?.get === "function") {
        return String(response.headers.get("content-type") || "").toLowerCase();
      }
      return String(response?.headers?.["content-type"] || response?.headers?.["Content-Type"] || "").toLowerCase();
    })();

    // Check allowed content types
    if (!contentType) {
      throw new Error("homepage validation response is missing content-type");
    }
    if (
      HOMEPAGE_VALIDATION_DENIED_CONTENT_TYPES.some((dt) => contentType.startsWith(dt))
    ) {
      throw new Error(`homepage validation blocked content-type: ${contentType}`);
    }
    if (
      !HOMEPAGE_VALIDATION_ALLOWED_CONTENT_TYPES.some((at) => contentType.startsWith(at))
    ) {
      throw new Error(`homepage validation blocked content-type: ${contentType}`);
    }

    // Read body with size limit
    let text;
    if (typeof response.arrayBuffer === "function") {
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.byteLength > maxBytes) {
        throw new Error(`homepage validation blocked response larger than max-bytes=${maxBytes}`);
      }
      text = buffer.toString("utf8");
    } else if (typeof response.text === "function") {
      text = await response.text();
      if (Buffer.byteLength(text, "utf8") > maxBytes) {
        throw new Error(`homepage validation blocked response larger than max-bytes=${maxBytes}`);
      }
    } else {
      throw new Error("homepage validation response body is unreadable");
    }

    return {
      requestedUrl,
      finalUrl: currentUrl,
      status: response.status,
      redirects,
      contentType,
      bytesRead: Buffer.byteLength(text, "utf8"),
      text,
      proxy: proxyConfig.info,
    };
  }
}

// ── homepage signal extraction ──

function stripHtml(value) {
  return String(value || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function textContainsKeyword(text, keyword) {
  const normalized = text.toLowerCase();
  return normalized.includes(keyword.toLowerCase());
}

function extractMatchedKeywords(text, keywords) {
  const normalized = text.toLowerCase();
  return keywords.filter((kw) => normalized.includes(kw.toLowerCase()));
}

function extractHomepageSignals(html, companyName) {
  const text = stripHtml(html);
  const textLower = text.toLowerCase();
  const companyTokens = readString(companyName)
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 3);

  const hasCompanyNameOnPage = companyTokens.length > 0
    ? companyTokens.some((token) => textLower.includes(token))
    : false;

  const hasIndustryKeywords = HOMEPAGE_SIGNAL_INDUSTRY_KEYWORDS.some((kw) =>
    textLower.includes(kw.toLowerCase())
  );
  const hasDistributorKeywords = HOMEPAGE_SIGNAL_DISTRIBUTOR_KEYWORDS.some((kw) =>
    textLower.includes(kw.toLowerCase())
  );
  const hasMiningKeywords = HOMEPAGE_SIGNAL_MINING_KEYWORDS.some((kw) =>
    textLower.includes(kw.toLowerCase())
  );
  const hasConveyorKeywords = HOMEPAGE_SIGNAL_CONVEYOR_KEYWORDS.some((kw) =>
    textLower.includes(kw.toLowerCase())
  );

  // Boolean-only email/phone detection — never extract actual values
  const hasEmailPattern = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(text);
  const hasPhonePattern = /(?:\+?\d{1,3}[-.\s]?)?\(?\d{2,4}\)?[-.\s]?\d{2,4}[-.\s]?\d{3,6}/.test(text);

  // Also detect contact-related text (not a contact page — just text mentions)
  const hasContactKeywordOnlyText = /\bcontact\b|\bcontact us\b|\bget in touch\b/i.test(textLower);

  const matchedIndustry = extractMatchedKeywords(text, HOMEPAGE_SIGNAL_INDUSTRY_KEYWORDS);
  const matchedDistributor = extractMatchedKeywords(text, HOMEPAGE_SIGNAL_DISTRIBUTOR_KEYWORDS);
  const matchedMining = extractMatchedKeywords(text, HOMEPAGE_SIGNAL_MINING_KEYWORDS);
  const matchedConveyor = extractMatchedKeywords(text, HOMEPAGE_SIGNAL_CONVEYOR_KEYWORDS);

  return {
    hasCompanyNameOnPage,
    hasIndustryKeywords,
    hasDistributorKeywords,
    hasMiningKeywords,
    hasConveyorKeywords,
    hasContactKeywordOnlyText,
    hasEmailPattern,
    hasPhonePattern,
    matchedKeywords: {
      industry: matchedIndustry,
      distributor: matchedDistributor,
      mining: matchedMining,
      conveyor: matchedConveyor,
    },
  };
}

function determineValidationDecision(signals) {
  const {
    hasCompanyNameOnPage,
    hasIndustryKeywords,
    hasDistributorKeywords,
    hasMiningKeywords,
    hasConveyorKeywords,
  } = signals;

  // Count industry-related signals
  let relevanceSignals = 0;
  if (hasIndustryKeywords) relevanceSignals += 1;
  if (hasDistributorKeywords) relevanceSignals += 1;
  if (hasMiningKeywords) relevanceSignals += 1;
  if (hasConveyorKeywords) relevanceSignals += 1;

  // Strong: company name on page + at least 2 relevance signals
  if (hasCompanyNameOnPage && relevanceSignals >= 2) {
    return "homepage_verified_needs_human_review";
  }

  // Inconclusive: page accessible but signals insufficient
  if (relevanceSignals >= 1) {
    return "homepage_inconclusive";
  }

  // Low relevance
  return "homepage_rejected_low_relevance";
}

// ── validate-homepage orchestrator ──

export async function validateHomepage(id, options = {}) {
  const itemId = ensureValue(id, "id is required");
  ensureHomepageValidationEnabled(options);

  const reviewQueueDir = readString(options.reviewQueueDir, DEFAULT_REVIEW_QUEUE_DIR);
  const backupDir = readString(options.backupDir, path.join(reviewQueueDir, "backups"));
  const now = options.now instanceof Date ? options.now : new Date();

  // Find item
  const located = await getReviewQueueItemById(itemId, { reviewQueueDir });
  const item = located.item;

  // Provider check: must be public-web-preview
  if (item.provider !== "public-web-preview") {
    throw new Error(
      `homepage validation is only allowed for public-web-preview items. Current provider: ${item.provider || "unknown"}`
    );
  }

  // Normalize homepage URL
  const urlInfo = normalizeHomepageUrl(item.website);

  // Denylist check on normalized URL
  if (isDeniedHomepageUrl(urlInfo.normalized)) {
    throw new Error(`homepage validation blocked: website is on denylist or contains denied path.`);
  }

  // Fetch homepage (single GET)
  const fetchResult = await fetchHomepage(urlInfo.normalized, {
    timeoutMs: options.timeoutMs,
    maxBytes: options.maxBytes,
    maxRedirects: options.maxRedirects,
    fetchImpl: options.fetchImpl,
    proxyEnv: options.proxyEnv || process.env,
  });

  // Extract signals
  const signals = extractHomepageSignals(fetchResult.text, item.companyName);

  // Determine decision
  const validationDecision = determineValidationDecision(signals);

  // Build homepageValidation record
  const homepageValidation = {
    validatedAt: now.toISOString(),
    homepageUrl: urlInfo.raw,
    normalizedHomepageUrl: urlInfo.normalized,
    httpStatus: fetchResult.status,
    contentType: fetchResult.contentType,
    bytesRead: fetchResult.bytesRead,
    redirects: fetchResult.redirects,
    homepageFetched: true,
    contactPageFetched: false,
    candidateSitesFetched: true,
    singleHomepageOnly: true,
    noJsExecution: true,
    noCookies: true,
    signals,
    validationDecision,
    validationNotes: [],
  };

  // Append note
  const noteText = `Homepage read-only validation completed: ${validationDecision}. No contact page fetched, no crawl, no database write, no email.`;

  // Write back to JSONL
  const updatedItems = [...located.items];
  const target = { ...updatedItems[located.index] };
  target.notes = appendNote(target, noteText);
  target.homepageValidation = homepageValidation;
  // Status is NOT changed
  updatedItems[located.index] = target;

  const backupPath = await backupQueueFile(located.filePath, backupDir, now);
  await writeJsonlAtomically(located.filePath, updatedItems);

  return {
    item: target,
    filePath: located.filePath,
    backupPath,
    homepageValidation,
    noteAppended: noteText,
    statusChanged: false,
    proxy: fetchResult.proxy,
    urlInfo,
    fetchStatus: fetchResult.status,
    fetchContentType: fetchResult.contentType,
    fetchBytesRead: fetchResult.bytesRead,
    fetchRedirects: fetchResult.redirects,
    wasPathStripped: urlInfo.wasPathStripped,
  };
}

export function formatHomepageValidationMarkdown(result) {
  const hv = result.homepageValidation || {};
  const signals = hv.signals || {};
  const mk = signals.matchedKeywords || {};

  return [
    "# Homepage Read-only Validation",
    "",
    "## Target",
    renderList([
      `id: ${result.item?.id || ""}`,
      `companyName: ${result.item?.companyName || ""}`,
      `provider: ${result.item?.provider || ""}`,
      `status: ${result.item?.status || ""}`,
      `website: ${hv.homepageUrl || ""}`,
      `normalizedHomepageUrl: ${hv.normalizedHomepageUrl || ""}`,
      result.wasPathStripped ? "warning: original website path was stripped for safety" : null,
    ].filter(Boolean)),
    "",
    "## Fetch",
    renderList([
      `homepageFetched: ${String(hv.homepageFetched === true)}`,
      `contactPageFetched: false`,
      `singleHomepageOnly: true`,
      `candidateSitesFetched: true`,
      `status: ${result.fetchStatus ?? hv.httpStatus ?? ""}`,
      `contentType: ${result.fetchContentType || hv.contentType || ""}`,
      `bytesRead: ${result.fetchBytesRead ?? hv.bytesRead ?? ""}`,
      `redirects: ${result.fetchRedirects ?? hv.redirects ?? ""}`,
    ]),
    "",
    "## Signals",
    renderList([
      `hasCompanyNameOnPage: ${String(signals.hasCompanyNameOnPage === true)}`,
      `hasIndustryKeywords: ${String(signals.hasIndustryKeywords === true)}`,
      `hasDistributorKeywords: ${String(signals.hasDistributorKeywords === true)}`,
      `hasMiningKeywords: ${String(signals.hasMiningKeywords === true)}`,
      `hasConveyorKeywords: ${String(signals.hasConveyorKeywords === true)}`,
      `hasEmailPattern: ${String(signals.hasEmailPattern === true)}`,
      `hasPhonePattern: ${String(signals.hasPhonePattern === true)}`,
    ]),
    "",
    "## Matched Keywords",
    renderList([
      `industry: ${mk.industry?.length ? mk.industry.join(", ") : "none"}`,
      `distributor: ${mk.distributor?.length ? mk.distributor.join(", ") : "none"}`,
      `mining: ${mk.mining?.length ? mk.mining.join(", ") : "none"}`,
      `conveyor: ${mk.conveyor?.length ? mk.conveyor.join(", ") : "none"}`,
    ]),
    "",
    "## Decision",
    renderList([
      `validationDecision: ${hv.validationDecision || ""}`,
      `statusChanged: ${String(result.statusChanged)}`,
      `noteAppended: true`,
    ]),
    "",
    "## Safety",
    renderList([
      "no database write",
      "no email",
      "no CRM apply",
      "no EDM import",
      "no Bright Data call",
      "no contact page fetch",
      "no crawl",
      "no JS execution",
      "no cookies",
    ]),
    "",
    "## Proxy",
    renderList([
      `proxyEnabled: ${String(result.proxy?.enabled === true)}`,
      `proxySource: ${result.proxy?.source || "none"}`,
      `proxyProtocol: ${result.proxy?.protocol || "n/a"}`,
      `proxyHost: ${result.proxy?.host || "n/a"}`,
      `proxyPort: ${result.proxy?.port || "n/a"}`,
      `proxyAuth: ${String(result.proxy?.auth === true)}`,
    ]),
    "",
  ].join("\n");
}

function escapeCsvCell(value) {
  const text = value == null ? "" : String(value);
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, "\"\"")}"`;
  }
  return text;
}

function toCsvRow(values) {
  return values.map((value) => escapeCsvCell(value)).join(",");
}

function buildExportCsvRows(items) {
  const rows = [toCsvRow(EXPORT_CSV_HEADERS)];
  for (const item of items) {
    rows.push(toCsvRow([
      item.id,
      item.createdAt,
      item.provider,
      item.query,
      item.companyName,
      item.website,
      item.country,
      item.industry,
      item.score,
      item.decision,
      item.status,
      item.reviewAction,
      item.reviewedAt,
      item.reviewedBy,
      Array.isArray(item.notes) ? item.notes.join(" | ") : "",
      item.safetyFlags?.realHttpCalled,
      item.safetyFlags?.databaseWritten,
      item.safetyFlags?.emailSent,
      item.safetyFlags?.snovioWritten,
      item.safetyFlags?.campaignCreated,
      item.safetyFlags?.crmApplied,
    ]));
  }
  return rows.join("\n") + "\n";
}

function incrementCounter(map, key) {
  const normalizedKey = readString(key, "unknown");
  map[normalizedKey] = (map[normalizedKey] || 0) + 1;
}

async function listQueueFiles(reviewQueueDir = DEFAULT_REVIEW_QUEUE_DIR) {
  let names = [];
  try {
    names = await fs.readdir(reviewQueueDir);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
      return [];
    }
    throw error;
  }
  return names
    .filter((name) => /^lead-review-queue-\d{8}\.jsonl$/.test(name))
    .map((name) => path.join(reviewQueueDir, name))
    .sort();
}

async function readJsonlFile(filePath) {
  const content = await fs.readFile(filePath, "utf8");
  const lines = content.split("\n").filter((line) => line.trim().length > 0);
  return lines.map((line, index) => {
    try {
      return JSON.parse(line);
    } catch {
      throw new Error(`invalid JSONL in ${filePath} at line ${index + 1}`);
    }
  });
}

async function readAllReviewQueueItems(reviewQueueDir = DEFAULT_REVIEW_QUEUE_DIR) {
  const files = await listQueueFiles(reviewQueueDir);
  const groups = [];
  for (const filePath of files) {
    const items = await readJsonlFile(filePath);
    groups.push({ filePath, items });
  }
  return groups;
}

export async function listReviewQueueItems(options = {}) {
  const reviewQueueDir = readString(options.reviewQueueDir, DEFAULT_REVIEW_QUEUE_DIR);
  const statusFilter = options.status ? normalizeStatus(options.status) : null;
  const groups = await readAllReviewQueueItems(reviewQueueDir);
  const items = groups.flatMap((group) => group.items);
  return statusFilter ? items.filter((item) => item.status === statusFilter) : items;
}

export async function summarizeReviewQueue(options = {}) {
  const reviewQueueDir = readString(options.reviewQueueDir, DEFAULT_REVIEW_QUEUE_DIR);
  const items = await listReviewQueueItems({ reviewQueueDir });
  const summary = {
    total: items.length,
    pending_review: 0,
    reviewed: 0,
    rejected: 0,
    needs_more_evidence: 0,
    exportableReviewed: 0,
    exportableNeedsMoreEvidence: 0,
    skippedUnsafeCount: 0,
    providers: {},
    countries: {},
    todayAdded: 0,
  };
  const todayPrefix = options.now instanceof Date ? options.now.toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);

  for (const item of items) {
    if (ALLOWED_STATUS_VALUES.has(item.status)) {
      summary[item.status] += 1;
    }
    incrementCounter(summary.providers, item.provider);
    incrementCounter(summary.countries, item.country);
    if (readString(item.createdAt).startsWith(todayPrefix)) {
      summary.todayAdded += 1;
    }

    if (!isSafeForLocalExportOrSummary(item)) {
      summary.skippedUnsafeCount += 1;
      continue;
    }
    if (item.status === "reviewed") {
      summary.exportableReviewed += 1;
    }
    if (item.status === "needs_more_evidence") {
      summary.exportableNeedsMoreEvidence += 1;
    }
  }

  return summary;
}

export function formatReviewQueueSummaryMarkdown(summary) {
  const providerLines = Object.keys(summary.providers).length > 0
    ? Object.entries(summary.providers).sort((a, b) => a[0].localeCompare(b[0])).map(([key, value]) => `${key}: ${value}`)
    : ["none: 0"];
  const countryLines = Object.keys(summary.countries).length > 0
    ? Object.entries(summary.countries).sort((a, b) => a[0].localeCompare(b[0])).map(([key, value]) => `${key}: ${value}`)
    : ["none: 0"];

  return [
    "# Lead Review Queue Summary",
    "",
    "## Status Counts",
    renderList([
      `total: ${summary.total}`,
      `pending_review: ${summary.pending_review}`,
      `reviewed: ${summary.reviewed}`,
      `rejected: ${summary.rejected}`,
      `needs_more_evidence: ${summary.needs_more_evidence}`,
      `todayAdded: ${summary.todayAdded}`,
    ]),
    "",
    "## Exportable",
    renderList([
      `reviewed: ${summary.exportableReviewed}`,
      `needs_more_evidence: ${summary.exportableNeedsMoreEvidence}`,
      `skippedUnsafeCount: ${summary.skippedUnsafeCount}`,
    ]),
    "",
    "## Providers",
    renderList(providerLines),
    "",
    "## Countries",
    renderList(countryLines),
    "",
    "## Safety",
    renderList([
      "no database write",
      "no email",
      "no CRM apply",
      "no EDM import",
      "no Bright Data call",
      "no external search",
    ]),
    "",
  ].join("\n");
}

export function formatReviewQueueListMarkdown(items) {
  const rows = Array.isArray(items) ? items : [];
  if (rows.length === 0) {
    return "| id | companyName | country | industry | score | decision | status | website |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n| none | none | none | none | none | none | none | none |";
  }
  const header = "| id | companyName | country | industry | score | decision | status | website |";
  const divider = "| --- | --- | --- | --- | --- | --- | --- | --- |";
  const body = rows.map((item) => [
    item.id || "",
    item.companyName || "",
    item.country || "",
    item.industry || "",
    String(item.score ?? ""),
    item.decision || "",
    item.status || "",
    item.website || "",
  ].map((value) => String(value).replace(/\|/g, "\\|")).join(" | "));
  return [header, divider, ...body.map((row) => `| ${row} |`)].join("\n");
}

export async function getReviewQueueItemById(id, options = {}) {
  const itemId = ensureValue(id, "id is required");
  const reviewQueueDir = readString(options.reviewQueueDir, DEFAULT_REVIEW_QUEUE_DIR);
  const groups = await readAllReviewQueueItems(reviewQueueDir);
  for (const group of groups) {
    const index = group.items.findIndex((item) => item.id === itemId);
    if (index >= 0) {
      return {
        filePath: group.filePath,
        items: group.items,
        item: group.items[index],
        index,
      };
    }
  }
  throw new Error(`review item not found: ${itemId}`);
}

export function formatReviewQueueItemMarkdown(item) {
  const hv = item.homepageValidation;
  const hasHv = hv && typeof hv === "object";

  const lines = [
    "# Lead Review Item",
    "",
    "## Basic Info",
    renderList([
      `id: ${item.id || ""}`,
      `provider: ${item.provider || ""}`,
      `query: ${item.query || ""}`,
      `companyName: ${item.companyName || ""}`,
      `website: ${item.website || ""}`,
      `country: ${item.country || ""}`,
      `industry: ${item.industry || ""}`,
      `score: ${String(item.score ?? "")}`,
      `decision: ${item.decision || ""}`,
      `source: ${item.source || ""}`,
      `createdAt: ${item.createdAt || ""}`,
    ]),
    "",
    "## Evidence",
    renderList([
      `evidenceCount: ${String(item.evidenceCount ?? 0)}`,
      "storedEvidence: not persisted in review queue JSONL; verify manually from the original dry-run report if needed.",
    ]),
    "",
  ];

  // ── Homepage Validation section ──
  if (hasHv) {
    lines.push(
      "## Homepage Validation",
      renderList([
        `performed: true`,
        `validatedAt: ${hv.validatedAt || ""}`,
        `homepageUrl: ${hv.homepageUrl || ""}`,
        `normalizedHomepageUrl: ${hv.normalizedHomepageUrl || ""}`,
        `httpStatus: ${hv.httpStatus ?? ""}`,
        `contentType: ${hv.contentType || ""}`,
        `bytesRead: ${hv.bytesRead ?? ""}`,
        `redirects: ${hv.redirects ?? ""}`,
        `homepageFetched: ${String(hv.homepageFetched === true)}`,
        `contactPageFetched: ${String(hv.contactPageFetched === true)}`,
        `singleHomepageOnly: ${String(hv.singleHomepageOnly === true)}`,
        `validationDecision: ${hv.validationDecision || ""}`,
      ]),
      "",
    );

    const signals = hv.signals || {};
    lines.push(
      "## Homepage Signals",
      renderList([
        `hasCompanyNameOnPage: ${String(signals.hasCompanyNameOnPage === true)}`,
        `hasIndustryKeywords: ${String(signals.hasIndustryKeywords === true)}`,
        `hasDistributorKeywords: ${String(signals.hasDistributorKeywords === true)}`,
        `hasMiningKeywords: ${String(signals.hasMiningKeywords === true)}`,
        `hasConveyorKeywords: ${String(signals.hasConveyorKeywords === true)}`,
        `hasContactKeywordOnlyText: ${String(signals.hasContactKeywordOnlyText === true)}`,
        `hasEmailPattern: ${String(signals.hasEmailPattern === true)}`,
        `hasPhonePattern: ${String(signals.hasPhonePattern === true)}`,
      ]),
      "",
    );

    const mk = signals.matchedKeywords || {};
    lines.push(
      "## Matched Homepage Keywords",
      renderList([
        `industry: ${Array.isArray(mk.industry) && mk.industry.length > 0 ? mk.industry.join(", ") : "none"}`,
        `distributor: ${Array.isArray(mk.distributor) && mk.distributor.length > 0 ? mk.distributor.join(", ") : "none"}`,
        `mining: ${Array.isArray(mk.mining) && mk.mining.length > 0 ? mk.mining.join(", ") : "none"}`,
        `conveyor: ${Array.isArray(mk.conveyor) && mk.conveyor.length > 0 ? mk.conveyor.join(", ") : "none"}`,
      ]),
      "",
    );
  } else {
    lines.push(
      "## Homepage Validation",
      renderList([
        "performed: false",
        "note: Homepage read-only validation has not been performed for this item.",
      ]),
      "",
    );
  }

  lines.push(
    "## Safety Flags",
    jsonBlock(item.safetyFlags || {}),
    "",
    "## Notes",
    Array.isArray(item.notes) && item.notes.length > 0 ? renderList(item.notes) : "- none",
    "",
    "## Review Status",
    renderList([
      `status: ${item.status || ""}`,
      `reviewAction: ${item.reviewAction ?? "null"}`,
      `reviewedAt: ${item.reviewedAt ?? "null"}`,
      `reviewedBy: ${item.reviewedBy ?? "null"}`,
    ]),
    "",
  );

  return lines.join("\n");
}

// ── outreach preview ──

function deriveOutreachAngle(item) {
  const tf = readString(item.targetFit);
  const hvDecision = readString(item?.homepageValidation?.validationDecision);
  const signals = item?.homepageValidation?.signals || {};

  if (tf === "potential_distributor" && hvDecision === "homepage_verified_needs_human_review") {
    return "supply partnership";
  }
  if (tf === "potential_distributor") {
    return "initial introduction - possible distributor";
  }
  if (tf === "potential_end_user") {
    return "direct supply introduction";
  }
  if (signals.hasDistributorKeywords === true) {
    return "distribution partnership introduction";
  }
  if (signals.hasMiningKeywords === true || signals.hasConveyorKeywords === true) {
    return "mining and conveyor industry introduction";
  }
  return "general industrial supply introduction";
}

function derivePersonalizationReason(item) {
  const tf = readString(item.targetFit);
  const hvDecision = readString(item?.homepageValidation?.validationDecision);
  const reasons = [];

  if (tf === "potential_distributor") reasons.push("classified as potential distributor");
  if (item?.homepageValidation?.homepageFetched === true) {
    reasons.push("homepage reviewed with industry keywords confirmed");
  }
  if (hvDecision === "homepage_verified_needs_human_review") {
    reasons.push("homepage verification passed");
  }
  if (readString(item.country)) reasons.push(`target market: ${item.country}`);
  if (readString(item.industry)) reasons.push(`industry: ${item.industry}`);

  return reasons.length > 0 ? reasons.join("; ") : "identified via public search results";
}

function buildDraftSubject(item) {
  const company = readString(item.companyName, "your company");
  const options = [
    "Conveyor belt supply support for mining material handling",
    "Conveyor belt and component supply — mining industry",
    "Rubber conveyor belt and roller supply for mining operations",
    "Conveyor component supply — introduction",
  ];
  return options[0];
}

function buildDraftBody(item) {
  const company = readString(item.companyName);
  const country = readString(item.country);
  const tf = readString(item.targetFit);
  const hasMining = item?.homepageValidation?.signals?.hasMiningKeywords === true;
  const hasConveyor = item?.homepageValidation?.signals?.hasConveyorKeywords === true;
  const hasDistributor = item?.homepageValidation?.signals?.hasDistributorKeywords === true;

  let angleLine = "";
  if (hasDistributor || tf === "potential_distributor") {
    angleLine = "Your company appears to be involved in industrial supply, and conveyor belt components may be relevant to your product range or customer projects.";
  } else if (hasMining || hasConveyor) {
    angleLine = "Your company appears to be active in the mining or material handling sector, where conveyor belt components are essential.";
  } else {
    angleLine = "I am reaching out as your company may have interest in conveyor belt components for industrial or mining applications.";
  }

  return [
    "Hello,",
    "",
    angleLine,
    "",
    "We are a China-based supplier of rubber conveyor belts, rollers, pulleys, and conveyor components for mining and bulk material handling applications. We support OEM specifications, factory documents, and quotation preparation.",
    "",
    "Would it be useful if I sent a short product range and specification sheet for your review?",
    "",
    "Best regards,",
    "Linziyao",
  ].join("\n");
}

function buildDraftCta() {
  return "Would product specifications be useful? I can send a short overview.";
}

function deriveRiskNotes(item) {
  const notes = [];
  if (readString(item?.homepageValidation?.validationDecision) === "homepage_inconclusive") {
    notes.push("homepage validation was inconclusive — verify manually before sending");
  }
  if (readString(item?.homepageValidation?.validationDecision) === "homepage_rejected_low_relevance") {
    notes.push("homepage validation showed low relevance — reconsider before outreach");
  }
  if (!item?.homepageValidation) {
    notes.push("no homepage validation performed — do manual review before sending");
  }
  if (item?.homepageValidation?.signals?.hasEmailPattern === false && item?.homepageValidation?.signals?.hasContactKeywordOnlyText === false) {
    notes.push("no email or contact pattern detected on homepage");
  }
  return notes;
}

function buildOutreachDraftEntry(item, options = {}) {
  const now = options.now instanceof Date ? options.now : new Date();

  return {
    id: item.id,
    companyName: readString(item.companyName),
    website: readString(item.website),
    country: readString(item.country),
    industry: readString(item.industry),
    targetFit: readString(item.targetFit),
    score: typeof item.score === "number" ? item.score : null,
    homepageValidationDecision: readString(item?.homepageValidation?.validationDecision),
    personalizationReason: derivePersonalizationReason(item),
    recommendedAngle: deriveOutreachAngle(item),
    subject: buildDraftSubject(item),
    body: buildDraftBody(item),
    cta: buildDraftCta(),
    riskNotes: deriveRiskNotes(item),
    sendMode: "preview",
    mailboxProvider: readString(options.mailboxProvider, "zoho"),
    coldEmailTool: readString(options.coldEmailTool, "generic"),
    createdAt: now.toISOString(),
    safety: {
      emailSent: false,
      crmApplied: false,
      edmImported: false,
      campaignCreated: false,
      brightDataCalled: false,
      snovioCalled: false,
    },
  };
}

function buildColdEmailCsvRow(item) {
  const draft = item._outreachDraft || {};
  return [
    "", // email — empty, never fabricate
    "", // firstName — empty
    "", // lastName — empty
    readString(item.companyName),
    readString(item.website),
    readString(item.country),
    readString(item.industry),
    readString(item.targetFit),
    readString(item.provider, "public-web-preview"),
    readString(item.status),
    readString(item?.homepageValidation?.validationDecision),
    readString(draft.subject),
    readString(draft.body).replace(/\n/g, " | "),
    readString(draft.personalizationReason),
    (draft.riskNotes || []).join("; "),
  ];
}

function buildCrmApplyPreviewEntry(item) {
  return {
    crmAction: "preview_only",
    companyName: readString(item.companyName),
    website: readString(item.website),
    country: readString(item.country),
    industry: readString(item.industry),
    leadSource: "openclaw-public-web-preview",
    reviewStatus: readString(item.status),
    targetFit: readString(item.targetFit),
    score: typeof item.score === "number" ? item.score : null,
    homepageValidationDecision: readString(item?.homepageValidation?.validationDecision),
    outreachStatus: "draft_preview_created",
    mailboxProvider: "zoho",
    coldEmailTool: "generic",
    crmApplied: false,
  };
}

// ── outreach eligibility filtering ──

function getItemProvider(item) {
  return readString(item?.provider) || readString(item?.sourceProvider) || "";
}

function getHomepageValidationDecision(item) {
  return readString(item?.homepageValidation?.validationDecision)
    || readString(item?.homepageValidationDecision)
    || "";
}

function isMockOrExampleWebsite(website) {
  const normalized = readString(website).toLowerCase();
  if (!normalized) return false;
  const mockPatterns = [
    ".mock.internal", ".example", "example.com", "example.org",
    "example.net", "localhost", "127.0.0.1",
  ];
  return mockPatterns.some((p) => normalized.includes(p));
}

function isMockOrExampleCompany(companyName) {
  const normalized = readString(companyName).toLowerCase();
  if (!normalized) return false;
  const mockNames = ["acme", "test", "demo", "mock", "example", "sample"];
  return mockNames.some((name) => normalized.includes(name));
}

function isPreviewOrMockProvider(provider) {
  const normalized = readString(provider).toLowerCase();
  if (!normalized) return false;
  if (normalized === "crm-preview") return true;
  if (normalized.includes("mock")) return true;
  if (normalized.includes("test")) return true;
  if (normalized.includes("demo")) return true;
  return false;
}

function isEligiblePublicWebPreviewProvider(provider) {
  return readString(provider).toLowerCase() === "public-web-preview";
}

function buildOutreachEligibility(item, options = {}) {
  const reasons = [];
  const provider = getItemProvider(item);
  const hvDecision = getHomepageValidationDecision(item);
  const score = typeof item.score === "number" ? item.score : null;
  const website = readString(item.website);

  // Provider filter
  if (options.provider) {
    const requireProvider = readString(options.provider).toLowerCase();
    if (requireProvider === "public-web-preview") {
      if (!isEligiblePublicWebPreviewProvider(provider)) {
        reasons.push("provider_mismatch");
      }
    } else if (provider !== requireProvider) {
      reasons.push("provider_mismatch");
    }
  }

  // Exclude preview/mock providers
  if (options.excludePreviewProviders) {
    if (isPreviewOrMockProvider(provider)) {
      if (provider === "crm-preview") {
        reasons.push("crm_preview_provider");
      } else {
        reasons.push("mock_provider");
      }
    }
  }

  // Exclude mock websites and companies
  if (options.excludeMock) {
    if (isMockOrExampleWebsite(website)) {
      reasons.push("mock_or_example_website");
    }
    if (isMockOrExampleCompany(item.companyName)) {
      reasons.push("mock_or_example_company");
    }
  }

  // Require homepage verified
  if (options.requireHomepageVerified) {
    if (!hvDecision) {
      reasons.push("missing_homepage_validation");
    } else if (hvDecision === "homepage_inconclusive") {
      reasons.push("homepage_inconclusive");
    } else if (hvDecision === "homepage_rejected_low_relevance") {
      reasons.push("homepage_rejected");
    } else if (hvDecision !== "homepage_verified_needs_human_review") {
      reasons.push("homepage_not_verified");
    }
  }

  // Score filter
  if (typeof options.minScore === "number" && options.minScore > 0) {
    if (score === null) {
      reasons.push("missing_score");
    } else if (score < options.minScore) {
      reasons.push("score_below_minimum");
    }
  }

  // Unsafe flags
  if (!isSafeForLocalExportOrSummary(item)) {
    reasons.push("unsafe_flags");
  }

  return {
    eligible: reasons.length === 0,
    reasons,
    provider,
    score,
    homepageValidationDecision: hvDecision,
    includedForOutreachPreview: reasons.length === 0,
  };
}

function splitEligibleAndExcluded(items, options) {
  const eligible = [];
  const excluded = [];

  for (const item of items) {
    const eligibility = buildOutreachEligibility(item, options);
    item._eligibility = eligibility;
    if (eligibility.eligible) {
      eligible.push(item);
    } else {
      excluded.push(item);
    }
  }

  return { eligible, excluded };
}

// ── outreach-preview orchestrator ──

export async function generateOutreachPreview(options = {}) {
  const reviewQueueDir = readString(options.reviewQueueDir, DEFAULT_REVIEW_QUEUE_DIR);
  const outDir = readString(options.outDir) || OUTREACH_PREVIEW_DEFAULT_DIR;
  const statusFilter = normalizeStatus(options.status || "reviewed");
  const campaignName = readString(options.campaignName, "Outreach Campaign");
  const mailboxProvider = readString(options.mailboxProvider, "zoho");
  const coldEmailTool = readString(options.coldEmailTool, "generic");
  const reviewedBy = readString(options.reviewedBy);
  const includeExcludedReport = options.includeExcludedReport === true;
  const hasStrictFilters = !!(options.provider || options.requireHomepageVerified || options.excludePreviewProviders || options.excludeMock || (typeof options.minScore === "number" && options.minScore > 0));
  const now = options.now instanceof Date ? options.now : new Date();
  const timestamp = formatCompactDate(now);

  // Read items
  const items = await listReviewQueueItems({ reviewQueueDir, status: statusFilter });

  // Safety check
  const safeItems = items.filter((item) => isSafeForLocalExportOrSummary(item));
  const skippedUnsafeCount = items.length - safeItems.length;

  // Apply eligibility filtering
  const eligibilityOptions = {
    provider: options.provider,
    requireHomepageVerified: options.requireHomepageVerified,
    excludePreviewProviders: options.excludePreviewProviders,
    excludeMock: options.excludeMock,
    minScore: typeof options.minScore === "number" ? options.minScore : undefined,
  };
  const { eligible, excluded } = splitEligibleAndExcluded(safeItems, eligibilityOptions);

  // Exclusion reason breakdown
  const excludedReasonCounts = {};
  for (const item of excluded) {
    const reasons = item._eligibility?.reasons || [];
    for (const r of reasons) {
      excludedReasonCounts[r] = (excludedReasonCounts[r] || 0) + 1;
    }
  }

  // Generate drafts for eligible items only
  const drafts = eligible.map((item) => {
    const draft = buildOutreachDraftEntry(item, {
      now,
      mailboxProvider,
      coldEmailTool,
    });
    draft.outreachEligibility = "eligible";
    draft.includedForOutreachPreview = true;
    draft.exclusionReasons = [];
    item._outreachDraft = draft;
    return draft;
  });

  // Build excluded entries for report
  const excludedEntries = excluded.map((item) => ({
    id: item.id,
    companyName: readString(item.companyName),
    website: readString(item.website),
    provider: getItemProvider(item),
    homepageValidationDecision: getHomepageValidationDecision(item),
    score: typeof item.score === "number" ? item.score : null,
    outreachEligibility: "excluded",
    includedForOutreachPreview: false,
    exclusionReasons: item._eligibility?.reasons || [],
  }));

  // Create output directory
  const sessionDir = path.join(outDir, timestamp);
  await fs.mkdir(sessionDir, { recursive: true });

  // 1. outreach-preview.jsonl (eligible only)
  const jsonlPath = path.join(sessionDir, "outreach-preview.jsonl");
  const jsonlContent = drafts.map((d) => JSON.stringify(d)).join("\n") + "\n";
  await fs.writeFile(jsonlPath, jsonlContent, "utf8");

  // 2. outreach-preview.md
  const mdPath = path.join(sessionDir, "outreach-preview.md");
  const mdLines = [
    "# Outreach Preview",
    "",
    "## Summary",
    renderList([
      `status filter: ${statusFilter}`,
      `total reviewed: ${safeItems.length}`,
      `eligible for outreach: ${eligible.length}`,
      `excluded: ${excluded.length}`,
      `skipped unsafe: ${skippedUnsafeCount}`,
      `sendMode: preview`,
      `mailboxProvider: ${mailboxProvider}`,
      `coldEmailTool: ${coldEmailTool}`,
      `campaignName: ${campaignName}`,
      `reviewedBy: ${reviewedBy || "n/a"}`,
      `strictFiltersApplied: ${String(hasStrictFilters)}`,
      `emailSent: false`,
      `crmApplied: false`,
    ]),
    "",
  ];

  if (!hasStrictFilters) {
    mdLines.push(
      "> ⚠️ **WARNING: No strict eligibility filters applied.** This preview may include crm-preview/mock/unverified leads. Do not use this CSV for real outreach. For Zoho preparation, run with: `--provider public-web-preview --require-homepage-verified --exclude-preview-providers --exclude-mock --min-score 60`",
      "",
    );
  }

  // Eligible leads
  if (eligible.length > 0) {
    mdLines.push("## Eligible Leads", "");
    for (let i = 0; i < eligible.length; i += 1) {
      const item = eligible[i];
      const draft = drafts[i];
      mdLines.push(
        `### Lead ${i + 1}: ${item.companyName || "Unknown"}`,
        renderList([
          `website: ${item.website || "n/a"}`,
          `country: ${item.country || "n/a"}`,
          `industry: ${item.industry || "n/a"}`,
          `targetFit: ${item.targetFit || "unknown"}`,
          `score: ${String(item.score ?? "n/a")}`,
          `homepageValidation: ${draft.homepageValidationDecision || "not performed"}`,
          `recommendedAngle: ${draft.recommendedAngle}`,
          `riskNotes: ${draft.riskNotes.length > 0 ? draft.riskNotes.join("; ") : "none"}`,
        ]),
        "",
        "#### Subject",
        draft.subject,
        "",
        "#### Body",
        draft.body,
        "",
        "#### CTA",
        draft.cta || "n/a",
        "",
      );
    }
  } else {
    mdLines.push("## Eligible Leads", "", "No eligible leads found with current filters.", "");
  }

  // Excluded leads
  if (excluded.length > 0) {
    mdLines.push(
      "## Excluded Leads",
      "",
      "> Excluded leads are **not** included in cold-email-import-preview.csv and should **not** be used for Zoho/cold email sending.",
      "",
    );
    for (const entry of excludedEntries) {
      mdLines.push(
        `- **${entry.companyName || "Unknown"}** (${entry.website || "n/a"})`,
        `  reasons: ${entry.exclusionReasons.join(", ") || "none"}`,
        `  provider: ${entry.provider}, hvDecision: ${entry.homepageValidationDecision || "none"}, score: ${entry.score ?? "n/a"}`,
        "",
      );
    }
  }
  await fs.writeFile(mdPath, mdLines.join("\n"), "utf8");

  // 3. cold-email-import-preview.csv (eligible only)
  const csvPath = path.join(sessionDir, "cold-email-import-preview.csv");
  const csvHeader = OUTREACH_PREVIEW_COLD_EMAIL_CSV_HEADERS.join(",");
  const csvRows = eligible.map((item) => {
    const cells = buildColdEmailCsvRow(item);
    return cells.map((cell) => {
      const text = String(cell ?? "");
      return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, "\"\"")}"` : text;
    }).join(",");
  });
  await fs.writeFile(csvPath, [csvHeader, ...csvRows].join("\n") + "\n", "utf8");

  // 4. crm-apply-preview.jsonl (eligible only)
  const crmPath = path.join(sessionDir, "crm-apply-preview.jsonl");
  const crmEntries = eligible.map((item) => buildCrmApplyPreviewEntry(item));
  const crmContent = crmEntries.map((e) => JSON.stringify(e)).join("\n") + "\n";
  await fs.writeFile(crmPath, crmContent, "utf8");

  // 5. pre-zoho-readiness-report.md
  const summary = await summarizeReviewQueue({ reviewQueueDir, now });
  const readinessPath = path.join(sessionDir, "pre-zoho-readiness-report.md");
  const readinessLines = [
    "# Pre-Zoho Readiness Report",
    "",
    "## Review Queue Summary",
    renderList([
      `reviewed leads: ${summary.reviewed}`,
      `needs_more_evidence: ${summary.needs_more_evidence}`,
      `pending_review: ${summary.pending_review}`,
      `rejected: ${summary.rejected}`,
      `skippedUnsafeCount: ${summary.skippedUnsafeCount}`,
    ]),
    "",
    "## Outreach Eligibility",
    renderList([
      `total reviewed: ${safeItems.length}`,
      `eligible for Zoho preparation: ${eligible.length}`,
      `excluded: ${excluded.length}`,
      `excluded crm-preview/mock: ${(excludedReasonCounts.crm_preview_provider || 0) + (excludedReasonCounts.mock_provider || 0)}`,
      `excluded missing homepage validation: ${excludedReasonCounts.missing_homepage_validation || 0}`,
      `excluded homepage inconclusive: ${excludedReasonCounts.homepage_inconclusive || 0}`,
      `excluded homepage rejected: ${excludedReasonCounts.homepage_rejected || 0}`,
      `excluded low score: ${excludedReasonCounts.score_below_minimum || 0}`,
      `excluded provider mismatch: ${excludedReasonCounts.provider_mismatch || 0}`,
      `excluded missing score: ${excludedReasonCounts.missing_score || 0}`,
      `excluded mock/example website: ${excludedReasonCounts.mock_or_example_website || 0}`,
      `cold-email-import-preview.csv contains eligible leads only: ${String(eligible.length === drafts.length)}`,
    ]),
    "",
  ];

  if (!hasStrictFilters) {
    readinessLines.push(
      "> ⚠️ **No strict eligibility filters applied.** crm-preview/mock/example leads may be included. Do not use for real outreach. Run with: `--provider public-web-preview --require-homepage-verified --exclude-preview-providers --exclude-mock --min-score 60`",
      "",
    );
  }

  readinessLines.push(
    "## Outreach Preview Files Generated",
    renderList([
      `outreach-preview.jsonl: ${drafts.length} eligible drafts`,
      `outreach-preview.md: generated`,
      `cold-email-import-preview.csv: ${eligible.length} eligible rows`,
      `crm-apply-preview.jsonl: ${eligible.length} eligible entries`,
      `pre-zoho-readiness-report.md: this file`,
      includeExcludedReport ? `excluded-leads.jsonl: ${excludedEntries.length} excluded entries` : null,
    ].filter(Boolean)),
    "",
    "## Important Warnings",
    renderList([
      "crm-preview/mock/example leads are not safe for real outreach.",
      "leads without homepage_verified_needs_human_review should not be used for Zoho sending yet.",
      "email column remains empty until recipient emails are manually researched or discovered in a separate approved workflow.",
    ]),
    "",
    "## Connection Status",
    renderList([
      "Zoho Mail: NOT CONNECTED",
      "SMTP: NOT USED",
      "IMAP: NOT USED",
      "Cold Email System: NOT CONNECTED",
      "CRM: NOT CONNECTED",
    ]),
    "",
    "## Email Status",
    renderList([
      "emailSent: false",
      "emails in this preview: DRAFT ONLY — never sent",
    ]),
    "",
    "## Domain & DNS",
    renderList([
      "domain verification: NOT PERFORMED",
      "SPF: PENDING",
      "DKIM: PENDING",
      "DMARC: PENDING",
    ]),
    "",
    "## Next Steps (Afternoon Zoho Setup)",
    renderList([
      "1. Register Zoho Mail account",
      "2. Verify domain ownership",
      "3. Configure SPF / DKIM / DMARC DNS records",
      "4. Create mailbox(es) for outreach",
      "5. Import cold-email-import-preview.csv into cold email tool",
      "6. Add recipient email addresses (manually research or use contact discovery later)",
      "7. Review each draft before sending",
      "8. Send first test email to yourself",
      "9. Begin low-volume warm-up sending",
      "10. Monitor bounce rate and spam score",
    ]),
    "",
  );
  await fs.writeFile(readinessPath, readinessLines.join("\n"), "utf8");

  // 6. excluded-leads.jsonl (if --include-excluded-report)
  if (includeExcludedReport && excludedEntries.length > 0) {
    const excludedPath = path.join(sessionDir, "excluded-leads.jsonl");
    const excludedContent = excludedEntries.map((e) => JSON.stringify(e)).join("\n") + "\n";
    await fs.writeFile(excludedPath, excludedContent, "utf8");
  }

  return {
    statusFilter,
    totalReviewed: safeItems.length,
    totalLeads: eligible.length,
    excludedCount: excluded.length,
    skippedUnsafe: skippedUnsafeCount,
    sendMode: "preview",
    mailboxProvider,
    coldEmailTool,
    campaignName,
    reviewedBy,
    hasStrictFilters,
    sessionDir,
    eligibleItems: eligible,
    excludedEntries,
    excludedReasonCounts,
    files: {
      draftJsonl: jsonlPath,
      draftMarkdown: mdPath,
      coldEmailCsv: csvPath,
      crmApplyPreview: crmPath,
      readinessReport: readinessPath,
    },
    emailSent: false,
    crmApplied: false,
    edmImported: false,
    campaignCreated: false,
    brightDataCalled: false,
    snovioCalled: false,
  };
}

export function formatOutreachPreviewMarkdown(result) {
  const lines = [
    "# Outreach Preview",
    "",
    "## Execution",
    renderList([
      `statusFilter: ${result.statusFilter}`,
      `totalReviewed: ${result.totalReviewed ?? result.totalLeads}`,
      `eligibleLeads: ${result.totalLeads}`,
      `excludedCount: ${result.excludedCount ?? 0}`,
      `skippedUnsafe: ${result.skippedUnsafe ?? 0}`,
      `strictFiltersApplied: ${String(result.hasStrictFilters === true)}`,
      `sendMode: ${result.sendMode}`,
      `mailboxProvider: ${result.mailboxProvider}`,
      `coldEmailTool: ${result.coldEmailTool}`,
      `campaignName: ${result.campaignName}`,
    ]),
    "",
  ];

  if (!result.hasStrictFilters) {
    lines.push(
      "> ⚠️ **No strict eligibility filters applied.** Do not use for real outreach. Run with: `--provider public-web-preview --require-homepage-verified --exclude-preview-providers --exclude-mock --min-score 60`",
      "",
    );
  }

  if (result.excludedCount > 0) {
    lines.push(
      "## Excluded Breakdown",
    );
    if (result.excludedReasonCounts) {
      for (const [reason, count] of Object.entries(result.excludedReasonCounts).sort()) {
        lines.push(`- ${reason}: ${count}`);
      }
    }
    lines.push("");
  }

  lines.push(
    "## Files Generated",
    renderList([
      `outreach-preview.jsonl: ${result.sessionDir}/outreach-preview.jsonl`,
      `outreach-preview.md: ${result.sessionDir}/outreach-preview.md`,
      `cold-email-import-preview.csv: ${result.sessionDir}/cold-email-import-preview.csv`,
      `crm-apply-preview.jsonl: ${result.sessionDir}/crm-apply-preview.jsonl`,
      `pre-zoho-readiness-report.md: ${result.sessionDir}/pre-zoho-readiness-report.md`,
    ]),
    "",
    "## Safety",
    renderList([
      `emailSent: ${String(result.emailSent)}`,
      `crmApplied: ${String(result.crmApplied)}`,
      `edmImported: ${String(result.edmImported)}`,
      `campaignCreated: ${String(result.campaignCreated)}`,
      `brightDataCalled: ${String(result.brightDataCalled)}`,
      `snovioCalled: ${String(result.snovioCalled)}`,
      "mailboxProvider: zoho (NOT CONNECTED)",
      "coldEmailTool: generic (NOT CONNECTED)",
      "no websites accessed",
      "no status changed",
      "no notes appended",
    ]),
    "",
  );

  return lines.join("\n");
}

// ── outreach-preview current (dynamic read-only baseline display) ──

async function parseCsvEligibleLeads(csvPath) {
  let content;
  try {
    content = await fs.readFile(csvPath, "utf8");
  } catch {
    return { leads: [], error: "cold-email-import-preview.csv not found" };
  }
  const lines = content.trim().split("\n");
  if (lines.length <= 1) return { leads: [], error: null };
  const headers = lines[0].split(",").map((h) => h.trim());
  const idx = (name) => headers.indexOf(name);
  const leads = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cells = lines[i].split(",").map((c) => c.trim().replace(/^"|"$/g, "").replace(/""/g, "\""));
    leads.push({
      companyName: idx("companyName") >= 0 ? cells[idx("companyName")] || "" : "",
      website: idx("website") >= 0 ? cells[idx("website")] || "" : "",
      country: idx("country") >= 0 ? cells[idx("country")] || "" : "",
      industry: idx("industry") >= 0 ? cells[idx("industry")] || "" : "",
      targetFit: idx("targetFit") >= 0 ? cells[idx("targetFit")] || "" : "",
      provider: idx("sourceProvider") >= 0 ? cells[idx("sourceProvider")] || "" : "",
      status: idx("reviewStatus") >= 0 ? cells[idx("reviewStatus")] || "" : "",
      homepageValidationDecision: idx("homepageValidationDecision") >= 0 ? cells[idx("homepageValidationDecision")] || "" : "",
    });
  }
  return { leads, error: null };
}

async function parseExcludedLeadsJsonl(jsonlPath) {
  let content;
  try {
    content = await fs.readFile(jsonlPath, "utf8");
  } catch {
    return { leads: [], warnings: [], error: "excluded-leads.jsonl not found" };
  }
  const leads = [];
  const warnings = [];
  const rawLines = content.split("\n").filter((line) => line.trim().length > 0);
  for (let i = 0; i < rawLines.length; i += 1) {
    try {
      const entry = JSON.parse(rawLines[i]);
      leads.push({
        companyName: readString(entry.companyName),
        website: readString(entry.website),
        provider: readString(entry.provider),
        homepageValidationDecision: readString(entry.homepageValidationDecision),
        score: typeof entry.score === "number" ? entry.score : null,
        exclusionReasons: Array.isArray(entry.exclusionReasons) ? entry.exclusionReasons : [],
      });
    } catch {
      warnings.push(`malformed JSONL line ${i + 1} skipped`);
    }
  }
  return { leads, warnings, error: null };
}

export async function formatOutreachCurrentMarkdown() {
  const pointerPath = "/home/linziyao/.openclaw/outreach-preview/LATEST_ELIGIBLE_RUN.txt";
  const symlinkPath = "/home/linziyao/.openclaw/outreach-preview/latest-eligible";
  const activeContextPath = "/home/linziyao/.openclaw/OPENCLAW_ACTIVE_CONTEXT.md";
  const forbiddenDir = "/home/linziyao/.openclaw/outreach-preview/20260707-102036/";
  const warnings = [];

  // Read pointer file
  let canonicalDir = "";
  try {
    canonicalDir = (await fs.readFile(pointerPath, "utf8")).trim();
  } catch {
    return [
      "# Current Eligible Outreach Baseline",
      "",
      `> ❌ **LATEST_ELIGIBLE_RUN.txt not found or unreadable.**`,
      "",
      `Expected at: ${pointerPath}`,
      "",
    ].join("\n");
  }

  // Verify directory exists
  try {
    await fs.access(canonicalDir);
  } catch {
    return [
      "# Current Eligible Outreach Baseline",
      "",
      "## Canonical Directory",
      canonicalDir,
      "",
      "> ❌ **Canonical directory does not exist.** The pointer references a missing directory.",
      "",
    ].join("\n");
  }

  // Resolve symlink
  let symlinkTarget = "";
  try {
    symlinkTarget = await fs.readlink(symlinkPath);
  } catch {
    symlinkTarget = "(not a symlink or missing)";
  }

  // Parse source files
  const csvPath = path.join(canonicalDir, "cold-email-import-preview.csv");
  const excludedPath = path.join(canonicalDir, "excluded-leads.jsonl");
  const csvResult = await parseCsvEligibleLeads(csvPath);
  const excludedResult = await parseExcludedLeadsJsonl(excludedPath);

  if (csvResult.error) warnings.push(csvResult.error);
  for (const w of excludedResult.warnings) warnings.push(w);
  if (excludedResult.error) warnings.push(excludedResult.error);

  // Source file status
  const sourceFiles = ["cold-email-import-preview.csv", "crm-apply-preview.jsonl", "excluded-leads.jsonl", "pre-zoho-readiness-report.md"];
  const sourceStatus = [];
  for (const f of sourceFiles) {
    try { await fs.access(path.join(canonicalDir, f)); sourceStatus.push(`${f}: found`); }
    catch { sourceStatus.push(`${f}: missing`); }
  }

  const lines = [
    "# Current Eligible Outreach Baseline",
    "",
    "## Canonical Directory",
    canonicalDir,
    "",
    "## Latest Eligible Symlink",
    `${symlinkPath} -> ${symlinkTarget}`,
    "",
    "## Active Context",
    activeContextPath,
    "",
    "## Eligible Leads",
  ];

  if (csvResult.leads.length > 0) {
    for (const lead of csvResult.leads) {
      lines.push(
        `- **${lead.companyName || "Unknown"}**`,
        `  - website: ${lead.website || "n/a"}`,
        `  - provider: ${lead.provider || "n/a"}`,
        `  - status: ${lead.status || "n/a"}`,
        `  - targetFit: ${lead.targetFit || "n/a"}`,
        `  - homepageValidationDecision: ${lead.homepageValidationDecision || "n/a"}`,
      );
    }
  } else if (csvResult.error) {
    lines.push(`> eligible leads unavailable: ${csvResult.error}`);
  } else {
    lines.push("> eligible leads count: 0");
  }

  lines.push("", "## Excluded Leads");
  if (excludedResult.leads.length > 0) {
    for (const lead of excludedResult.leads) {
      lines.push(
        `- **${lead.companyName || "Unknown"}**`,
        `  - reasons: ${lead.exclusionReasons.length > 0 ? lead.exclusionReasons.join(", ") : "none"}`,
      );
    }
  } else if (excludedResult.error) {
    lines.push(`> excluded leads unavailable: ${excludedResult.error}`);
  } else {
    lines.push("> excluded leads count: 0");
  }

  lines.push(
    "", "## Source Files",
    ...sourceStatus.map((s) => `- ${s}`),
    "", "## Do Not Use",
    forbiddenDir,
    "",
    "> ⚠️ This directory was generated without strict eligibility filters and may contain crm-preview/mock/unverified leads.",
    "",
  );

  if (warnings.length > 0) {
    lines.push("## Warnings", ...warnings.map((w) => `- ${w}`), "");
  }

  lines.push(
    "## Safety",
    renderList([
      "Zoho connected: false", "SMTP used: false", "IMAP used: false",
      "email sent: false", "CRM applied: false", "EDM imported: false",
      "Bright Data real called: false", "Snov.io called: false",
    ]),
    "",
    "## Next Steps",
    renderList([
      "Register Zoho Mail account",
      "Verify domain ownership",
      "Configure SPF / DKIM / DMARC DNS records",
      "Create mailbox(es) for outreach",
      "Import cold-email-import-preview.csv into cold email tool",
      "Manually research recipient emails",
      "Review and personalize draft before sending",
      "Send test email to self first",
      "Begin low-volume warm-up sending (1-3/day)",
    ]),
    "",
  );

  return lines.join("\n");
}

async function ensureBackupDir(backupDir) {
  await fs.mkdir(backupDir, { recursive: true });
}

async function backupQueueFile(filePath, backupDir = DEFAULT_BACKUP_DIR, now = new Date()) {
  await ensureBackupDir(backupDir);
  const backupName = `${path.basename(filePath, ".jsonl")}-backup-${formatCompactDate(now)}.jsonl`;
  const backupPath = path.join(backupDir, backupName);
  await fs.copyFile(filePath, backupPath);
  return backupPath;
}

async function writeJsonlAtomically(filePath, items) {
  const tempPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  const payload = items.map((item) => JSON.stringify(item)).join("\n") + "\n";
  await fs.writeFile(tempPath, payload, "utf8");
  await fs.rename(tempPath, filePath);
}

function appendNote(item, note) {
  const notes = Array.isArray(item.notes) ? [...item.notes] : [];
  notes.push(note);
  return notes;
}

export async function addReviewQueueNote(id, note, options = {}) {
  const itemId = ensureValue(id, "id is required");
  const noteText = ensureValue(note, "note is required");
  const reviewQueueDir = readString(options.reviewQueueDir, DEFAULT_REVIEW_QUEUE_DIR);
  const backupDir = readString(options.backupDir, path.join(reviewQueueDir, "backups"));
  const now = options.now instanceof Date ? options.now : new Date();
  const located = await getReviewQueueItemById(itemId, { reviewQueueDir });
  const updatedItems = [...located.items];
  const target = { ...updatedItems[located.index] };
  target.notes = appendNote(target, noteText);
  updatedItems[located.index] = target;
  const backupPath = await backupQueueFile(located.filePath, backupDir, now);
  await writeJsonlAtomically(located.filePath, updatedItems);
  return { item: target, filePath: located.filePath, backupPath };
}

export async function markReviewQueueItem(id, action, options = {}) {
  const itemId = ensureValue(id, "id is required");
  const normalizedAction = normalizeMarkAction(action);
  const reviewedBy = ensureValue(options.reviewedBy, "--reviewed-by is required");
  const reason = readString(options.reason);
  const reviewQueueDir = readString(options.reviewQueueDir, DEFAULT_REVIEW_QUEUE_DIR);
  const backupDir = readString(options.backupDir, path.join(reviewQueueDir, "backups"));
  const now = options.now instanceof Date ? options.now : new Date();
  const located = await getReviewQueueItemById(itemId, { reviewQueueDir });
  const updatedItems = [...located.items];
  const target = { ...updatedItems[located.index] };

  target.status = normalizedAction;
  target.reviewAction = normalizedAction;
  target.reviewedAt = now.toISOString();
  target.reviewedBy = reviewedBy;
  if (reason) {
    target.notes = appendNote(target, reason);
  }

  updatedItems[located.index] = target;
  const backupPath = await backupQueueFile(located.filePath, backupDir, now);
  await writeJsonlAtomically(located.filePath, updatedItems);
  return { item: target, filePath: located.filePath, backupPath };
}

export function parseLeadReviewQueueArgs(argv) {
  const args = [...argv];
  const command = readString(args.shift());
  if (!command) {
    throw new Error("command is required");
  }

  if (command === "list") {
    let status = "";
    for (let index = 0; index < args.length; index += 1) {
      const arg = args[index];
      if (arg === "--status") {
        status = args[index + 1] || "";
        index += 1;
        continue;
      }
      throw new Error(`unknown argument: ${arg}`);
    }
    return { command, status: status ? normalizeStatus(status) : "" };
  }

  if (command === "show") {
    return { command, id: ensureValue(args[0], "id is required") };
  }

  if (command === "note") {
    return {
      command,
      id: ensureValue(args[0], "id is required"),
      note: ensureValue(args.slice(1).join(" "), "note is required"),
    };
  }

  if (command === "mark") {
    const id = ensureValue(args[0], "id is required");
    const action = normalizeMarkAction(args[1]);
    let reviewedBy = "";
    let reason = "";

    for (let index = 2; index < args.length; index += 1) {
      const arg = args[index];
      if (arg === "--reviewed-by") {
        reviewedBy = args[index + 1] || "";
        index += 1;
        continue;
      }
      if (arg === "--reason") {
        reason = args[index + 1] || "";
        index += 1;
        continue;
      }
      throw new Error(`unknown argument: ${arg}`);
    }

    return {
      command,
      id,
      action,
      reviewedBy: ensureValue(reviewedBy, "--reviewed-by is required"),
      reason,
    };
  }

  if (command === "export") {
    let status = "";
    let format = "";
    let out = "";

    for (let index = 0; index < args.length; index += 1) {
      const arg = args[index];
      if (arg === "--status") {
        status = args[index + 1] || "";
        index += 1;
        continue;
      }
      if (arg === "--format") {
        format = readString(args[index + 1] || "").toLowerCase();
        index += 1;
        continue;
      }
      if (arg === "--out") {
        out = args[index + 1] || "";
        index += 1;
        continue;
      }
      throw new Error(`unknown argument: ${arg}`);
    }

    if (format !== "csv") {
      throw new Error("only --format csv is supported");
    }

    return {
      command,
      status: normalizeStatus(status),
      format,
      out: readString(out),
    };
  }

  if (command === "validate-homepage") {
    const id = ensureValue(args[0], "id is required");
    if (args.length > 1 && args[1] && !args[1].startsWith("--")) {
      throw new Error("validate-homepage accepts only one id at a time");
    }
    let allowHomepageReadonly = false;
    let timeoutMs = HOMEPAGE_VALIDATION_DEFAULT_TIMEOUT_MS;
    let maxBytes = HOMEPAGE_VALIDATION_DEFAULT_MAX_BYTES;
    let maxRedirects = HOMEPAGE_VALIDATION_DEFAULT_MAX_REDIRECTS;

    for (let index = 1; index < args.length; index += 1) {
      const arg = args[index];
      if (arg === "--allow-homepage-readonly") {
        allowHomepageReadonly = true;
        continue;
      }
      if (arg === "--timeout-ms") {
        timeoutMs = parsePositiveInteger(
          args[index + 1],
          HOMEPAGE_VALIDATION_DEFAULT_TIMEOUT_MS,
          HOMEPAGE_VALIDATION_MAX_TIMEOUT_MS,
          "timeout-ms"
        );
        index += 1;
        continue;
      }
      if (arg === "--max-bytes") {
        maxBytes = parsePositiveInteger(
          args[index + 1],
          HOMEPAGE_VALIDATION_DEFAULT_MAX_BYTES,
          HOMEPAGE_VALIDATION_MAX_BYTES,
          "max-bytes"
        );
        index += 1;
        continue;
      }
      if (arg === "--max-redirects") {
        maxRedirects = parsePositiveInteger(
          args[index + 1],
          HOMEPAGE_VALIDATION_DEFAULT_MAX_REDIRECTS,
          HOMEPAGE_VALIDATION_MAX_REDIRECTS,
          "max-redirects"
        );
        index += 1;
        continue;
      }
      throw new Error(`unknown argument: ${arg}`);
    }

    return {
      command,
      id,
      allowHomepageReadonly,
      timeoutMs,
      maxBytes,
      maxRedirects,
    };
  }

  if (command === "outreach-preview") {
    // Subcommand: outreach-preview current
    if (args[0] === "current") {
      return {
        command: "outreach-preview",
        subcommand: "current",
      };
    }

    let status = "reviewed";
    let outDir = "";
    let reviewedBy = "";
    let campaignName = "";
    let mailboxProvider = "zoho";
    let coldEmailTool = "generic";
    let provider = "";
    let requireHomepageVerified = false;
    let excludePreviewProviders = false;
    let excludeMock = false;
    let minScore = 0;
    let includeExcludedReport = false;

    for (let index = 0; index < args.length; index += 1) {
      const arg = args[index];
      if (arg === "--status") {
        status = normalizeStatus(args[index + 1] || "reviewed");
        index += 1;
        continue;
      }
      if (arg === "--out-dir") {
        outDir = args[index + 1] || "";
        index += 1;
        continue;
      }
      if (arg === "--reviewed-by") {
        reviewedBy = args[index + 1] || "";
        index += 1;
        continue;
      }
      if (arg === "--campaign-name") {
        campaignName = args[index + 1] || "";
        index += 1;
        continue;
      }
      if (arg === "--mailbox-provider") {
        mailboxProvider = readString(args[index + 1] || "zoho");
        index += 1;
        continue;
      }
      if (arg === "--cold-email-tool") {
        coldEmailTool = readString(args[index + 1] || "generic");
        index += 1;
        continue;
      }
      if (arg === "--provider") {
        provider = readString(args[index + 1] || "");
        index += 1;
        continue;
      }
      if (arg === "--require-homepage-verified") {
        requireHomepageVerified = true;
        continue;
      }
      if (arg === "--exclude-preview-providers") {
        excludePreviewProviders = true;
        continue;
      }
      if (arg === "--exclude-mock") {
        excludeMock = true;
        continue;
      }
      if (arg === "--min-score") {
        minScore = parseInt(args[index + 1], 10);
        if (!Number.isFinite(minScore) || minScore < 0) {
          throw new Error("--min-score must be a non-negative integer");
        }
        index += 1;
        continue;
      }
      if (arg === "--include-excluded-report") {
        includeExcludedReport = true;
        continue;
      }
      throw new Error(`unknown argument: ${arg}`);
    }

    return {
      command,
      status,
      outDir,
      reviewedBy,
      campaignName,
      mailboxProvider,
      coldEmailTool,
      provider,
      requireHomepageVerified,
      excludePreviewProviders,
      excludeMock,
      minScore,
      includeExcludedReport,
    };
  }

  if (command === "summary") {
    if (args.length > 0) {
      throw new Error(`unknown argument: ${args[0]}`);
    }
    return { command };
  }

  if (command === "autoscore") {
    return { command };
  }

  throw new Error(`unsupported command: ${command}`);
}

export async function exportReviewQueueToCsv(options = {}) {
  const reviewQueueDir = readString(options.reviewQueueDir, DEFAULT_REVIEW_QUEUE_DIR);
  const exportDir = readString(options.exportDir, DEFAULT_EXPORT_DIR);
  const now = options.now instanceof Date ? options.now : new Date();
  const timestamp = formatCompactDate(now);
  const status = normalizeStatus(options.status);
  const outPath = readString(options.out) || path.join(exportDir, `lead-review-export-${status}-${timestamp}.csv`);
  const originalItems = await listReviewQueueItems({ reviewQueueDir, status });
  const exportableItems = [];
  const skippedItems = [];

  for (const item of originalItems) {
    if (isSafeForLocalExportOrSummary(item)) {
      exportableItems.push(item);
      continue;
    }
    skippedItems.push({
      id: item.id,
      status: item.status,
      companyName: item.companyName,
      reason: "safety flags are not clean",
    });
  }

  await fs.mkdir(path.dirname(outPath), { recursive: true });
  const csv = buildExportCsvRows(exportableItems);
  await fs.writeFile(outPath, csv, "utf8");

  return {
    status,
    path: outPath,
    exportedCount: exportableItems.length,
    skippedCount: skippedItems.length,
    skippedItems,
    headers: [...EXPORT_CSV_HEADERS],
  };
}

export function formatReviewQueueExportMarkdown(result) {
  const lines = [
    "# Lead Review Queue Export",
    "",
    "## Filter",
    renderList([
      `status: ${result.status}`,
    ]),
    "",
    "## Output",
    renderList([
      `path: ${result.path}`,
      `exportedCount: ${result.exportedCount}`,
      `skippedCount: ${result.skippedCount}`,
    ]),
  ];

  if (result.skippedItems.length > 0) {
    lines.push(
      "",
      "## Skipped",
      renderList(result.skippedItems.map((item) => `${item.id}: ${item.reason}`))
    );
  }

  lines.push(
    "",
    "## Safety",
    renderList([
      "no database write",
      "no email",
      "no CRM apply",
      "no EDM import",
      "no Bright Data call",
      "no external search",
    ]),
    ""
  );

  return lines.join("\n");
}

async function main() {
  const parsed = parseLeadReviewQueueArgs(process.argv.slice(2));

  if (parsed.command === "list") {
    const items = await listReviewQueueItems({ status: parsed.status });
    process.stdout.write(`${formatReviewQueueListMarkdown(items)}\n`);
    return;
  }

  if (parsed.command === "show") {
    const located = await getReviewQueueItemById(parsed.id);
    process.stdout.write(`${formatReviewQueueItemMarkdown(located.item)}\n`);
    return;
  }

  if (parsed.command === "note") {
    const result = await addReviewQueueNote(parsed.id, parsed.note);
    process.stdout.write(`Note saved locally for review item ${result.item.id}. No database write, no email, no CRM apply.\n`);
    return;
  }

  if (parsed.command === "mark") {
    const result = await markReviewQueueItem(parsed.id, parsed.action, {
      reviewedBy: parsed.reviewedBy,
      reason: parsed.reason,
    });
    process.stdout.write(`Review item ${result.item.id} marked as ${result.item.status}. No database write, no email, no CRM apply.\n`);
    return;
  }

  if (parsed.command === "export") {
    const result = await exportReviewQueueToCsv({
      status: parsed.status,
      out: parsed.out,
    });
    process.stdout.write(`${formatReviewQueueExportMarkdown(result)}\n`);
    return;
  }

  if (parsed.command === "validate-homepage") {
    const result = await validateHomepage(parsed.id, {
      allowHomepageReadonly: parsed.allowHomepageReadonly,
      timeoutMs: parsed.timeoutMs,
      maxBytes: parsed.maxBytes,
      maxRedirects: parsed.maxRedirects,
    });
    process.stdout.write(`${formatHomepageValidationMarkdown(result)}\n`);
    return;
  }

  if (parsed.command === "outreach-preview" && parsed.subcommand === "current") {
    process.stdout.write(`${await formatOutreachCurrentMarkdown()}\n`);
    return;
  }

  if (parsed.command === "outreach-preview") {
    const result = await generateOutreachPreview({
      status: parsed.status,
      outDir: parsed.outDir,
      reviewedBy: parsed.reviewedBy,
      campaignName: parsed.campaignName,
      mailboxProvider: parsed.mailboxProvider,
      coldEmailTool: parsed.coldEmailTool,
      provider: parsed.provider,
      requireHomepageVerified: parsed.requireHomepageVerified,
      excludePreviewProviders: parsed.excludePreviewProviders,
      excludeMock: parsed.excludeMock,
      minScore: parsed.minScore > 0 ? parsed.minScore : undefined,
      includeExcludedReport: parsed.includeExcludedReport,
    });
    process.stdout.write(`${formatOutreachPreviewMarkdown(result)}\n`);
    return;
  }

  if (parsed.command === "autoscore") {
    const result = await autoscoreReviewQueue();
    process.stdout.write(`${formatAutoscoreMarkdown(result)}\n`);
    return;
  }

  if (parsed.command === "summary") {
    const summary = await summarizeReviewQueue();
    process.stdout.write(`${formatReviewQueueSummaryMarkdown(summary)}\n`);
  }
}

// ── autoscore: auto-filter review queue items ──

const AUTOSCORE_INDUSTRY_SIGNALS = [
  "conveyor", "belt", "mining", "industrial", "supplier",
  "distributor", "material", "handling", "bulk",
];

export async function autoscoreReviewQueue(options = {}) {
  const reviewQueueDir = readString(options.reviewQueueDir, DEFAULT_REVIEW_QUEUE_DIR);
  const items = await listReviewQueueItems({ reviewQueueDir });

  const autoEligible = [];
  const needsReview = [];
  const rejected = [];

  for (const item of items) {
    const provider = readString(item.provider);
    const hv = item.homepageValidation || {};
    const hvDecision = readString(hv.validationDecision || item.homepageValidationDecision);
    const website = readString(item.website);
    const companyName = readString(item.companyName);
    const score = typeof item.score === "number" ? item.score : 0;
    const targetFit = readString(item.targetFit);
    const signals = hv.signals || {};
    const qw = Array.isArray(item.qualityWarnings) ? item.qualityWarnings : [];

    // Count industry signals from homepage validation
    const hasConveyor = signals.hasConveyorKeywords === true;
    const hasMining = signals.hasMiningKeywords === true;
    const hasDistributor = signals.hasDistributorKeywords === true;
    const hasIndustry = signals.hasIndustryKeywords === true;
    const signalCount = [hasConveyor, hasMining, hasDistributor, hasIndustry].filter(Boolean).length;

    const reasons = [];
    let status = "needs_review";

    // ── Auto-reject rules ──
    if (provider === "crm-preview" || provider.includes("mock") || provider.includes("test")) {
      reasons.push("mock_or_crm_preview_provider");
      status = "rejected";
    } else if (!website || website.includes("example.com") || website.includes(".example") || website.includes("localhost")) {
      reasons.push("invalid_or_mock_website");
      status = "rejected";
    } else if (!companyName) {
      reasons.push("missing_company_name");
      status = "rejected";
    } else if (score < 50) {
      reasons.push("score_below_50");
      status = "rejected";
    } else if (qw.includes("domain_company_name_mismatch") && !signals.hasCompanyNameOnPage) {
      reasons.push("domain_company_name_mismatch_no_hv");
      status = "rejected";
    }

    // ── Auto-eligible rules ──
    if (status !== "rejected") {
      if (
        provider === "public-web-preview" &&
        hvDecision === "homepage_verified_needs_human_review" &&
        website &&
        companyName &&
        targetFit &&
        ["potential_distributor", "potential_end_user"].includes(targetFit) &&
        score >= 60 &&
        signalCount >= 3
      ) {
        status = "auto_eligible";
        reasons.push("all_criteria_met");
      } else if (score >= 70 && signalCount >= 2) {
        status = "auto_eligible";
        reasons.push("high_score_strong_signals");
      } else if (score >= 50) {
        status = "needs_review";
        if (score < 60) reasons.push("score_below_60");
        if (signalCount < 2) reasons.push("insufficient_industry_signals");
        if (!hvDecision) reasons.push("missing_homepage_validation");
      }
    }

    const entry = {
      companyName,
      website,
      provider,
      score,
      targetFit,
      autoFilterStatus: status,
      autoFilterReasons: reasons,
      signalCount,
      hvDecision,
      hasCompanyNameOnPage: signals.hasCompanyNameOnPage === true,
      duplicateCheckStatus: readString(item.duplicateCheckStatus || "unknown"),
      recommendedAction: status === "auto_eligible" ? "ready_for_outreach_preview" : status === "needs_review" ? "manual_review" : "do_not_use",
    };

    if (status === "auto_eligible") autoEligible.push(entry);
    else if (status === "needs_review") needsReview.push(entry);
    else rejected.push(entry);
  }

  return {
    totalCandidates: items.length,
    autoEligibleCount: autoEligible.length,
    needsReviewCount: needsReview.length,
    rejectedCount: rejected.length,
    autoEligible,
    needsReview,
    rejected,
  };
}

export function formatAutoscoreMarkdown(result) {
  const lines = [
    "# OpenClaw Auto-Filter Report",
    "",
    "## Summary",
    renderList([
      `totalCandidates: ${result.totalCandidates}`,
      `autoEligible: ${result.autoEligibleCount}`,
      `needsReview: ${result.needsReviewCount}`,
      `rejected: ${result.rejectedCount}`,
    ]),
    "",
  ];

  if (result.autoEligible.length > 0) {
    lines.push("## Auto Eligible", "");
    for (const item of result.autoEligible) {
      lines.push(`- **${item.companyName}** (${item.website || "n/a"})`);
      lines.push(`  score=${item.score} targetFit=${item.targetFit} hv=${item.hvDecision || "none"} signals=${item.signalCount} reasons=${item.autoFilterReasons.join(",")}`);
      lines.push("");
    }
  }

  if (result.needsReview.length > 0) {
    lines.push("## Needs Review", "");
    for (const item of result.needsReview) {
      lines.push(`- **${item.companyName}** (${item.website || "n/a"})`);
      lines.push(`  score=${item.score} targetFit=${item.targetFit} hv=${item.hvDecision || "none"} signals=${item.signalCount} reasons=${item.autoFilterReasons.join(",")}`);
      lines.push("");
    }
  }

  if (result.rejected.length > 0) {
    lines.push("## Rejected", "");
    for (const item of result.rejected) {
      lines.push(`- **${item.companyName}** (${item.website || "n/a"})`);
      lines.push(`  score=${item.score} reasons=${item.autoFilterReasons.join(",")}`);
      lines.push("");
    }
  }

  lines.push(
    "## Safety",
    renderList(["no database write", "no email", "no CRM apply", "no external API"]),
    ""
  );

  return lines.join("\n");
}

const entryPath = process.argv[1] ? path.resolve(process.argv[1]) : "";
const modulePath = fileURLToPath(import.meta.url);

if (entryPath === modulePath) {
  main().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${message}\n`);
    process.exitCode = 1;
  });
}

export {
  ALLOWED_STATUS_VALUES,
  DEFAULT_BACKUP_DIR,
  DEFAULT_EXPORT_DIR,
  DEFAULT_REVIEW_QUEUE_DIR,
  EXPORT_CSV_HEADERS,
  FORBIDDEN_STATUS_VALUES,
  isSafeForLocalExportOrSummary,
  fetchHomepage,
  extractHomepageSignals,
  determineValidationDecision,
  isDeniedHomepageUrl,
  normalizeHomepageUrl,
  ensureHomepageValidationEnabled,
};
