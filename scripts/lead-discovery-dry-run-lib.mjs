import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

import { runBrightDataDryRun } from "../../../local-plugins/prospect-intel/providers/mock-brightdata-provider.js";
import { getBrightDataConfigStatus } from "../../../local-plugins/prospect-intel/providers/brightdata-config.js";

const DEFAULT_REPORT_DIR = "/home/linziyao/.openclaw/reports";
const DEFAULT_REVIEW_QUEUE_DIR = "/home/linziyao/.openclaw/review-queue";
const DEFAULT_CRM_PREVIEW_BASE_URL = "http://127.0.0.1:3000";
const PUBLIC_WEB_SEARCH_BASE_URL = "https://html.duckduckgo.com/html/";
const CRM_PREVIEW_ROUTE_PATH = "/api/admin/lead-discovery/deep-discovery/preview";
const ALLOWED_PROVIDERS = new Set(["mock", "brightdata", "crm-preview", "public-web-preview", "google-places-preview"]);
const SAFETY_FLAG_KEYS = [
  "realHttpCalled",
  "databaseWritten",
  "emailSent",
  "snovioWritten",
  "campaignCreated",
  "crmApplied",
];
const DEFAULT_PUBLIC_WEB_MAX_PAGES = 3;
const DEFAULT_PUBLIC_WEB_TIMEOUT_MS = 8000;
const DEFAULT_PUBLIC_WEB_MAX_BYTES = 500000;
const MAX_PUBLIC_WEB_MAX_PAGES = 3;
const MAX_PUBLIC_WEB_TIMEOUT_MS = 10000;
const MAX_PUBLIC_WEB_MAX_BYTES = 500000;
const ALLOWED_PUBLIC_WEB_CONTENT_TYPES = ["text/html", "text/plain"];
const DENIED_PUBLIC_WEB_CONTENT_TYPES = [
  "application/pdf",
  "application/zip",
  "application/octet-stream",
];
const DENIED_PUBLIC_WEB_URL_KEYWORDS = [
  "/login",
  "/signin",
  "/account",
  "/cart",
  "/checkout",
  "/admin",
  "/wp-admin",
  "/user",
  "/profile",
  "/privacy",
  "/terms",
  "/captcha",
  "/auth",
];
const DENIED_PUBLIC_WEB_DOMAINS = [
  "linkedin.com",
  "facebook.com",
  "instagram.com",
  "twitter.com",
  "x.com",
  "tiktok.com",
  "youtube.com",
  "whatsapp.com",
  "telegram.org",
];
const DENIED_PUBLIC_WEB_HOSTS = [
  "maps.google.com",
];
const PUBLIC_WEB_REAL_SEARCH_HOST = "html.duckduckgo.com";
const PUBLIC_WEB_PROXY_ENV_ORDER = ["HTTPS_PROXY", "HTTP_PROXY", "ALL_PROXY"];

// ── google-places-preview secrets ──
const GOOGLE_PLACES_SECRET_FILE_PATH = "/home/linziyao/.openclaw/secrets/google-places.env";
const GOOGLE_PLACES_SECRET_FILE_DIR = "/home/linziyao/.openclaw/secrets";

function readString(value, fallback = "") {
  return typeof value === "string" ? value.trim() : fallback;
}

function sanitizeQuery(query) {
  const raw = readString(query);
  const cleaned = raw
    .replace(/^[、，。，；：！？\.,;:!?、\s]+/, "")
    .replace(/[、，。，；：！？\.,;:!?、\s]+$/, "")
    .trim();
  return {
    query: cleaned || raw,
    sanitized: cleaned !== raw && cleaned.length > 0,
  };
}

// ── google-places secrets loader ──

function maskApiKey(key) {
  if (!key || key.length < 8) return "****";
  return `${key.slice(0, 4)}...${key.slice(-4)}`;
}

function parseSecretsEnvFile(content) {
  const result = {};
  const lines = String(content || "").split("\n");
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const value = trimmed.slice(eqIdx + 1).trim();
    if (key) result[key] = value;
  }
  return result;
}

export async function loadGooglePlacesSecrets(options = {}) {
  const secretFilePath = readString(options.secretFilePath, GOOGLE_PLACES_SECRET_FILE_PATH);
  let secretFileExists = false;
  let fileVars = {};

  // Try reading secret file
  try {
    const content = await fs.readFile(secretFilePath, "utf8");
    secretFileExists = true;
    fileVars = parseSecretsEnvFile(content);
  } catch {
    // File doesn't exist — ok
  }

  // Env takes precedence
  const envApiKey = readString(process.env.GOOGLE_PLACES_API_KEY);
  const fileApiKey = readString(fileVars.GOOGLE_PLACES_API_KEY);
  const apiKey = envApiKey || fileApiKey;
  const apiKeySource = envApiKey ? "env" : fileApiKey ? "secret_file" : "missing";

  const envPreview = readString(process.env.OPENCLAW_ENABLE_GOOGLE_PLACES_PREVIEW);
  const filePreview = readString(fileVars.OPENCLAW_ENABLE_GOOGLE_PLACES_PREVIEW);
  const enablePreview = (envPreview || filePreview || "").toLowerCase() === "true";
  const previewSource = envPreview ? "env" : filePreview ? "secret_file" : "missing";

  return {
    apiKeyPresent: !!apiKey,
    apiKeySource,
    apiKeyPreview: apiKey ? maskApiKey(apiKey) : "",
    enablePreview,
    previewSource,
    secretFilePath,
    secretFileExists,
  };
}

export function formatGooglePlacesConfigMarkdown(secrets) {
  return [
    "# Google Places Preview Config",
    "",
    "## Secret File",
    renderList([
      `path: ${secrets.secretFilePath}`,
      `exists: ${String(secrets.secretFileExists)}`,
      "permissionRecommended: chmod 600",
    ]),
    "",
    "## API Key",
    renderList([
      `present: ${String(secrets.apiKeyPresent)}`,
      `source: ${secrets.apiKeySource}`,
      `preview: ${secrets.apiKeyPreview || "n/a"}`,
      "fullKeyPrinted: false",
    ]),
    "",
    "## Preview Switch",
    renderList([
      `OPENCLAW_ENABLE_GOOGLE_PLACES_PREVIEW: ${String(secrets.enablePreview)}`,
      `source: ${secrets.previewSource}`,
    ]),
    "",
    "## Real Smoke Requirements",
    renderList([
      `API key present: ${String(secrets.apiKeyPresent)}`,
      `preview enabled: ${String(secrets.enablePreview)}`,
      "--allow-google-places-readonly required: true",
      "--real-google-places-smoke required: true",
      "limit <= 3 required: true",
    ]),
    "",
    "## Safety",
    renderList([
      "Google Places API called: false",
      "website visited: false",
      "CRM written: false",
      "email sent: false",
      "Zoho connected: false",
      "Bright Data called: false",
      "Snov.io called: false",
    ]),
    "",
  ].join("\n");
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function formatTimestamp(date = new Date()) {
  const yyyy = String(date.getFullYear());
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");
  const ss = String(date.getSeconds()).padStart(2, "0");
  return {
    compact: `${yyyy}${mm}${dd}-${hh}${min}${ss}`,
    dateOnly: `${yyyy}${mm}${dd}`,
    readable: `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss}`,
  };
}

function normalizeProvider(value) {
  const provider = readString(value, "mock").toLowerCase();
  if (ALLOWED_PROVIDERS.has(provider)) return provider;
  throw new Error(`unsupported provider: ${provider}`);
}

function ensureQuery(query) {
  const normalized = readString(query).replace(/\s+/g, " ").trim();
  if (!normalized) throw new Error("query is required");
  return normalized;
}

function parsePositiveInteger(value, fallback) {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(parsed) ? clamp(parsed, 1, 50) : fallback;
}

function parseInteger(value, fallback) {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parsePublicWebPositiveInteger(value, fallback, max, label) {
  const parsed = parseInteger(value, fallback);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`${label} must be a positive integer`);
  }
  if (parsed > max) {
    throw new Error(`${label} must be ${max} or less`);
  }
  return parsed;
}

function renderList(items) {
  return items.map((item) => `- ${item}`).join("\n");
}

function jsonBlock(value) {
  return ["```json", JSON.stringify(value, null, 2), "```"].join("\n");
}

function inferCountryFromQuery(query) {
  const countries = ["South Africa", "Australia", "Indonesia", "Germany", "USA", "Chile", "India"];
  const lowered = query.toLowerCase();
  return countries.find((country) => lowered.includes(country.toLowerCase())) || "South Africa";
}

function inferIndustryFromQuery(query) {
  const industries = ["mining", "cement", "port", "steel", "quarry", "grain", "recycling"];
  const lowered = query.toLowerCase();
  return industries.find((industry) => lowered.includes(industry)) || "mining";
}

function getBrightDataStatusNote() {
  const apiStatus = getBrightDataConfigStatus();
  return `Bright Data config status: token=${apiStatus.hasApiToken ? "present" : "missing"}, zone=${apiStatus.hasZone ? "present" : "missing"}, endpoint=${apiStatus.hasEndpoint ? "present" : "missing"}, real calls disabled`;
}

function collectComplianceNotes(result) {
  const notes = new Set();
  for (const note of Array.isArray(result.complianceNotes) ? result.complianceNotes : []) {
    if (readString(note)) notes.add(readString(note));
  }
  if (result.provider === "brightdata" || result.provider === "mock") {
    notes.add(getBrightDataStatusNote());
  }
  if (result.provider === "crm-preview") {
    notes.add("CRM preview API only");
    notes.add("saved to local review queue only when explicitly requested");
  }
  if (result.provider === "public-web-preview") {
    notes.add("public web read-only discovery only");
    if (result.safetyFlags?.realHttpCalled === true) {
      notes.add("realHttpCalled=true because public web read-only discovery was explicitly enabled.");
    }
    notes.add("no login pages");
    notes.add("no CAPTCHA bypass");
    notes.add("no private pages");
    notes.add("respect robots and site restrictions before scaling");
    notes.add("current mode is small smoke only");
  }
  notes.add("no database write");
  notes.add("no email");
  notes.add("no CRM apply");
  notes.add("no EDM import");
  if (result.provider !== "public-web-preview") {
    notes.add("no real provider call");
  }
  return [...notes];
}

function buildSuggestedNextStep() {
  return [
    "Manually review the dry-run output and safety flags before any further action.",
    "If the candidate quality is insufficient, adjust the query and re-run dry-run for another manual review pass.",
  ];
}

function extractCandidateScore(candidate) {
  if (typeof candidate?.score?.total === "number") return candidate.score.total;
  if (typeof candidate?.score === "number") return candidate.score;
  if (typeof candidate?.leadScore === "number") return candidate.leadScore;
  return null;
}

function extractCandidateDecision(candidate) {
  return readString(
    candidate?.decision ||
    candidate?.selfReview?.decision ||
      candidate?.recommendation ||
      candidate?.realCustomerRole ||
      "human_review_required"
  );
}

function extractCandidateEvidenceCount(candidate) {
  if (typeof candidate?.evidenceCount === "number") return candidate.evidenceCount;
  if (Array.isArray(candidate?.evidenceUrls)) return candidate.evidenceUrls.length;
  return Array.isArray(candidate?.evidence) ? candidate.evidence.length : 0;
}

function summarizeCandidates(candidates, limit) {
  if (!Array.isArray(candidates) || candidates.length === 0) {
    return ["No reviewable candidates found in this search-results-only pass."];
  }
  return candidates.slice(0, limit).map((candidate, index) => {
    const score = extractCandidateScore(candidate);
    const decision = extractCandidateDecision(candidate);
    const evidenceCount = extractCandidateEvidenceCount(candidate);
    return [
      `${candidate.rank ?? index + 1}. ${candidate.companyName || "Unknown company"}`,
      `domain=${candidate.domain || "n/a"}`,
      `score=${score ?? "n/a"}`,
      `confidence=${candidate.companyNameConfidence || "unknown"}`,
      `targetFit=${candidate.targetFit || "unknown"}`,
      `fitReasons=${Array.isArray(candidate.targetFitReasons) && candidate.targetFitReasons.length > 0 ? candidate.targetFitReasons.join(",") : "none"}`,
      `decision=${decision || "unknown"}`,
      `warnings=${Array.isArray(candidate.qualityWarnings) && candidate.qualityWarnings.length > 0 ? candidate.qualityWarnings.join(",") : "none"}`,
      `evidence=${evidenceCount}`,
      `website=${candidate.website || "n/a"}`,
      candidate.contactPageUrl ? `contactPageUrl=${candidate.contactPageUrl}` : null,
    ].join(" | ");
  });
}

function buildSearchPlanLines(result) {
  if (result.provider === "crm-preview") {
    return [
      `route: ${result.crmPreview?.routePath || CRM_PREVIEW_ROUTE_PATH}`,
      `method: ${result.crmPreview?.method || "POST"}`,
      `baseUrl: ${result.crmPreview?.baseUrl || DEFAULT_CRM_PREVIEW_BASE_URL}`,
      `mode: ${result.crmPreview?.requestBody?.mode || "terminal_customer"}`,
      `country: ${result.crmPreview?.requestBody?.country || "South Africa"}`,
      `industry: ${result.crmPreview?.requestBody?.industry || "mining"}`,
      `limit: ${result.limit ?? "n/a"}`,
      `dryRun requested: ${String(result.crmPreview?.requestBody?.dryRun === true)}`,
      `dryRun returned: ${String(result.crmPreview?.response?.result?.dryRun === true)}`,
    ];
  }

  if (result.provider === "public-web-preview") {
    return [
      `source: public web read-only`,
      `searchBaseUrl: ${result.publicWebPreview?.searchBaseUrl || PUBLIC_WEB_SEARCH_BASE_URL}`,
      `allowPublicWebReadonly: ${String(result.publicWebPreview?.allowPublicWebReadonly === true)}`,
      `envEnabled: ${String(result.publicWebPreview?.envEnabled === true)}`,
      `realSearchSmoke: ${String(result.publicWebPreview?.realSearchSmoke === true)}`,
      `country: ${result.publicWebPreview?.country || "unknown"}`,
      `industry: ${result.publicWebPreview?.industry || "unknown"}`,
      `limit: ${result.limit ?? "n/a"}`,
      `realHttpCalled: ${String(result.safetyFlags?.realHttpCalled === true)}`,
    ];
  }

  return [
    `targetMarkets: ${(result.searchPlan?.targetMarkets || []).join(", ") || "none"}`,
    `targetCompanyTypes: ${(result.searchPlan?.targetCompanyTypes || []).join(", ") || "none"}`,
    `suggestedSearchQueries: ${(result.searchPlan?.suggestedSearchQueries || []).join(" | ") || "none"}`,
    `suggestedPublicSources: ${(result.searchPlan?.suggestedPublicSources || []).join(", ") || "none"}`,
    `excludedSources: ${(result.searchPlan?.excludedSources || []).join(", ") || "none"}`,
  ];
}

function hasCleanSafetyFlags(safetyFlags) {
  return SAFETY_FLAG_KEYS.every((key) => safetyFlags?.[key] === false);
}

function hasAllowedPublicWebReadonlySafetyFlags(safetyFlags) {
  return safetyFlags?.realHttpCalled === true &&
    safetyFlags?.externalReadOnly === true &&
    safetyFlags?.publicWebOnly === true &&
    (safetyFlags?.searchResultsOnly === undefined || safetyFlags?.searchResultsOnly === true) &&
    (safetyFlags?.candidateSitesFetched === undefined || safetyFlags?.candidateSitesFetched === false) &&
    safetyFlags?.noLogin === true &&
    safetyFlags?.noBypass === true &&
    safetyFlags?.databaseWritten === false &&
    safetyFlags?.emailSent === false &&
    safetyFlags?.snovioWritten === false &&
    safetyFlags?.campaignCreated === false &&
    safetyFlags?.crmApplied === false;
}

function assertSafetyFlagsFalse(safetyFlags, messagePrefix = "unsafe dry-run response") {
  for (const key of SAFETY_FLAG_KEYS) {
    if (safetyFlags?.[key] !== false) {
      throw new Error(`${messagePrefix}: ${key} must be false`);
    }
  }
}

function assertCandidateSafetyFlagsFalse(candidates, messagePrefix = "unsafe dry-run response") {
  for (const candidate of Array.isArray(candidates) ? candidates : []) {
    if (candidate?.safety) {
      assertSafetyFlagsFalse(candidate.safety, messagePrefix);
    }
  }
}

function assertReviewQueueSaveAllowed(result) {
  const providerAllowsSave = result?.provider === "public-web-preview"
    ? hasCleanSafetyFlags(result?.safetyFlags) || hasAllowedPublicWebReadonlySafetyFlags(result?.safetyFlags)
    : hasCleanSafetyFlags(result?.safetyFlags);
  if (!providerAllowsSave) {
    throw new Error("Review queue save blocked because safety flags are not clean.");
  }
  for (const candidate of getExecutionCandidates(result)) {
    const candidateAllowsSave = result?.provider === "public-web-preview"
      ? hasCleanSafetyFlags(candidate?.safety) || hasAllowedPublicWebReadonlySafetyFlags(candidate?.safety)
      : hasCleanSafetyFlags(candidate?.safety);
    if (candidate?.safety && !candidateAllowsSave) {
      throw new Error("Review queue save blocked because safety flags are not clean.");
    }
  }
}

function normalizeExecutionResult(execution) {
  return {
    query: execution.result.query,
    querySanitized: execution.result.querySanitized === true,
    provider: execution.provider,
    searchPlanLines: buildSearchPlanLines(execution.result),
    candidateSummaryLines: summarizeCandidates(getExecutionCandidates(execution.result), execution.result.limit),
    safetyFlags: execution.result.safetyFlags,
    complianceNotes: collectComplianceNotes(execution.result),
    reviewQueue: execution.result.reviewQueue || null,
  };
}

export function formatLeadDiscoveryMarkdown(result, options = {}) {
  const normalized = normalizeExecutionResult({
    provider: readString(options.providerLabel || result.provider || "brightdata"),
    result,
  });

  const lines = [
    "# Lead Discovery Dry-run Report",
    "",
    "## Query",
    normalized.query,
    `querySanitized: ${String(normalized.querySanitized === true)}`,
    "",
    "## Provider",
    normalized.provider,
    "",
    "## Execution Mode",
    "dry-run only",
    "",
    "## Search Plan",
    renderList(normalized.searchPlanLines),
    "",
    "## Candidate Summary",
    renderList(normalized.candidateSummaryLines),
    "",
    "## Safety Flags",
    jsonBlock(normalized.safetyFlags),
  ];

  if (result.provider === "public-web-preview") {
    lines.push(
      "",
      "## Public Web Guardrails",
      renderList([
        `allowPublicWebReadonly: ${String(result.publicWebPreview?.allowPublicWebReadonly === true)}`,
        `maxPages: ${result.publicWebPreview?.maxPages ?? DEFAULT_PUBLIC_WEB_MAX_PAGES}`,
        `timeoutMs: ${result.publicWebPreview?.timeoutMs ?? DEFAULT_PUBLIC_WEB_TIMEOUT_MS}`,
        `maxBytes: ${result.publicWebPreview?.maxBytes ?? DEFAULT_PUBLIC_WEB_MAX_BYTES}`,
        "noCookies: true",
        "noLogin: true",
        "noBypass: true",
        "noJsExecution: true",
        "allowedMethods: GET only",
        `allowedContentTypes: ${ALLOWED_PUBLIC_WEB_CONTENT_TYPES.join(", ")}`,
        "deniedSocialDomains: true",
        "smallSmokeOnly: true",
      ])
    );

    if (result.publicWebPreview?.realSearchSmoke === true) {
      lines.push(
        "",
        "## Search Result Normalization",
        renderList([
          `rawResultCount: ${result.publicWebPreview?.normalization?.rawResultCount ?? 0}`,
          `dedupedCandidateCount: ${result.publicWebPreview?.normalization?.dedupedCandidateCount ?? 0}`,
          `duplicateRemovedCount: ${result.publicWebPreview?.normalization?.duplicateRemovedCount ?? 0}`,
          `filteredIntermediateHostCount: ${result.publicWebPreview?.normalization?.filteredIntermediateHostCount ?? 0}`,
          `filteredMarketplaceDirectoryCount: ${result.publicWebPreview?.normalization?.filteredMarketplaceDirectoryCount ?? 0}`,
          `filteredArticleDirectoryCount: ${result.publicWebPreview?.normalization?.filteredArticleDirectoryCount ?? 0}`,
          `filteredGenericProductTitleCount: ${result.publicWebPreview?.normalization?.filteredGenericProductTitleCount ?? 0}`,
          `filteredIntermediateHosts: ${Array.isArray(result.publicWebPreview?.normalization?.filteredIntermediateHosts) && result.publicWebPreview.normalization.filteredIntermediateHosts.length > 0 ? result.publicWebPreview.normalization.filteredIntermediateHosts.join(", ") : "none"}`,
          `filteredMarketplaceDirectoryHosts: ${Array.isArray(result.publicWebPreview?.normalization?.filteredMarketplaceDirectoryHosts) && result.publicWebPreview.normalization.filteredMarketplaceDirectoryHosts.length > 0 ? result.publicWebPreview.normalization.filteredMarketplaceDirectoryHosts.join(", ") : "none"}`,
          "titleCleanupEnabled: true",
          "duckDuckGoRedirectDecoded: true",
          `candidateSitesFetched: ${String(result.publicWebPreview?.candidateSitesFetched === true)}`,
        ])
      );

      lines.push(
        "",
        "## Candidate Quality Scoring",
        renderList([
          "scoringMode: search-results-only-conservative",
          "domainCompanyOverlapTokenized: true",
          "maxScore: 78",
          "genericProductTitleMaxScore: 52",
          "articleDirectoryMaxScore: 55",
          "articleDirectoryPenaltyEnabled: true",
          "intermediateHostFilteringEnabled: true",
          "highPriorityDisabled: true",
          `candidateSitesFetched: ${String(result.publicWebPreview?.candidateSitesFetched === true)}`,
        ])
      );

      lines.push(
        "",
        "## Target Fit Classification",
        renderList([
          "enabled: true",
          "classes: potential_distributor, potential_end_user, manufacturer_or_competitor, article_or_seo_page, marketplace_or_directory, search_intermediate, unknown",
          "distributorKeywordPriority: true",
          "manufacturerRequiresStrongEvidence: true",
          "brokerTradingSupplyTermsPreferDistributor: true",
          "tokenBoundaryMatching: true",
          "phraseBoundaryMatching: true",
          "substringMatchingDisabledForTargetFit: true",
          "endUserKeywordBoundarySafe: true",
        ])
      );

      lines.push(
        "",
        "## Candidate Suppression",
        renderList([
          "enabled: true",
          `suppressedCandidateCount: ${result.publicWebPreview?.suppression?.suppressedCandidateCount ?? 0}`,
          `suppressedReasons: ${Array.isArray(result.publicWebPreview?.suppression?.suppressedReasons) && result.publicWebPreview.suppression.suppressedReasons.length > 0 ? result.publicWebPreview.suppression.suppressedReasons.join(", ") : "none"}`,
          `filteredMarketplaceDirectoryCount: ${result.publicWebPreview?.normalization?.filteredMarketplaceDirectoryCount ?? 0}`,
          `filteredMarketplaceDirectoryHosts: ${Array.isArray(result.publicWebPreview?.normalization?.filteredMarketplaceDirectoryHosts) && result.publicWebPreview.normalization.filteredMarketplaceDirectoryHosts.length > 0 ? result.publicWebPreview.normalization.filteredMarketplaceDirectoryHosts.join(", ") : "none"}`,
        ])
      );

      lines.push(
        "",
        "## Public Web Proxy",
        renderList([
          `proxyEnabled: ${String(result.publicWebPreview?.proxy?.enabled === true)}`,
          `proxySource: ${result.publicWebPreview?.proxy?.source || "none"}`,
          `proxyProtocol: ${result.publicWebPreview?.proxy?.protocol || "n/a"}`,
          `proxyHost: ${result.publicWebPreview?.proxy?.host || "n/a"}`,
          `proxyPort: ${result.publicWebPreview?.proxy?.port || "n/a"}`,
          `proxyAuth: ${String(result.publicWebPreview?.proxy?.auth === true)}`,
        ])
      );

      lines.push(
        "",
        "## Real Search Smoke",
        renderList([
          "enabled: true",
          `searchHost: ${result.publicWebPreview?.searchHost || PUBLIC_WEB_REAL_SEARCH_HOST}`,
          `searchResultsOnly: ${String(result.publicWebPreview?.searchResultsOnly === true)}`,
          `candidateSitesFetched: ${String(result.publicWebPreview?.candidateSitesFetched === true)}`,
          `maxPages: ${result.publicWebPreview?.maxPages ?? 1}`,
          `limit: ${result.limit ?? 3}`,
          "note: Real HTTP was limited to the public search results page only.",
        ])
      );

      lines.push(
        "",
        "## Public Web Audit",
        renderList([
          `requestedUrl: ${result.publicWebPreview?.audit?.requestedUrl || "n/a"}`,
          `finalUrl: ${result.publicWebPreview?.audit?.finalUrl || "n/a"}`,
          `status: ${result.publicWebPreview?.audit?.status ?? "n/a"}`,
          `contentType: ${result.publicWebPreview?.audit?.contentType || "n/a"}`,
          `bytesRead: ${result.publicWebPreview?.audit?.bytesRead ?? "n/a"}`,
          `redirects: ${result.publicWebPreview?.audit?.redirects ?? "n/a"}`,
          `blockedCandidateSiteFetches: ${result.publicWebPreview?.audit?.blockedCandidateSiteFetches ?? 0}`,
        ])
      );
    }
  }

  if (normalized.reviewQueue) {
    lines.push(
      "",
      "## Review Queue",
      renderList([
        `saved: ${String(normalized.reviewQueue.saved === true)}`,
        `path: ${normalized.reviewQueue.path || "n/a"}`,
        `itemsSaved: ${normalized.reviewQueue.itemsSaved ?? 0}`,
      ])
    );
  }

  lines.push(
    "",
    "## Compliance Notes",
    renderList(normalized.complianceNotes),
    "",
    "## Suggested Next Step",
    renderList(buildSuggestedNextStep()),
    ""
  );

  return lines.join("\n");
}

export function parseLeadDiscoveryArgs(argv) {
  const args = [...argv];
  let provider = "mock";
  let limit = 10;
  let maxPages = DEFAULT_PUBLIC_WEB_MAX_PAGES;
  let timeoutMs = DEFAULT_PUBLIC_WEB_TIMEOUT_MS;
  let maxBytes = DEFAULT_PUBLIC_WEB_MAX_BYTES;
  let allowPublicWebReadonly = false;
  let realSearchSmoke = false;
  let saveReviewQueue = false;
  let checkGooglePlacesConfig = false;
  let allowGooglePlacesReadonly = false;
  let realGooglePlacesSmoke = false;
  let country = "";
  let city = "";
  const queryParts = [];

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--provider") {
      provider = normalizeProvider(args[index + 1]);
      index += 1;
      continue;
    }
    if (arg === "--limit") {
      limit = parseInteger(args[index + 1], 10);
      index += 1;
      continue;
    }
    if (arg === "--max-pages") {
      maxPages = parseInteger(args[index + 1], DEFAULT_PUBLIC_WEB_MAX_PAGES);
      index += 1;
      continue;
    }
    if (arg === "--timeout-ms") {
      timeoutMs = parseInteger(args[index + 1], DEFAULT_PUBLIC_WEB_TIMEOUT_MS);
      index += 1;
      continue;
    }
    if (arg === "--max-bytes") {
      maxBytes = parseInteger(args[index + 1], DEFAULT_PUBLIC_WEB_MAX_BYTES);
      index += 1;
      continue;
    }
    if (arg === "--allow-public-web-readonly") {
      allowPublicWebReadonly = true;
      continue;
    }
    if (arg === "--real-search-smoke") {
      realSearchSmoke = true;
      continue;
    }
    if (arg === "--save-review-queue") {
      saveReviewQueue = true;
      continue;
    }
    if (arg === "--check-google-places-config") {
      checkGooglePlacesConfig = true;
      continue;
    }
    if (arg === "--allow-google-places-readonly") {
      allowGooglePlacesReadonly = true;
      continue;
    }
    if (arg === "--real-google-places-smoke") {
      realGooglePlacesSmoke = true;
      continue;
    }
    if (arg === "--country") {
      country = args[index + 1] || "";
      index += 1;
      continue;
    }
    if (arg === "--city") {
      city = args[index + 1] || "";
      index += 1;
      continue;
    }
    if (arg === "--query") {
      queryParts.push(args[index + 1] || "");
      index += 1;
      continue;
    }
    if (arg.startsWith("--")) {
      throw new Error(`unknown argument: ${arg}`);
    }
    queryParts.push(arg);
  }

  const rawQuery = queryParts.join(" ");
  const { query, sanitized: querySanitized } = sanitizeQuery(rawQuery);

  // Config check doesn't need a real query
  const finalQuery = checkGooglePlacesConfig ? (query || "google-places-config-check") : ensureQuery(query);

  return {
    provider,
    limit,
    maxPages,
    timeoutMs,
    maxBytes,
    allowPublicWebReadonly,
    realSearchSmoke,
    saveReviewQueue,
    checkGooglePlacesConfig,
    allowGooglePlacesReadonly,
    realGooglePlacesSmoke,
    country,
    city,
    query: finalQuery,
    querySanitized,
  };
}

function extractSafetyFlagsFromCrmResponse(payload) {
  return payload?.result?.safety || payload?.safety || null;
}

function getExecutionCandidates(result) {
  if (result?.provider === "crm-preview") {
    return Array.isArray(result?.crmPreview?.response?.terminalCandidates)
      ? result.crmPreview.response.terminalCandidates.slice(0, result.limit)
      : [];
  }
  return Array.isArray(result?.candidates) ? result.candidates.slice(0, result.limit) : [];
}

function buildReviewQueueEntry(result, candidate, now = new Date()) {
  const candidateSafetyFlags = candidate?.safety || result.safetyFlags;

  return {
    id: `lrq_${crypto.randomUUID()}`,
    createdAt: now.toISOString(),
    source: "lead-dry-run",
    provider: result.provider,
    query: result.query,
    companyName: readString(candidate?.companyName, "Unknown company"),
    website: readString(candidate?.website, ""),
    country: readString(candidate?.country, result?.crmPreview?.requestBody?.country || ""),
    industry: readString(candidate?.industry, result?.crmPreview?.requestBody?.industry || ""),
    score: extractCandidateScore(candidate),
    decision: extractCandidateDecision(candidate),
    evidenceCount: extractCandidateEvidenceCount(candidate),
    sourceType: readString(candidate?.sourceType, ""),
    rank: typeof candidate?.rank === "number" ? candidate.rank : null,
    domain: readString(candidate?.domain, ""),
    rawTitle: readString(candidate?.rawTitle, ""),
    normalizedTitle: readString(candidate?.normalizedTitle, ""),
    rawUrl: readString(candidate?.rawUrl, ""),
    normalizedUrl: readString(candidate?.normalizedUrl, ""),
    snippet: readString(candidate?.snippet, ""),
    evidenceUrls: Array.isArray(candidate?.evidenceUrls) ? [...candidate.evidenceUrls] : [],
    evidence: Array.isArray(candidate?.evidence) ? candidate.evidence.map((item) => ({ ...item })) : [],
    companyNameConfidence: readString(candidate?.companyNameConfidence, ""),
    companyNameQualityReasons: Array.isArray(candidate?.companyNameQualityReasons) ? [...candidate.companyNameQualityReasons] : [],
    qualityWarnings: Array.isArray(candidate?.qualityWarnings) ? [...candidate.qualityWarnings] : [],
    qualitySignals: candidate?.qualitySignals ? { ...candidate.qualitySignals } : {},
    scoringMode: readString(candidate?.scoringMode, ""),
    highPriorityDisabled: candidate?.highPriorityDisabled === true,
    articleOrDirectoryLike: candidate?.articleOrDirectoryLike === true,
    intermediateHostFiltered: candidate?.intermediateHostFiltered === true,
    marketplaceDirectoryFiltered: candidate?.marketplaceDirectoryFiltered === true,
    genericProductTitleDetected: candidate?.genericProductTitleDetected === true,
    domainCompanyNameMismatch: candidate?.domainCompanyNameMismatch === true,
    domainCompanyOverlapTokenized: candidate?.domainCompanyOverlapTokenized === true,
    targetFit: readString(candidate?.targetFit, ""),
    targetFitReasons: Array.isArray(candidate?.targetFitReasons) ? [...candidate.targetFitReasons] : [],
    targetFitVersion: readString(candidate?.targetFitVersion, ""),
    targetFitMatcherVersion: readString(candidate?.targetFitMatcherVersion, ""),
    tokenBoundaryMatching: candidate?.tokenBoundaryMatching === true,
    phraseBoundaryMatching: candidate?.phraseBoundaryMatching === true,
    suppressed: candidate?.suppressed === true,
    suppressionReasons: Array.isArray(candidate?.suppressionReasons) ? [...candidate.suppressionReasons] : [],
    filteringVersion: readString(candidate?.filteringVersion, ""),
    searchResultsOnly: candidate?.searchResultsOnly === true,
    candidateSitesFetched: candidate?.candidateSitesFetched === true,
    status: "pending_review",
    reviewAction: null,
    reviewedAt: null,
    reviewedBy: null,
    safetyFlags: { ...candidateSafetyFlags },
    localReadOnlyExportSafe: result?.provider === "public-web-preview",
    safetyEvaluationVersion: "local-readonly-export-v1",
    querySanitized: result?.querySanitized === true,
    notes: [],
  };
}

function decodeHtml(value) {
  return String(value || "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

const TITLE_SUFFIX_PATTERNS = [
  /\s*-\s*Home$/i,
  /\s*\|\s*Home$/i,
  /\s*-\s*Official Website$/i,
  /\s*\|\s*Official Website$/i,
  /\s*-\s*Contact Us$/i,
  /\s*\|\s*Contact Us$/i,
];
const GENERIC_TITLE_SEGMENTS = new Set(["home", "contact", "products", "product", "official website", "contact us"]);
const GENERIC_PRODUCT_TITLE_PATTERNS = [
  /\bconveyor belts? supply\b/i,
  /\bconveyor belt suppliers?\b/i,
  /\bmining equipment suppliers?\b/i,
  /\bconveyor belt products?\b/i,
  /\bindustrial conveyor solutions?\b/i,
  /\brubber conveyor belt manufacturer\b/i,
  /\bbest conveyor belt distributors?\b/i,
  /\bsuppliers?\b/i,
  /\bdistributors?\b/i,
  /\bproducts?\b/i,
  /\bsolutions?\b/i,
  /\bservices?\b/i,
];
const INDUSTRY_KEYWORDS = ["mining", "conveyor", "belt", "industrial", "quarry", "cement", "materials"];
const BUSINESS_KEYWORDS = ["supplier", "suppliers", "distributor", "distributors", "manufacturer", "manufacturers", "supply"];
const DIRECTORY_OR_ARTICLE_KEYWORDS = ["directory", "directories", "news", "blog", "article", "top 10", "best"];
const SEARCH_ENGINE_OR_INTERMEDIATE_HOSTS = new Set([
  "duckduckgo.com",
  "www.duckduckgo.com",
  "html.duckduckgo.com",
  "google.com",
  "www.google.com",
  "bing.com",
  "www.bing.com",
  "yahoo.com",
  "search.yahoo.com",
  "yandex.com",
  "baidu.com",
  "ask.com",
  "search.brave.com",
]);
const ARTICLE_OR_DIRECTORY_PATTERNS = [
  /\ba practical \d{4}( guide)?\b/i,
  /\btop 10\b/i,
  /\bbest\b/i,
  /\bcomplete guide\b/i,
  /\bbuyer['’]?s guide\b/i,
  /\bbuying guide\b/i,
  /\bdirectory\b/i,
  /\blist of\b/i,
  /\bwhere to buy\b/i,
  /\bfor sale\b/i,
  /\bprice\b/i,
  /\bnear me\b/i,
  /\bmarketplace\b/i,
  /\byellow pages\b/i,
  /\bblog\b/i,
  /\bnews\b/i,
  /\barticle\b/i,
];
const MARKETPLACE_OR_DIRECTORY_HOST_PATTERNS = [
  /(^|\.)alibaba\.com$/i,
  /(^|\.)made-in-china\.com$/i,
  /(^|\.)globalsources\.com$/i,
  /(^|\.)indiamart\.com$/i,
  /(^|\.)tradeindia\.com$/i,
  /(^|\.)europages\.com$/i,
  /yellowpages/i,
  /(^|\.)yelp\./i,
  /(^|\.)kompass\./i,
  /(^|\.)dnb\.com$/i,
  /(^|\.)zoominfo\.com$/i,
  /(^|\.)crunchbase\.com$/i,
  /(^|\.)exporthub\.com$/i,
  /(^|\.)tradekey\.com$/i,
  /(^|\.)go4worldbusiness\.com$/i,
  /businesslist/i,
  /(^|\.)africanadvice\.com$/i,
  /(^|\.)cybo\.com$/i,
  /hotfrog/i,
  /cylex/i,
  /(^|\.)fyple\.com$/i,
];
const DISTRIBUTOR_KEYWORDS = [
  "distributor",
  "distributors",
  "supplier",
  "suppliers",
  "supply",
  "supplies",
  "trading",
  "traders",
  "broker",
  "brokers",
  "industrial supply",
  "mining supplies",
  "conveyor supplies",
  "belt supplies",
  "equipment supplies",
  "stockist",
  "reseller",
  "wholesaler",
  "dealer",
  "agents",
];
const END_USER_KEYWORDS = ["mine", "mining operations", "cement plant", "quarry", "port", "terminal", "steel plant", "power plant"];
const MANUFACTURER_KEYWORDS = ["manufacturer", "manufacturers", "manufacturing", "factory", "producer", "oem", "export manufacturer", "rubber products manufacturer", "conveyor belt manufacturer", "made in china", "industrial manufacturer"];
const STRONG_MANUFACTURER_PATTERNS = [
  /\bmanufacturer of\b/i,
  /\bfactory\b/i,
  /\boem\b/i,
  /\bproducer of\b/i,
  /\bconveyor belt manufacturer\b/i,
  /\brubber products manufacturer\b/i,
  /\bindustrial manufacturer\b/i,
  /\bmanufacturing company\b/i,
];

export function normalizeSearchResultTitle(title) {
  let normalized = readString(title).replace(/\s+/g, " ").trim();
  for (const pattern of TITLE_SUFFIX_PATTERNS) {
    normalized = normalized.replace(pattern, "").trim();
  }
  const segments = normalized.split(/\s*[-|]\s*/).map((segment) => segment.trim()).filter(Boolean);
  if (segments.length >= 2 && GENERIC_TITLE_SEGMENTS.has(segments[0].toLowerCase()) && segments[1].length > 2) {
    return segments[1];
  }
  if (segments.length >= 3 && /products?/i.test(segments[1])) {
    return segments[0];
  }
  return normalized;
}

function isWeakCompanyName(value) {
  const normalized = readString(value).toLowerCase();
  return normalized.length < 3 || GENERIC_TITLE_SEGMENTS.has(normalized);
}

function tokenizeForMatch(value) {
  return readString(value)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .map((token) => token.trim())
    .filter((token) => token.length >= 3);
}

export function normalizeKeywordText(text) {
  return readString(text)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[-/|_]+/g, " ")
    .replace(/[^a-z0-9.\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenizeKeywordText(text) {
  return normalizeKeywordText(text)
    .split(/\s+/)
    .map((token) => token.trim())
    .filter(Boolean);
}

export function hasTokenKeyword(text, keyword) {
  const keywordToken = normalizeKeywordText(keyword);
  if (!keywordToken || keywordToken.includes(" ")) return false;
  return tokenizeKeywordText(text).includes(keywordToken);
}

export function hasPhraseKeyword(text, phrase) {
  const phraseTokens = tokenizeKeywordText(phrase);
  if (phraseTokens.length === 0) return false;
  const textTokens = tokenizeKeywordText(text);
  if (phraseTokens.length === 1) {
    return textTokens.includes(phraseTokens[0]);
  }
  for (let index = 0; index <= textTokens.length - phraseTokens.length; index += 1) {
    const window = textTokens.slice(index, index + phraseTokens.length);
    if (window.join(" ") === phraseTokens.join(" ")) {
      return true;
    }
  }
  return false;
}

export function isGenericProductTitle(title) {
  const normalized = readString(title);
  if (!normalized) return true;
  return GENERIC_PRODUCT_TITLE_PATTERNS.some((pattern) => pattern.test(normalized));
}

export function isSearchEngineOrIntermediateHost(domain) {
  return SEARCH_ENGINE_OR_INTERMEDIATE_HOSTS.has(readString(domain).toLowerCase());
}

export function isArticleOrDirectoryTitle(title, snippet = "") {
  const normalizedTitle = readString(title);
  const normalizedSnippet = readString(snippet);
  return ARTICLE_OR_DIRECTORY_PATTERNS.some((pattern) => pattern.test(normalizedTitle) || pattern.test(normalizedSnippet));
}

export function isMarketplaceOrDirectoryHost(domain) {
  const normalized = readString(domain).toLowerCase();
  return MARKETPLACE_OR_DIRECTORY_HOST_PATTERNS.some((pattern) => pattern.test(normalized));
}

function hasKeywordMatch(value, keywords) {
  const normalized = readString(value).toLowerCase();
  return keywords.some((keyword) => normalized.includes(keyword));
}

function matchKeywordSet(text, keywords) {
  return keywords.some((keyword) => (
    normalizeKeywordText(keyword).includes(" ")
      ? hasPhraseKeyword(text, keyword)
      : hasTokenKeyword(text, keyword)
  ));
}

const DOMAIN_NOISE_TOKENS = new Set([
  "www", "co", "za", "com", "net", "org", "ltd", "limited", "inc",
  "group", "company", "pty", "holdings", "holding", "corp", "corporation",
  "south", "africa", "au", "uk", "de", "fr", "it", "es", "br", "in",
  "cn", "jp", "kr", "sg", "nz", "ca", "mx", "us", "eu",
]);

function getDomainBodyTokens(domain) {
  return readString(domain)
    .toLowerCase()
    .replace(/\.[a-z]+$/g, "")
    .split(/[^a-z0-9]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !DOMAIN_NOISE_TOKENS.has(t));
}

function getSignificantCompanyTokens(companyName) {
  return tokenizeForMatch(companyName)
    .filter((t) => !DOMAIN_NOISE_TOKENS.has(t));
}

function hasDomainCompanyTokenOverlap(domain, companyName) {
  const domainTokens = getDomainBodyTokens(domain);
  const companyTokens = getSignificantCompanyTokens(companyName);

  if (companyTokens.length === 0 || domainTokens.length === 0) return false;

  // Strategy 1: all company tokens concatenated appear as substring
  // of a domain body token, or vice versa
  const concatenatedCompany = companyTokens.join("");
  for (const dt of domainTokens) {
    if (dt.includes(concatenatedCompany) || concatenatedCompany.includes(dt)) {
      return true;
    }
  }

  // Strategy 2: every company token appears as substring within domain body tokens
  const allCompanyTokensFound = companyTokens.every((ct) =>
    domainTokens.some((dt) => dt.includes(ct))
  );
  if (allCompanyTokensFound) return true;

  // Strategy 3: exact token match fallback
  return companyTokens.some((token) => domainTokens.includes(token));
}

export function classifyTargetFit(candidate) {
  const combinedText = [candidate.normalizedTitle, candidate.snippet, candidate.domain].map((value) => readString(value)).join(" ");
  const reasons = [];
  const hasDistributorTerms = matchKeywordSet(combinedText, DISTRIBUTOR_KEYWORDS);
  const hasEndUserTerms = matchKeywordSet(combinedText, END_USER_KEYWORDS);
  const hasManufacturerTerms = matchKeywordSet(combinedText, MANUFACTURER_KEYWORDS);
  const manufacturerEvidenceText = [candidate.normalizedTitle, candidate.snippet].map((value) => readString(value)).join(" ");
  const hasStrongManufacturerEvidence = STRONG_MANUFACTURER_PATTERNS.some((pattern) => pattern.test(readString(candidate.normalizedTitle)) || pattern.test(readString(candidate.snippet)))
    || hasPhraseKeyword(manufacturerEvidenceText, "manufacturer of")
    || hasPhraseKeyword(manufacturerEvidenceText, "conveyor belt manufacturer")
    || hasPhraseKeyword(manufacturerEvidenceText, "rubber conveyor belt manufacturer")
    || hasPhraseKeyword(manufacturerEvidenceText, "industrial manufacturer")
    || hasPhraseKeyword(manufacturerEvidenceText, "oem conveyor belt producer")
    || hasPhraseKeyword(manufacturerEvidenceText, "rubber products manufacturer");
  if (candidate.marketplaceDirectoryFiltered === true || isMarketplaceOrDirectoryHost(candidate.domain)) {
    reasons.push("marketplace_or_directory_host");
    return { targetFit: "marketplace_or_directory", targetFitReasons: reasons };
  }
  if (candidate.intermediateHostFiltered === true || isSearchEngineOrIntermediateHost(candidate.domain)) {
    reasons.push("search_intermediate_host");
    return { targetFit: "search_intermediate", targetFitReasons: reasons };
  }
  if (candidate.articleOrDirectoryLike === true) {
    reasons.push("article_or_seo_title");
    return { targetFit: "article_or_seo_page", targetFitReasons: reasons };
  }
  if (hasDistributorTerms) {
    reasons.push("matched_distributor_terms");
    return { targetFit: "potential_distributor", targetFitReasons: reasons };
  }
  if (hasManufacturerTerms && hasStrongManufacturerEvidence) {
    reasons.push("strong_manufacturer_terms_detected");
    return { targetFit: "manufacturer_or_competitor", targetFitReasons: reasons };
  }
  if (hasEndUserTerms) {
    reasons.push("end_user_keywords_detected");
    return { targetFit: "potential_end_user", targetFitReasons: reasons };
  }
  return { targetFit: "unknown", targetFitReasons: reasons };
}

export function shouldSuppressCandidate(candidate) {
  const reasons = [];
  if (candidate.articleOrDirectoryLike === true && candidate.companyNameConfidence === "low") reasons.push("article_low_confidence");
  if (candidate.genericProductTitleDetected === true && candidate.domainCompanyNameMismatch === true) reasons.push("generic_title_with_domain_mismatch");
  if (candidate.targetFit === "manufacturer_or_competitor" && candidate.companyNameConfidence === "low") reasons.push("manufacturer_low_confidence");
  if (candidate.targetFit === "article_or_seo_page") reasons.push("article_or_seo_page");
  if (candidate.targetFit === "marketplace_or_directory") reasons.push("marketplace_or_directory");
  if ((candidate.score ?? 0) < 55) reasons.push("score_below_threshold");
  if (!readString(candidate.domain)) reasons.push("missing_domain");
  if (!readString(candidate.website)) reasons.push("missing_website");
  return {
    suppressed: reasons.length > 0,
    suppressionReasons: reasons,
  };
}

function assessCompanyNameQuality(candidate) {
  const reasons = [];
  const warnings = [];
  const genericTitleDetected = isGenericProductTitle(candidate.normalizedTitle);
  const titleTooShort = isWeakCompanyName(candidate.companyName);
  const industryKeywordMatched = hasKeywordMatch(candidate.snippet, INDUSTRY_KEYWORDS);
  const businessKeywordMatched = hasKeywordMatch(candidate.snippet, BUSINESS_KEYWORDS);
  const domainNameMatched = hasDomainCompanyTokenOverlap(candidate.domain, candidate.companyName);
  const directoryOrArticleLike = isArticleOrDirectoryTitle(candidate.normalizedTitle, candidate.snippet) || hasKeywordMatch(candidate.normalizedTitle, DIRECTORY_OR_ARTICLE_KEYWORDS);

  if (genericTitleDetected) {
    warnings.push("generic_product_category_title");
  }
  if (titleTooShort) {
    warnings.push("title_too_short_for_reliable_company_name");
  }
  if (!readString(candidate.snippet)) {
    warnings.push("snippet_missing");
  }
  if (!domainNameMatched) {
    warnings.push("domain_company_name_mismatch");
  }
  if (directoryOrArticleLike) {
    warnings.push("title_looks_like_directory_or_article");
  }

  if (!genericTitleDetected && !titleTooShort) {
    reasons.push("title_looks_like_company_name");
  }
  if (domainNameMatched) {
    reasons.push("domain_matches_company_name");
  }
  if (industryKeywordMatched) {
    reasons.push("snippet_contains_industry_terms");
  }
  if (businessKeywordMatched) {
    reasons.push("snippet_contains_business_terms");
  }

  let confidence = "medium";
  if (genericTitleDetected || titleTooShort || directoryOrArticleLike || (!domainNameMatched && !readString(candidate.snippet))) {
    confidence = "low";
  } else if (domainNameMatched && businessKeywordMatched && !directoryOrArticleLike && !genericTitleDetected) {
    confidence = "high";
  }

  return {
    companyNameConfidence: confidence,
    companyNameQualityReasons: reasons,
    qualityWarnings: warnings,
    qualitySignals: {
      hasDomain: readString(candidate.domain) !== "",
      hasSnippet: readString(candidate.snippet) !== "",
      industryKeywordMatched,
      businessKeywordMatched,
      domainNameMatched,
      genericTitleDetected,
      titleTooShort,
      directoryOrArticleLike,
    },
  };
}

function normalizePublicWebUrl(url) {
  try {
    return new URL(url);
  } catch {
    throw new Error(`invalid public web URL: ${url}`);
  }
}

export function normalizeSearchResultUrl(url) {
  const parsed = normalizePublicWebUrl(url);
  let resolvedUrl = parsed;
  if (parsed.pathname.startsWith("/l/")) {
    const uddg = parsed.searchParams.get("uddg");
    if (!uddg) {
      if (isSearchEngineOrIntermediateHost(parsed.hostname)) {
        throw new Error(`public-web-preview filtered intermediate host: ${parsed.hostname.toLowerCase()}`);
      }
      throw new Error(`invalid search result redirect URL: ${url}`);
    }
    resolvedUrl = normalizePublicWebUrl(uddg);
  }
  if (resolvedUrl.protocol !== "http:" && resolvedUrl.protocol !== "https:") {
    throw new Error(`public-web-preview blocked URL: ${resolvedUrl.toString()}`);
  }
  resolvedUrl.hash = "";
  const normalizedUrl = resolvedUrl.toString();
  if (isSearchEngineOrIntermediateHost(resolvedUrl.hostname)) {
    throw new Error(`public-web-preview filtered intermediate host: ${resolvedUrl.hostname.toLowerCase()}`);
  }
  if (isDeniedPublicWebUrl(normalizedUrl)) {
    throw new Error(`public-web-preview blocked URL: ${normalizedUrl}`);
  }
  return {
    rawUrl: readString(url),
    normalizedUrl,
    domain: resolvedUrl.hostname.toLowerCase(),
    displayUrl: `${resolvedUrl.protocol}//${resolvedUrl.hostname}`,
  };
}

function redactProxyInfo(proxyUrl, source) {
  const normalized = normalizePublicWebUrl(proxyUrl);
  return {
    enabled: true,
    source,
    protocol: normalized.protocol.replace(/:$/, ""),
    host: normalized.hostname,
    port: normalized.port || (normalized.protocol === "https:" ? "443" : "80"),
    auth: normalized.username !== "" || normalized.password !== "",
  };
}

async function createPublicWebProxyDispatcher(proxyUrl) {
  let undiciModule;
  try {
    undiciModule = await import("undici");
  } catch {
    throw new Error("Node fetch proxy support requires undici ProxyAgent, but undici is not available.");
  }
  if (typeof undiciModule?.ProxyAgent !== "function") {
    throw new Error("Node fetch proxy support requires undici ProxyAgent, but undici is not available.");
  }
  return new undiciModule.ProxyAgent(proxyUrl);
}

async function resolveUndiciFetch() {
  let undiciModule;
  try {
    undiciModule = await import("undici");
  } catch {
    throw new Error("Node fetch proxy support requires undici ProxyAgent, but undici is not available.");
  }
  if (typeof undiciModule?.fetch !== "function") {
    throw new Error("Node fetch proxy support requires undici fetch, but undici is not available.");
  }
  return undiciModule.fetch;
}

async function resolvePublicWebProxyConfig(env = process.env) {
  for (const source of PUBLIC_WEB_PROXY_ENV_ORDER) {
    const rawValue = readString(env?.[source]);
    if (!rawValue) continue;
    let normalized;
    try {
      normalized = normalizePublicWebUrl(rawValue);
    } catch {
      throw new Error(`Invalid ${source} value for public-web-preview proxy configuration.`);
    }
    const protocol = normalized.protocol.toLowerCase();
    if (source === "ALL_PROXY" && protocol.startsWith("socks")) {
      throw new Error("SOCKS proxy is not supported by current public-web-preview fetch. Please set HTTPS_PROXY to an http proxy URL.");
    }
    if (protocol !== "http:" && protocol !== "https:") {
      throw new Error(`${source} must use an http or https proxy URL for public-web-preview.`);
    }
    return {
      dispatcher: await createPublicWebProxyDispatcher(normalized.toString()),
      info: redactProxyInfo(normalized.toString(), source),
    };
  }

  return {
    dispatcher: null,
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

function isDeniedPublicWebUrl(url) {
  const normalized = normalizePublicWebUrl(url);
  const host = normalized.hostname.toLowerCase();
  const full = normalized.toString().toLowerCase();
  if (DENIED_PUBLIC_WEB_HOSTS.includes(host)) return true;
  if (DENIED_PUBLIC_WEB_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`))) return true;
  return DENIED_PUBLIC_WEB_URL_KEYWORDS.some((keyword) => full.includes(keyword));
}

function resolvePublicWebGuardrails(options = {}) {
  return {
    maxPages: parsePublicWebPositiveInteger(options.maxPages, DEFAULT_PUBLIC_WEB_MAX_PAGES, MAX_PUBLIC_WEB_MAX_PAGES, "max-pages"),
    timeoutMs: parsePublicWebPositiveInteger(options.timeoutMs, DEFAULT_PUBLIC_WEB_TIMEOUT_MS, MAX_PUBLIC_WEB_TIMEOUT_MS, "timeout-ms"),
    maxBytes: parsePublicWebPositiveInteger(options.maxBytes, DEFAULT_PUBLIC_WEB_MAX_BYTES, MAX_PUBLIC_WEB_MAX_BYTES, "max-bytes"),
  };
}

function resolvePublicWebSmokeOptions(options = {}) {
  const guardrails = resolvePublicWebGuardrails(options);
  const realSearchSmoke = options.realSearchSmoke === true;
  const limit = normalizePublicWebLimit(options.limit);

  if (realSearchSmoke) {
    if (guardrails.maxPages > 1) {
      throw new Error("public-web-preview real-search-smoke requires max-pages to be 1 or less");
    }
    if (limit > 3) {
      throw new Error("public-web-preview real-search-smoke requires limit to be 3 or less");
    }
  }

  return {
    ...guardrails,
    limit,
    realSearchSmoke,
  };
}

function stripHtml(value) {
  return decodeHtml(String(value || "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

function normalizePublicWebLimit(limit) {
  const parsed = parseInteger(limit, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return 10;
  }
  if (parsed > 10) {
    throw new Error("public-web-preview limit must be 10 or less");
  }
  return parsed;
}

function ensurePublicWebPreviewEnabled(options = {}) {
  if (String(process.env.OPENCLAW_ENABLE_PUBLIC_WEB_PREVIEW).toLowerCase() !== "true") {
    throw new Error("public-web-preview is disabled. Set OPENCLAW_ENABLE_PUBLIC_WEB_PREVIEW=true first.");
  }
  if (options.allowPublicWebReadonly !== true) {
    throw new Error("public-web-preview requires --allow-public-web-readonly.");
  }
}

function resolveContentType(headers) {
  if (!headers) return "";
  if (typeof headers.get === "function") {
    return String(headers.get("content-type") || "").toLowerCase();
  }
  if (typeof headers === "object") {
    return String(headers["content-type"] || headers["Content-Type"] || "").toLowerCase();
  }
  return "";
}

function assertAllowedPublicWebContentType(contentType) {
  const normalized = String(contentType || "").toLowerCase();
  if (!normalized) {
    throw new Error("public-web-preview response is missing content-type");
  }
  if (normalized.startsWith("image/") || normalized.startsWith("video/")) {
    throw new Error(`public-web-preview blocked content-type: ${normalized}`);
  }
  if (DENIED_PUBLIC_WEB_CONTENT_TYPES.some((value) => normalized.startsWith(value))) {
    throw new Error(`public-web-preview blocked content-type: ${normalized}`);
  }
  if (!ALLOWED_PUBLIC_WEB_CONTENT_TYPES.some((value) => normalized.startsWith(value))) {
    throw new Error(`public-web-preview blocked content-type: ${normalized}`);
  }
}

async function responseBodyToText(response, maxBytes) {
  if (typeof response.arrayBuffer === "function") {
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.byteLength > maxBytes) {
      throw new Error(`public-web-preview blocked response larger than max-bytes=${maxBytes}`);
    }
    return buffer.toString("utf8");
  }
  if (typeof response.text === "function") {
    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > maxBytes) {
      throw new Error(`public-web-preview blocked response larger than max-bytes=${maxBytes}`);
    }
    return text;
  }
  throw new Error("public-web-preview response body is unreadable");
}

export async function fetchPublicWebDocument(url, options = {}) {
  let fetchImpl = options.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    throw new Error("fetch is not available in this Node runtime");
  }
  const method = readString(options.method || "GET", "GET").toUpperCase();
  if (method !== "GET") {
    throw new Error("public-web-preview allows GET only");
  }

  const guardrails = resolvePublicWebGuardrails(options);
  let currentUrl = normalizePublicWebUrl(url).toString();
  let redirectsRemaining = 2;
  const allowedHosts = Array.isArray(options.allowedHosts) ? options.allowedHosts.map((host) => String(host).toLowerCase()) : null;
  const requestedUrl = currentUrl;
  let redirects = 0;
  const dispatcher = options.dispatcher || null;
  if (dispatcher && !options.fetchImpl) {
    fetchImpl = await resolveUndiciFetch();
  }

  while (true) {
    if (isDeniedPublicWebUrl(currentUrl)) {
      throw new Error(`public-web-preview blocked URL: ${currentUrl}`);
    }
    if (allowedHosts && allowedHosts.length > 0) {
      const currentHost = normalizePublicWebUrl(currentUrl).hostname.toLowerCase();
      if (!allowedHosts.includes(currentHost)) {
        throw new Error(`public-web-preview blocked host: ${currentHost}`);
      }
    }

    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timeout = controller
      ? setTimeout(() => controller.abort(new Error(`public-web-preview timeout after ${guardrails.timeoutMs}ms`)), guardrails.timeoutMs)
      : null;

    let response;
    try {
      response = await fetchImpl(currentUrl, {
        method: "GET",
        redirect: "manual",
        headers: {
          "user-agent": "OpenClaw public-web-preview/0.1",
          "accept": "text/html,text/plain;q=0.9",
        },
        dispatcher,
        signal: controller?.signal,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const cause = error?.cause?.code || error?.cause?.message || "";
      throw new Error(`public-web-preview request failed for ${currentUrl}: ${message}${cause ? ` (cause: ${cause})` : ""}`);
    } finally {
      if (timeout) clearTimeout(timeout);
    }

    const location = response?.headers?.get?.("location") || response?.headers?.location;
    if (response.status >= 300 && response.status < 400 && location) {
      if (redirectsRemaining <= 0) {
        throw new Error(`public-web-preview blocked redirect chain longer than 2 for ${currentUrl}`);
      }
      currentUrl = new URL(location, currentUrl).toString();
      redirectsRemaining -= 1;
      redirects += 1;
      continue;
    }

    if (!response.ok) {
      throw new Error(`public-web-preview request failed with status ${response.status} for ${currentUrl}`);
    }

    const contentType = resolveContentType(response.headers);
    assertAllowedPublicWebContentType(contentType);
    const text = await responseBodyToText(response, guardrails.maxBytes);
    return {
      requestedUrl,
      url: currentUrl,
      status: response.status,
      redirects,
      contentType,
      bytesRead: Buffer.byteLength(text, "utf8"),
      text,
    };
  }
}

function extractSearchResultsFromHtml(html) {
  const results = [];
  const blocks = String(html || "").split(/<a[^>]+class="[^"]*result__a[^"]*"/i);
  for (let index = 1; index < blocks.length; index += 1) {
    const block = `<a class="result__a"${blocks[index]}`;
    const hrefMatch = block.match(/href="([^"]+)"/i);
    const titleMatch = block.match(/>([\s\S]*?)<\/a>/i);
    if (!hrefMatch || !titleMatch) continue;
    const snippetMatch = block.match(/class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>|class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    results.push({
      rawTitle: stripHtml(titleMatch[1]),
      rawUrl: decodeHtml(hrefMatch[1]),
      snippet: stripHtml(snippetMatch?.[1] || snippetMatch?.[2] || ""),
      rank: results.length + 1,
    });
  }
  return results;
}

function deriveCompanyNameFromTitle(normalizedTitle) {
  const segments = normalizedTitle.split(/\s*[-|]\s*/).map((segment) => segment.trim()).filter(Boolean);
  if (segments.length >= 3 && /products?/i.test(segments[1]) && !isWeakCompanyName(segments[0])) {
    return segments[0];
  }
  if (segments.length >= 2 && !isWeakCompanyName(segments[0])) {
    return segments[0];
  }
  if (!isWeakCompanyName(normalizedTitle)) {
    return normalizedTitle;
  }
  return normalizedTitle;
}

export function scorePublicSearchCandidate(candidate) {
  let score = 0;
  const qualitySignals = candidate.qualitySignals || {};
  if (qualitySignals.hasDomain && readString(candidate.normalizedUrl)) score += 50;
  if (readString(candidate.normalizedTitle)) score += 8;
  if (qualitySignals.hasSnippet) score += 8;
  if (qualitySignals.industryKeywordMatched) score += 5;
  if (qualitySignals.businessKeywordMatched) score += 5;
  if (qualitySignals.domainNameMatched) score += 5;

  if (qualitySignals.genericTitleDetected) score -= 18;
  if (qualitySignals.titleTooShort) score -= 15;
  if (!qualitySignals.hasSnippet) score -= 8;
  if (qualitySignals.directoryOrArticleLike) score -= 15;
  if (!qualitySignals.domainNameMatched) score -= 10;

  score = Math.max(0, Math.min(78, score));
  if (qualitySignals.genericTitleDetected) {
    score = Math.min(score, 52);
  }
  if (qualitySignals.directoryOrArticleLike) {
    score = Math.min(score, 55);
  }
  if (candidate.companyNameConfidence === "low") {
    score = Math.min(score, 60);
  }
  return score;
}

export function dedupeSearchResults(results) {
  const deduped = [];
  const seen = new Set();
  for (const result of Array.isArray(results) ? results : []) {
    const key = readString(result.domain) || readString(result.normalizedUrl);
    if (!key) {
      deduped.push(result);
      continue;
    }
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(result);
  }
  return {
    results: deduped,
    rawResultCount: Array.isArray(results) ? results.length : 0,
    dedupedCount: deduped.length,
    duplicateRemovedCount: Math.max(0, (Array.isArray(results) ? results.length : 0) - deduped.length),
  };
}

async function runPublicWebPreviewProvider(options = {}) {
  ensurePublicWebPreviewEnabled(options);
  const smokeOptions = resolvePublicWebSmokeOptions(options);
  const limit = smokeOptions.limit;
  const query = ensureQuery(options.query);
  const country = inferCountryFromQuery(query);
  const industry = inferIndustryFromQuery(query);
  const hasCustomFetchImpl = typeof options.fetchImpl === "function";
  const fetchImpl = hasCustomFetchImpl ? options.fetchImpl : globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    throw new Error("fetch is not available in this Node runtime");
  }

  const stubCandidates = [
    {
      rank: 1,
      rawTitle: "Home - Belt Brokers",
      normalizedTitle: "Belt Brokers",
      companyName: "Belt Brokers",
      rawUrl: "https://example-distributor.co.za",
      normalizedUrl: "https://example-distributor.co.za/",
      domain: "example-distributor.co.za",
      displayUrl: "https://example-distributor.co.za",
      website: "https://example-distributor.co.za",
      country,
      industry,
      snippet: "Conveyor belt distributor serving South Africa.",
      companyNameConfidence: "high",
    companyNameQualityReasons: ["title_looks_like_company_name", "snippet_contains_industry_terms", "snippet_contains_business_terms"],
    qualityWarnings: [],
      qualitySignals: {
        hasDomain: true,
        hasSnippet: true,
        industryKeywordMatched: true,
        businessKeywordMatched: true,
        domainNameMatched: false,
        genericTitleDetected: false,
        titleTooShort: false,
        directoryOrArticleLike: false,
      },
      score: 68,
      articleOrDirectoryLike: false,
      intermediateHostFiltered: false,
      marketplaceDirectoryFiltered: false,
      genericProductTitleDetected: false,
      domainCompanyNameMismatch: true,
      domainCompanyOverlapTokenized: true,
      targetFit: "potential_distributor",
      targetFitReasons: ["distributor_or_supply_keywords_detected"],
      targetFitVersion: "target-fit-v2",
      targetFitMatcherVersion: "token-boundary-v1",
      tokenBoundaryMatching: true,
      phraseBoundaryMatching: true,
      suppressed: false,
      suppressionReasons: [],
      decision: "needs_more_evidence",
      evidenceCount: 1,
      evidenceUrls: ["https://example-distributor.co.za/"],
      evidence: [{
        type: "search_result",
        rank: 1,
        title: "Belt Brokers",
        url: "https://example-distributor.co.za/",
        domain: "example-distributor.co.za",
        snippet: "Conveyor belt distributor serving South Africa.",
      }],
      contactPageUrl: "",
      sourceType: "public_search_result_stub",
      scoringMode: "search-results-only-conservative",
      highPriorityDisabled: true,
      filteringVersion: "public-web-filtering-v2",
      searchResultsOnly: true,
      candidateSitesFetched: false,
      safety: {
        realHttpCalled: false,
        externalReadOnly: true,
        publicWebOnly: true,
        searchResultsOnly: true,
        candidateSitesFetched: false,
        noLogin: true,
        noBypass: true,
        databaseWritten: false,
        emailSent: false,
        snovioWritten: false,
        campaignCreated: false,
        crmApplied: false,
      },
    },
    {
      rank: 2,
      rawTitle: "BeltOps Johannesburg - Official Website",
      normalizedTitle: "BeltOps Johannesburg",
      companyName: "BeltOps Johannesburg",
      rawUrl: "https://beltops.example",
      normalizedUrl: "https://beltops.example/",
      domain: "beltops.example",
      displayUrl: "https://beltops.example",
      website: "https://beltops.example",
      country,
      industry,
      snippet: "Industrial conveyor supplier in Johannesburg.",
      companyNameConfidence: "medium",
      companyNameQualityReasons: ["title_looks_like_company_name", "snippet_contains_industry_terms", "snippet_contains_business_terms"],
      qualityWarnings: ["domain_company_name_mismatch"],
      qualitySignals: {
        hasDomain: true,
        hasSnippet: true,
        industryKeywordMatched: true,
        businessKeywordMatched: true,
        domainNameMatched: false,
        genericTitleDetected: false,
        titleTooShort: false,
        directoryOrArticleLike: false,
      },
      score: 68,
      articleOrDirectoryLike: false,
      intermediateHostFiltered: false,
      marketplaceDirectoryFiltered: false,
      genericProductTitleDetected: false,
      domainCompanyNameMismatch: true,
      domainCompanyOverlapTokenized: true,
      targetFit: "potential_distributor",
      targetFitReasons: ["distributor_or_supply_keywords_detected"],
      targetFitVersion: "target-fit-v2",
      targetFitMatcherVersion: "token-boundary-v1",
      tokenBoundaryMatching: true,
      phraseBoundaryMatching: true,
      suppressed: false,
      suppressionReasons: [],
      decision: "needs_more_evidence",
      evidenceCount: 1,
      evidenceUrls: ["https://beltops.example/"],
      evidence: [{
        type: "search_result",
        rank: 2,
        title: "BeltOps Johannesburg",
        url: "https://beltops.example/",
        domain: "beltops.example",
        snippet: "Industrial conveyor supplier in Johannesburg.",
      }],
      contactPageUrl: "",
      sourceType: "public_search_result_stub",
      scoringMode: "search-results-only-conservative",
      highPriorityDisabled: true,
      filteringVersion: "public-web-filtering-v2",
      targetFitVersion: "target-fit-v2",
      searchResultsOnly: true,
      candidateSitesFetched: false,
      safety: {
        realHttpCalled: false,
        externalReadOnly: true,
        publicWebOnly: true,
        searchResultsOnly: true,
        candidateSitesFetched: false,
        noLogin: true,
        noBypass: true,
        databaseWritten: false,
        emailSent: false,
        snovioWritten: false,
        campaignCreated: false,
        crmApplied: false,
      },
    },
  ].slice(0, limit);

  if (smokeOptions.realSearchSmoke !== true) {
    return {
      provider: "public-web-preview",
      query,
      limit,
      saveReviewQueue: options.saveReviewQueue === true,
      safetyFlags: {
        realHttpCalled: false,
        externalReadOnly: true,
        publicWebOnly: true,
        searchResultsOnly: true,
        candidateSitesFetched: false,
        noLogin: true,
        noBypass: true,
        databaseWritten: false,
        emailSent: false,
        snovioWritten: false,
        campaignCreated: false,
        crmApplied: false,
      },
      complianceNotes: [
        "public web read-only only",
        "stubbed fetch only until --real-search-smoke is explicitly enabled.",
        "no login pages",
        "no CAPTCHA bypass",
        "no private personal pages",
      ],
      candidates: stubCandidates,
      publicWebPreview: {
        searchBaseUrl: PUBLIC_WEB_SEARCH_BASE_URL,
        allowPublicWebReadonly: true,
        envEnabled: true,
        realSearchSmoke: false,
        searchResultsOnly: true,
        candidateSitesFetched: false,
        searchHost: PUBLIC_WEB_REAL_SEARCH_HOST,
        maxPages: smokeOptions.maxPages,
        timeoutMs: smokeOptions.timeoutMs,
        maxBytes: smokeOptions.maxBytes,
        country,
        industry,
        normalization: {
          rawResultCount: stubCandidates.length,
          dedupedCandidateCount: stubCandidates.length,
          duplicateRemovedCount: 0,
          filteredIntermediateHostCount: 0,
          filteredMarketplaceDirectoryCount: 0,
          filteredArticleDirectoryCount: 0,
          filteredGenericProductTitleCount: 0,
          filteredIntermediateHosts: [],
          filteredMarketplaceDirectoryHosts: [],
        },
        suppression: {
          suppressedCandidateCount: 0,
          suppressedReasons: [],
          suppressedCandidatesAudit: [],
        },
        proxy: {
          enabled: false,
          source: "none",
          protocol: "",
          host: "",
          port: "",
          auth: false,
        },
        sourceType: "public_search_result_stub",
      },
    };
  }

  const proxyConfig = await resolvePublicWebProxyConfig(options.proxyEnv || process.env);
  const searchUrl = `${PUBLIC_WEB_SEARCH_BASE_URL}?q=${encodeURIComponent(query)}`;
  const searchResponse = await fetchPublicWebDocument(searchUrl, {
    ...(hasCustomFetchImpl ? { fetchImpl } : {}),
    timeoutMs: smokeOptions.timeoutMs,
    maxBytes: smokeOptions.maxBytes,
    maxPages: smokeOptions.maxPages,
    allowedHosts: [PUBLIC_WEB_REAL_SEARCH_HOST],
    dispatcher: proxyConfig.dispatcher,
  });
  const rawResults = extractSearchResultsFromHtml(searchResponse.text);
  const filteredIntermediateHosts = [];
  const filteredMarketplaceDirectoryHosts = [];
  let filteredIntermediateHostCount = 0;
  let filteredMarketplaceDirectoryCount = 0;
  let filteredArticleDirectoryCount = 0;
  let filteredGenericProductTitleCount = 0;
  const suppressedCandidatesAudit = [];
  const normalizedResults = [];
  for (const result of rawResults) {
    let normalizedUrlInfo;
    try {
      normalizedUrlInfo = normalizeSearchResultUrl(new URL(result.rawUrl, PUBLIC_WEB_SEARCH_BASE_URL).toString());
    } catch {
      const rawUrlHost = (() => {
        try {
          return new URL(result.rawUrl, PUBLIC_WEB_SEARCH_BASE_URL).hostname.toLowerCase();
        } catch {
          return "";
        }
      })();
      if (isSearchEngineOrIntermediateHost(rawUrlHost)) {
        filteredIntermediateHostCount += 1;
        if (rawUrlHost && !filteredIntermediateHosts.includes(rawUrlHost)) {
          filteredIntermediateHosts.push(rawUrlHost);
        }
      }
      continue;
    }
    const normalizedTitle = normalizeSearchResultTitle(result.rawTitle);
    const companyName = deriveCompanyNameFromTitle(normalizedTitle);
    const candidate = {
      rank: result.rank,
      rawTitle: result.rawTitle,
      normalizedTitle,
      companyName,
      rawUrl: result.rawUrl,
      normalizedUrl: normalizedUrlInfo.normalizedUrl,
      domain: normalizedUrlInfo.domain,
      displayUrl: normalizedUrlInfo.displayUrl,
      website: normalizedUrlInfo.displayUrl,
      country,
      industry,
      snippet: result.snippet,
      decision: "needs_more_evidence",
      evidenceUrls: [normalizedUrlInfo.normalizedUrl],
      evidence: [{
        type: "search_result",
        rank: result.rank,
        title: normalizedTitle,
        url: normalizedUrlInfo.normalizedUrl,
        domain: normalizedUrlInfo.domain,
        snippet: result.snippet,
      }],
      contactPageUrl: "",
      sourceType: "public_search_result",
      scoringMode: "search-results-only-conservative",
      highPriorityDisabled: true,
      filteringVersion: "public-web-filtering-v2",
      searchResultsOnly: true,
      candidateSitesFetched: false,
      safety: {
        realHttpCalled: true,
        externalReadOnly: true,
        publicWebOnly: true,
        searchResultsOnly: true,
        candidateSitesFetched: false,
        noLogin: true,
        noBypass: true,
        databaseWritten: false,
        emailSent: false,
        snovioWritten: false,
        campaignCreated: false,
        crmApplied: false,
      },
    };
    if (isMarketplaceOrDirectoryHost(candidate.domain)) {
      filteredMarketplaceDirectoryCount += 1;
      if (!filteredMarketplaceDirectoryHosts.includes(candidate.domain)) {
        filteredMarketplaceDirectoryHosts.push(candidate.domain);
      }
      continue;
    }
    Object.assign(candidate, assessCompanyNameQuality(candidate));
    candidate.score = scorePublicSearchCandidate(candidate);
    candidate.articleOrDirectoryLike = candidate.qualitySignals.directoryOrArticleLike === true;
    candidate.intermediateHostFiltered = false;
    candidate.marketplaceDirectoryFiltered = false;
    candidate.genericProductTitleDetected = candidate.qualitySignals.genericTitleDetected === true;
    candidate.domainCompanyNameMismatch = candidate.qualitySignals.domainNameMatched !== true;
    candidate.domainCompanyOverlapTokenized = true;
    Object.assign(candidate, classifyTargetFit(candidate));
    candidate.targetFitVersion = "target-fit-v2";
    candidate.targetFitMatcherVersion = "token-boundary-v1";
    candidate.tokenBoundaryMatching = true;
    candidate.phraseBoundaryMatching = true;
    Object.assign(candidate, shouldSuppressCandidate(candidate));
    if (candidate.articleOrDirectoryLike) {
      filteredArticleDirectoryCount += 1;
    }
    if (candidate.genericProductTitleDetected) {
      filteredGenericProductTitleCount += 1;
    }
    if (candidate.suppressed === true) {
      suppressedCandidatesAudit.push({
        rawTitle: candidate.rawTitle,
        domain: candidate.domain,
        score: candidate.score,
        targetFit: candidate.targetFit,
        reasons: candidate.suppressionReasons,
        warnings: candidate.qualityWarnings,
      });
    }
    candidate.evidenceCount = candidate.evidence.length;
    normalizedResults.push(candidate);
  }
  const deduped = dedupeSearchResults(normalizedResults);
  const candidates = deduped.results.filter((candidate) => candidate.suppressed !== true).slice(0, limit);

  return {
    provider: "public-web-preview",
    query,
    limit,
    saveReviewQueue: options.saveReviewQueue === true,
      safetyFlags: {
      realHttpCalled: true,
      externalReadOnly: true,
      publicWebOnly: true,
      searchResultsOnly: true,
      candidateSitesFetched: false,
      noLogin: true,
      noBypass: true,
      databaseWritten: false,
      emailSent: false,
      snovioWritten: false,
      campaignCreated: false,
      crmApplied: false,
    },
    complianceNotes: [
      "public web read-only only",
      "realHttpCalled=true because public web read-only discovery was explicitly enabled.",
      "no login pages",
      "no CAPTCHA bypass",
      "no private personal pages",
    ],
    candidates,
    publicWebPreview: {
      searchBaseUrl: PUBLIC_WEB_SEARCH_BASE_URL,
      allowPublicWebReadonly: true,
      envEnabled: true,
      realSearchSmoke: true,
      searchResultsOnly: true,
      candidateSitesFetched: false,
      searchHost: PUBLIC_WEB_REAL_SEARCH_HOST,
      maxPages: smokeOptions.maxPages,
      timeoutMs: smokeOptions.timeoutMs,
      maxBytes: smokeOptions.maxBytes,
      country,
      industry,
      proxy: proxyConfig.info,
      normalization: {
        rawResultCount: deduped.rawResultCount,
        dedupedCandidateCount: Math.min(deduped.dedupedCount, limit),
        duplicateRemovedCount: deduped.duplicateRemovedCount,
        filteredIntermediateHostCount,
        filteredMarketplaceDirectoryCount,
        filteredArticleDirectoryCount,
        filteredGenericProductTitleCount,
        filteredIntermediateHosts,
        filteredMarketplaceDirectoryHosts,
      },
      suppression: {
        suppressedCandidateCount: suppressedCandidatesAudit.length,
        suppressedReasons: [...new Set(suppressedCandidatesAudit.flatMap((candidate) => candidate.reasons || []))],
        suppressedCandidatesAudit,
      },
      sourceType: "public_search_result",
      audit: {
        requestedUrl: searchResponse.requestedUrl,
        finalUrl: searchResponse.url,
        status: searchResponse.status,
        contentType: searchResponse.contentType,
        bytesRead: searchResponse.bytesRead,
        redirects: searchResponse.redirects,
        blockedCandidateSiteFetches: Math.max(0, candidates.length),
      },
    },
  };
}

export async function saveLeadReviewQueue(result, options = {}) {
  assertReviewQueueSaveAllowed(result);

  const candidates = getExecutionCandidates(result);
  const queueDir = readString(options.reviewQueueDir, DEFAULT_REVIEW_QUEUE_DIR);
  const timestamp = formatTimestamp(options.now instanceof Date ? options.now : new Date());
  const outputPath = path.join(queueDir, `lead-review-queue-${timestamp.dateOnly}.jsonl`);
  const entries = candidates.map((candidate) => buildReviewQueueEntry(result, candidate, options.now instanceof Date ? options.now : new Date()));

  await fs.mkdir(queueDir, { recursive: true });
  if (entries.length > 0) {
    const payload = entries.map((entry) => JSON.stringify(entry)).join("\n") + "\n";
    await fs.appendFile(outputPath, payload, "utf8");
  }

  return {
    saved: true,
    path: outputPath,
    itemsSaved: entries.length,
  };
}

async function callCrmPreviewApi(options = {}) {
  const baseUrl = readString(options.baseUrl || process.env.AAA_CRM_PREVIEW_BASE_URL, DEFAULT_CRM_PREVIEW_BASE_URL).replace(/\/+$/, "");
  const routePath = CRM_PREVIEW_ROUTE_PATH;
  const url = `${baseUrl}${routePath}`;
  const requestBody = {
    mode: "terminal_customer",
    query: ensureQuery(options.query),
    country: readString(options.country, inferCountryFromQuery(options.query)),
    industry: readString(options.industry, inferIndustryFromQuery(options.query)),
    dryRun: true,
  };

  const headers = {
    "content-type": "application/json",
  };
  const cookie = readString(options.crmAuthCookie || process.env.AAA_CRM_AUTH_COOKIE);
  if (cookie) {
    headers.cookie = cookie;
  }

  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    throw new Error("fetch is not available in this Node runtime");
  }

  let response;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers,
      body: JSON.stringify(requestBody),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`CRM preview service is unavailable. Start AAAconveyor_crm and retry. ${message}`);
  }

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`CRM preview API returned non-JSON response with status ${response.status}.`);
  }

  if (response.status === 401 || response.status === 403) {
    throw new Error("CRM preview API requires authentication. Set AAA_CRM_AUTH_COOKIE with a valid local CRM session cookie before retrying.");
  }

  if (!response.ok || payload?.ok !== true) {
    const message = readString(payload?.message, `CRM preview API request failed with status ${response.status}.`);
    throw new Error(message);
  }

  const safetyFlags = extractSafetyFlagsFromCrmResponse(payload);
  if (!safetyFlags) {
    throw new Error("CRM preview API response did not include safety flags.");
  }

  assertSafetyFlagsFalse(safetyFlags);
  assertCandidateSafetyFlagsFalse(payload?.terminalCandidates);

  return {
    provider: "crm-preview",
    query: requestBody.query,
    limit: parsePositiveInteger(options.limit, 10),
    saveReviewQueue: options.saveReviewQueue === true,
    safetyFlags,
    complianceNotes: [
      "local CRM preview API only",
      "preview route forces dryRun=true",
      "manual review only",
    ],
    crmPreview: {
      baseUrl,
      routePath,
      method: "POST",
      requestBody,
      response: payload,
    },
  };
}

async function runBrightDataProvider(options = {}) {
  const result = await runBrightDataDryRun({
    query: ensureQuery(options.query),
    limit: parsePositiveInteger(options.limit, 10),
    targetMarket: options.targetMarket,
    productLine: options.productLine,
  });

  return {
    ...result,
    provider: normalizeProvider(options.provider || result.provider || "brightdata"),
    limit: parsePositiveInteger(options.limit, 10),
    saveReviewQueue: options.saveReviewQueue === true,
    safetyFlags: result.safetyFlags,
  };
}

async function runGooglePlacesPreviewProvider(options = {}) {
  const query = ensureQuery(options.query);
  const country = readString(options.country, "South Africa");
  const city = readString(options.city);
  const limit = Math.min(parseInteger(options.limit, 10), 10);
  const realSmoke = options.realGooglePlacesSmoke === true;
  const allowReadonly = options.allowGooglePlacesReadonly === true;

  if (realSmoke) {
    if (!allowReadonly) {
      throw new Error("google-places-preview real smoke requires --allow-google-places-readonly.");
    }
    if (limit > 3) {
      throw new Error("google-places-preview real smoke requires limit to be 3 or less.");
    }

    const secrets = await loadGooglePlacesSecrets();
    if (!secrets.apiKeyPresent) {
      throw new Error(
        "Google Places API key missing. Set GOOGLE_PLACES_API_KEY env var or create " +
        GOOGLE_PLACES_SECRET_FILE_PATH
      );
    }
    if (!secrets.enablePreview) {
      throw new Error(
        "google-places-preview is not enabled. Set OPENCLAW_ENABLE_GOOGLE_PLACES_PREVIEW=true in env or " +
        GOOGLE_PLACES_SECRET_FILE_PATH
      );
    }

    // Real smoke would call the API here — NOT IMPLEMENTED YET
    // The key is loaded, the gates are checked, but no HTTP call is made
    // until the actual Google Places API integration is built.
    throw new Error(
      "Google Places API real smoke is not yet implemented. " +
      "API key is loaded and validated. Provider skeleton is ready."
    );
  }

  // Mock mode — no key needed
  const stubCandidates = [
    {
      rank: 1,
      rawTitle: "Mining Supplies Johannesburg Co",
      normalizedTitle: "Mining Supplies Johannesburg Co",
      companyName: "Mining Supplies Johannesburg Co",
      rawUrl: "https://miningsupplies-jhb.example",
      normalizedUrl: "https://miningsupplies-jhb.example/",
      domain: "miningsupplies-jhb.example",
      displayUrl: "https://miningsupplies-jhb.example",
      website: "https://miningsupplies-jhb.example",
      country: country || "South Africa",
      industry: "mining",
      snippet: `Google Places result for ${query} in ${[city, country].filter(Boolean).join(", ") || country}`,
      companyNameConfidence: "medium",
      companyNameQualityReasons: ["google_places_result"],
      qualityWarnings: [],
      qualitySignals: { hasDomain: true, hasSnippet: true, industryKeywordMatched: true, businessKeywordMatched: false, domainNameMatched: true, genericTitleDetected: false, titleTooShort: false, directoryOrArticleLike: false },
      score: 60,
      articleOrDirectoryLike: false,
      intermediateHostFiltered: false,
      marketplaceDirectoryFiltered: false,
      genericProductTitleDetected: false,
      domainCompanyNameMismatch: false,
      domainCompanyOverlapTokenized: true,
      targetFit: "unknown",
      targetFitReasons: [],
      suppressed: false,
      suppressionReasons: [],
      decision: "needs_more_evidence",
      evidenceCount: 1,
      evidenceUrls: ["https://miningsupplies-jhb.example/"],
      evidence: [{ type: "google_places_result", rank: 1, title: "Mining Supplies Johannesburg Co", url: "https://miningsupplies-jhb.example/", domain: "miningsupplies-jhb.example", snippet: "Google Places mock result." }],
      sourceType: "google_places_stub",
      scoringMode: "google-places-stub",
      highPriorityDisabled: true,
      filteringVersion: "google-places-stub-v1",
      searchResultsOnly: true,
      candidateSitesFetched: false,
      safety: {
        realHttpCalled: false,
        externalReadOnly: true,
        publicWebOnly: true,
        searchResultsOnly: true,
        candidateSitesFetched: false,
        noLogin: true,
        noBypass: true,
        databaseWritten: false,
        emailSent: false,
        snovioWritten: false,
        campaignCreated: false,
        crmApplied: false,
      },
    },
  ].slice(0, limit);

  return {
    provider: "google-places-preview",
    query,
    country: country || "South Africa",
    city: city || "",
    limit,
    saveReviewQueue: options.saveReviewQueue === true,
    safetyFlags: {
      realHttpCalled: false,
      externalReadOnly: true,
      publicWebOnly: true,
      searchResultsOnly: true,
      candidateSitesFetched: false,
      noLogin: true,
      noBypass: true,
      databaseWritten: false,
      emailSent: false,
      snovioWritten: false,
      campaignCreated: false,
      crmApplied: false,
    },
    complianceNotes: [
      "google-places-preview mock only",
      "no Google API called in mock mode",
      "no login pages",
      "no CAPTCHA bypass",
      "no private personal pages",
    ],
    candidates: stubCandidates,
  };
}

export async function runLeadDiscoveryDryRun(options = {}) {
  const provider = normalizeProvider(options.provider || "mock");

  // Check config only — no search run
  if (provider === "google-places-preview" && options.checkGooglePlacesConfig === true) {
    const secrets = await loadGooglePlacesSecrets();
    return {
      provider,
      result: {
        provider: "google-places-preview",
        query: options.query || "",
        configCheckOnly: true,
        safetyFlags: {
          realHttpCalled: false,
          databaseWritten: false,
          emailSent: false,
          snovioWritten: false,
          campaignCreated: false,
          crmApplied: false,
        },
        complianceNotes: [
          "config check only — no Google API called",
          "no websites accessed",
          "no CRM written",
          "no email sent",
        ],
      },
      markdown: formatGooglePlacesConfigMarkdown(secrets),
    };
  }

  let result;
  if (provider === "crm-preview") {
    result = await callCrmPreviewApi(options);
  } else if (provider === "public-web-preview") {
    result = await runPublicWebPreviewProvider(options);
  } else if (provider === "google-places-preview") {
    result = await runGooglePlacesPreviewProvider({
      ...options,
      country: options.country,
      city: options.city,
      allowGooglePlacesReadonly: options.allowGooglePlacesReadonly,
      realGooglePlacesSmoke: options.realGooglePlacesSmoke,
    });
  } else {
    result = await runBrightDataProvider(options);
  }

  if (options.saveReviewQueue === true) {
    result.reviewQueue = await saveLeadReviewQueue(result, {
      reviewQueueDir: options.reviewQueueDir,
      now: options.now,
    });
  }

  result.querySanitized = options.querySanitized === true;

  return {
    provider,
    result,
    markdown: formatLeadDiscoveryMarkdown(result, { providerLabel: provider === "mock" ? "mock" : provider }),
  };
}

export async function writeLeadDiscoveryReport(markdown, options = {}) {
  const reportDir = readString(options.reportDir, DEFAULT_REPORT_DIR);
  const provider = normalizeProvider(options.provider || "brightdata");
  const timestamp = formatTimestamp(options.now instanceof Date ? options.now : new Date());
  const outputPath = path.join(reportDir, `lead-discovery-${provider}-dry-run-${timestamp.compact}.md`);
  await fs.mkdir(reportDir, { recursive: true });
  await fs.writeFile(outputPath, markdown, "utf8");
  return outputPath;
}

export {
  CRM_PREVIEW_ROUTE_PATH,
  DEFAULT_CRM_PREVIEW_BASE_URL,
  PUBLIC_WEB_SEARCH_BASE_URL,
  DEFAULT_REVIEW_QUEUE_DIR,
  SAFETY_FLAG_KEYS,
  sanitizeQuery,
  hasDomainCompanyTokenOverlap,
  GOOGLE_PLACES_SECRET_FILE_PATH,
};
