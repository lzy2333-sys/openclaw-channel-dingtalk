import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export type ContentProviderName = "scrapling" | "exa" | "firecrawl";
export type ResearchPageType =
  | "homepage"
  | "about"
  | "products"
  | "services"
  | "industries"
  | "projects"
  | "news"
  | "faq"
  | "quality"
  | "downloads"
  | "contact"
  | "social"
  | "other";

export interface ContentFetchProviderResult {
  status: "SUCCESS" | "FAILED";
  finalUrl: string | null;
  httpStatus: number | null;
  title: string | null;
  text: string;
  html: string | null;
  publishedAt: string | null;
  failureCode?: string;
  providerMetadata: Record<string, unknown>;
}

export interface ContentFetchProviderInput {
  runId: string;
  companyId: string;
  requestedUrl: string;
  canonicalUrl: string;
  canonicalDomain: string;
  pageType: ResearchPageType;
  timeoutMs: number;
}

export interface ContentFetchProvider {
  name: ContentProviderName;
  fetch: (
    input: ContentFetchProviderInput,
  ) => Promise<ContentFetchProviderResult> | ContentFetchProviderResult;
}

export interface ContentFetchInput {
  runId: string;
  companyId: string;
  requestedUrl: string;
  canonicalDomain: string;
  pageType: ResearchPageType;
  forceRefresh: boolean;
  providerBudget: {
    maxScraplingCalls: number;
    maxExaCalls: number;
    maxFirecrawlCalls: number;
  };
  timeoutPolicy: {
    scraplingMs: number;
    exaMs: number;
    firecrawlMs: number;
  };
}

export interface ProviderAttempt {
  provider: ContentProviderName;
  startedAt: string;
  finishedAt: string;
  status: "SUCCESS" | "FAILED" | "UNUSABLE";
  failureCode: string | null;
  priorFailureCode: string | null;
  httpStatus: number | null;
  contentLength: number;
  contentSha256: string | null;
  costOrCreditMetadata: Record<string, unknown>;
}

export interface ContentFetchResult {
  requestedUrl: string;
  canonicalUrl: string;
  finalUrl: string | null;
  pageType: ResearchPageType;
  status: "SUCCESS" | "FAILED" | "BUDGET_EXHAUSTED";
  usable: boolean;
  providerUsed: ContentProviderName | null;
  attempts: ProviderAttempt[];
  httpStatus: number | null;
  title: string | null;
  text: string;
  html: string | null;
  publishedAt: string | null;
  retrievedAt: string;
  contentSha256: string | null;
  failureReasons: string[];
  cacheStatus: "MISS" | "FRESH_HIT" | "PENDING_REQUEST_REUSED" | "FORCE_REFRESH";
  telemetry: {
    stateTransitions: string[];
    providerCalls: Record<ContentProviderName, number>;
  };
}

interface CacheEntry {
  key: string;
  canonicalUrl: string;
  finalUrl: string | null;
  providerUsed: ContentProviderName | null;
  contentSha256: string | null;
  retrievedAt: string;
  freshUntil: string;
  pageType: ResearchPageType;
  usable: boolean;
  failureCode: string | null;
  result: ContentFetchResult;
}

export interface ResearchPageCache {
  get(key: string): CacheEntry | null;
  set(key: string, entry: CacheEntry): void;
}

class MemoryResearchPageCache implements ResearchPageCache {
  private readonly entries = new Map<string, CacheEntry>();

  get(key: string): CacheEntry | null {
    return this.entries.get(key) || null;
  }

  set(key: string, entry: CacheEntry): void {
    this.entries.set(key, entry);
  }
}

class FileResearchPageCache implements ResearchPageCache {
  constructor(private readonly cacheDir: string) {
    mkdirSync(cacheDir, { recursive: true });
  }

  get(key: string): CacheEntry | null {
    const file = this.pathFor(key);
    if (!existsSync(file)) {
      return null;
    }
    try {
      return JSON.parse(readFileSync(file, "utf8")) as CacheEntry;
    } catch {
      return null;
    }
  }

  set(key: string, entry: CacheEntry): void {
    const file = this.pathFor(key);
    mkdirSync(dirname(file), { recursive: true });
    const temporary = `${file}.tmp-${process.pid}`;
    writeFileSync(temporary, `${JSON.stringify(entry, null, 2)}\n`, { mode: 0o600 });
    renameSync(temporary, file);
  }

  private pathFor(key: string): string {
    return join(this.cacheDir, `${createHash("sha256").update(key).digest("hex")}.json`);
  }
}

export function createMemoryResearchPageCache(): ResearchPageCache {
  return new MemoryResearchPageCache();
}

export function createFileResearchPageCache(cacheDir: string): ResearchPageCache {
  return new FileResearchPageCache(cacheDir);
}

const TRACKING_PARAMETERS = new Set([
  "fbclid",
  "gclid",
  "mc_cid",
  "mc_eid",
  "ref",
  "ref_src",
  "utm_campaign",
  "utm_content",
  "utm_medium",
  "utm_source",
  "utm_term",
]);

export function normalizeResearchUrl(value: string): string {
  const url = new URL(value);
  url.hash = "";
  url.protocol = url.protocol.toLowerCase();
  url.hostname = url.hostname.toLowerCase().replace(/^www\./, "");
  if (
    (url.protocol === "https:" && url.port === "443") ||
    (url.protocol === "http:" && url.port === "80")
  ) {
    url.port = "";
  }
  const trackingKeys = Array.from(url.searchParams.keys()).filter((key) =>
    TRACKING_PARAMETERS.has(key.toLowerCase()),
  );
  for (const key of trackingKeys) {
    url.searchParams.delete(key);
  }
  url.searchParams.sort();
  url.pathname = url.pathname === "/" ? "/" : url.pathname.replace(/\/+$/, "");
  return url.toString();
}

function registrableHost(value: string): string {
  return value
    .toLowerCase()
    .replace(/^www\./, "")
    .replace(/\.$/, "");
}

function domainMatches(urlValue: string, canonicalDomain: string): boolean {
  try {
    const host = registrableHost(new URL(urlValue).hostname);
    const expected = registrableHost(canonicalDomain);
    return host === expected || host.endsWith(`.${expected}`);
  } catch {
    return false;
  }
}

export function validateResearchPageUsability(
  result: ContentFetchProviderResult,
  canonicalDomain: string,
): { usable: boolean; failureCode: string | null; contentSha256: string | null } {
  if (result.status !== "SUCCESS") {
    return {
      usable: false,
      failureCode: result.failureCode || "PROVIDER_FAILED",
      contentSha256: null,
    };
  }
  if (!result.finalUrl || !domainMatches(result.finalUrl, canonicalDomain)) {
    return { usable: false, failureCode: "FINAL_URL_DOMAIN_MISMATCH", contentSha256: null };
  }
  const text = String(result.text || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) {
    return { usable: false, failureCode: "EMPTY_PAGE", contentSha256: null };
  }
  if (/enable javascript|javascript (?:is )?required|requires javascript/i.test(text)) {
    return { usable: false, failureCode: "JAVASCRIPT_SHELL", contentSha256: null };
  }
  if (/captcha|checking your browser|cloudflare|access denied|verify you are human/i.test(text)) {
    return { usable: false, failureCode: "ACCESS_CHALLENGE", contentSha256: null };
  }
  if (/^(?:log|sign) ?in\b/i.test(text) || (text.length < 300 && /\bpassword\b/i.test(text))) {
    return { usable: false, failureCode: "LOGIN_PAGE", contentSha256: null };
  }
  if (text.length < 50) {
    return { usable: false, failureCode: "LOW_INFORMATION_CONTENT", contentSha256: null };
  }
  return {
    usable: true,
    failureCode: null,
    contentSha256: createHash("sha256").update(text).digest("hex"),
  };
}

function cacheTtlClass(pageType: ResearchPageType): "static" | "dynamic" {
  return pageType === "news" || pageType === "projects" || pageType === "social"
    ? "dynamic"
    : "static";
}

export function createContentFetchRouter(options: {
  providers: Record<ContentProviderName, ContentFetchProvider>;
  cache: ResearchPageCache;
  contentPolicyVersion: string;
  cacheTtlMs: { static: number; dynamic: number };
  now?: () => Date;
}) {
  const pending = new Map<string, Promise<ContentFetchResult>>();
  const usage = new Map<string, Record<ContentProviderName, number>>();
  const now = options.now || (() => new Date());

  function cacheKey(input: ContentFetchInput, canonicalUrl: string): string {
    return `${input.runId}|${canonicalUrl}|${input.pageType}|${options.contentPolicyVersion}`;
  }

  function runUsage(input: ContentFetchInput): Record<ContentProviderName, number> {
    const key = `${input.runId}|${input.companyId}`;
    const current = usage.get(key) || { scrapling: 0, exa: 0, firecrawl: 0 };
    usage.set(key, current);
    return current;
  }

  function limit(input: ContentFetchInput, provider: ContentProviderName): number {
    if (provider === "scrapling") {
      return input.providerBudget.maxScraplingCalls;
    }
    if (provider === "exa") {
      return input.providerBudget.maxExaCalls;
    }
    return input.providerBudget.maxFirecrawlCalls;
  }

  function timeout(input: ContentFetchInput, provider: ContentProviderName): number {
    if (provider === "scrapling") {
      return input.timeoutPolicy.scraplingMs;
    }
    if (provider === "exa") {
      return input.timeoutPolicy.exaMs;
    }
    return input.timeoutPolicy.firecrawlMs;
  }

  async function attempt(
    input: ContentFetchInput,
    canonicalUrl: string,
    provider: ContentProviderName,
    priorFailureCode: string | null,
  ): Promise<{ raw: ContentFetchProviderResult; receipt: ProviderAttempt; usable: boolean }> {
    const counts = runUsage(input);
    if (counts[provider] >= limit(input, provider)) {
      throw new Error(`${provider.toUpperCase()}_BUDGET_EXHAUSTED`);
    }
    counts[provider] += 1;
    const startedAt = now().toISOString();
    let raw: ContentFetchProviderResult;
    try {
      raw = await options.providers[provider].fetch({
        runId: input.runId,
        companyId: input.companyId,
        requestedUrl: input.requestedUrl,
        canonicalUrl,
        canonicalDomain: input.canonicalDomain,
        pageType: input.pageType,
        timeoutMs: timeout(input, provider),
      });
    } catch (error) {
      raw = {
        status: "FAILED",
        finalUrl: null,
        httpStatus: null,
        title: null,
        text: "",
        html: null,
        publishedAt: null,
        failureCode: error instanceof Error ? error.message : "PROVIDER_THROW",
        providerMetadata: {},
      };
    }
    const validation = validateResearchPageUsability(raw, input.canonicalDomain);
    const finishedAt = now().toISOString();
    return {
      raw,
      usable: validation.usable,
      receipt: {
        provider,
        startedAt,
        finishedAt,
        status: validation.usable ? "SUCCESS" : raw.status === "SUCCESS" ? "UNUSABLE" : "FAILED",
        failureCode: validation.failureCode,
        priorFailureCode,
        httpStatus: raw.httpStatus,
        contentLength: raw.text.length,
        contentSha256: validation.contentSha256,
        costOrCreditMetadata: raw.providerMetadata,
      },
    };
  }

  function failedResult(
    input: ContentFetchInput,
    canonicalUrl: string,
    attempts: ProviderAttempt[],
    failureReasons: string[],
    status: ContentFetchResult["status"] = "FAILED",
    cacheStatus: ContentFetchResult["cacheStatus"] = "MISS",
    transitions: string[] = [],
  ): ContentFetchResult {
    return {
      requestedUrl: input.requestedUrl,
      canonicalUrl,
      finalUrl: null,
      pageType: input.pageType,
      status,
      usable: false,
      providerUsed: null,
      attempts,
      httpStatus: attempts.at(-1)?.httpStatus || null,
      title: null,
      text: "",
      html: null,
      publishedAt: null,
      retrievedAt: now().toISOString(),
      contentSha256: null,
      failureReasons,
      cacheStatus,
      telemetry: {
        stateTransitions: transitions,
        providerCalls: attempts.reduce(
          (acc, item) => ({ ...acc, [item.provider]: acc[item.provider] + 1 }),
          { scrapling: 0, exa: 0, firecrawl: 0 },
        ),
      },
    };
  }

  function successResult(
    input: ContentFetchInput,
    canonicalUrl: string,
    raw: ContentFetchProviderResult,
    receipt: ProviderAttempt,
    attempts: ProviderAttempt[],
    failureReasons: string[],
    cacheStatus: ContentFetchResult["cacheStatus"],
    transitions: string[],
  ): ContentFetchResult {
    return {
      requestedUrl: input.requestedUrl,
      canonicalUrl,
      finalUrl: raw.finalUrl,
      pageType: input.pageType,
      status: "SUCCESS",
      usable: true,
      providerUsed: receipt.provider,
      attempts,
      httpStatus: raw.httpStatus,
      title: raw.title,
      text: raw.text,
      html: raw.html,
      publishedAt: raw.publishedAt,
      retrievedAt: now().toISOString(),
      contentSha256: receipt.contentSha256,
      failureReasons,
      cacheStatus,
      telemetry: {
        stateTransitions: transitions,
        providerCalls: attempts.reduce(
          (acc, item) => ({ ...acc, [item.provider]: acc[item.provider] + 1 }),
          { scrapling: 0, exa: 0, firecrawl: 0 },
        ),
      },
    };
  }

  async function execute(
    input: ContentFetchInput,
    canonicalUrl: string,
  ): Promise<ContentFetchResult> {
    const attempts: ProviderAttempt[] = [];
    const failureReasons: string[] = [];
    const transitions = ["START", "CHECK_CACHE", "SCRAPLING_ATTEMPT"];
    const initialCacheStatus = input.forceRefresh ? "FORCE_REFRESH" : "MISS";

    let scrapling;
    try {
      scrapling = await attempt(input, canonicalUrl, "scrapling", null);
    } catch (error) {
      const code = error instanceof Error ? error.message : "SCRAPLING_BUDGET_EXHAUSTED";
      return failedResult(
        input,
        canonicalUrl,
        attempts,
        [code],
        "BUDGET_EXHAUSTED",
        initialCacheStatus,
        transitions,
      );
    }
    attempts.push(scrapling.receipt);
    if (scrapling.usable) {
      transitions.push("SCRAPLING_SUCCESS_STOP");
      return successResult(
        input,
        canonicalUrl,
        scrapling.raw,
        scrapling.receipt,
        attempts,
        failureReasons,
        initialCacheStatus,
        transitions,
      );
    }
    const scraplingFailure = scrapling.receipt.failureCode || "SCRAPLING_UNUSABLE";
    failureReasons.push(scraplingFailure);
    transitions.push("SCRAPLING_FAILED_OR_UNUSABLE", "EXA_ATTEMPT");

    let exa;
    try {
      exa = await attempt(input, canonicalUrl, "exa", scraplingFailure);
    } catch (error) {
      const code = error instanceof Error ? error.message : "EXA_BUDGET_EXHAUSTED";
      return failedResult(
        input,
        canonicalUrl,
        attempts,
        [...failureReasons, code],
        "BUDGET_EXHAUSTED",
        initialCacheStatus,
        transitions,
      );
    }
    attempts.push(exa.receipt);
    if (exa.usable) {
      transitions.push("EXA_SUCCESS_STOP");
      return successResult(
        input,
        canonicalUrl,
        exa.raw,
        exa.receipt,
        attempts,
        failureReasons,
        initialCacheStatus,
        transitions,
      );
    }
    const exaFailure = exa.receipt.failureCode || "EXA_UNUSABLE";
    failureReasons.push(exaFailure);
    transitions.push("EXA_FAILED_OR_UNUSABLE", "FIRECRAWL_ATTEMPT");

    let firecrawl;
    try {
      firecrawl = await attemptFirecrawl(input, canonicalUrl, attempts);
    } catch (error) {
      const code = error instanceof Error ? error.message : "FIRECRAWL_BUDGET_EXHAUSTED";
      return failedResult(
        input,
        canonicalUrl,
        attempts,
        [...failureReasons, code],
        code.includes("BUDGET") ? "BUDGET_EXHAUSTED" : "FAILED",
        initialCacheStatus,
        transitions,
      );
    }
    attempts.push(firecrawl.receipt);
    transitions.push("FIRECRAWL_RESULT_STOP");
    if (firecrawl.usable) {
      return successResult(
        input,
        canonicalUrl,
        firecrawl.raw,
        firecrawl.receipt,
        attempts,
        failureReasons,
        initialCacheStatus,
        transitions,
      );
    }
    failureReasons.push(firecrawl.receipt.failureCode || "FIRECRAWL_UNUSABLE");
    return failedResult(
      input,
      canonicalUrl,
      attempts,
      failureReasons,
      "FAILED",
      initialCacheStatus,
      transitions,
    );
  }

  async function attemptFirecrawl(
    input: ContentFetchInput,
    canonicalUrl: string,
    attempts: ProviderAttempt[],
  ): Promise<{ raw: ContentFetchProviderResult; receipt: ProviderAttempt; usable: boolean }> {
    const scraplingFailure = attempts.find(
      (item) => item.provider === "scrapling" && item.status !== "SUCCESS",
    );
    const exaFailure = attempts.find(
      (item) => item.provider === "exa" && item.status !== "SUCCESS",
    );
    if (!scraplingFailure || !exaFailure) {
      throw new Error("FIRECRAWL_REQUIRES_SCRAPLING_AND_EXA_FAILURES");
    }
    return attempt(input, canonicalUrl, "firecrawl", exaFailure.failureCode);
  }

  async function fetchResearchPageWithCascade(
    input: ContentFetchInput,
  ): Promise<ContentFetchResult> {
    const canonicalUrl = normalizeResearchUrl(input.requestedUrl);
    const key = cacheKey(input, canonicalUrl);
    if (!input.forceRefresh) {
      const cached = options.cache.get(key);
      if (cached?.usable && Date.parse(cached.freshUntil) > now().getTime()) {
        return { ...cached.result, requestedUrl: input.requestedUrl, cacheStatus: "FRESH_HIT" };
      }
      const inFlight = pending.get(key);
      if (inFlight) {
        const result = await inFlight;
        return {
          ...result,
          requestedUrl: input.requestedUrl,
          cacheStatus: "PENDING_REQUEST_REUSED",
        };
      }
    }

    const operation = execute(input, canonicalUrl);
    pending.set(key, operation);
    try {
      const result = await operation;
      const ttl = options.cacheTtlMs[cacheTtlClass(input.pageType)];
      options.cache.set(key, {
        key,
        canonicalUrl,
        finalUrl: result.finalUrl,
        providerUsed: result.providerUsed,
        contentSha256: result.contentSha256,
        retrievedAt: result.retrievedAt,
        freshUntil: new Date(now().getTime() + ttl).toISOString(),
        pageType: input.pageType,
        usable: result.usable,
        failureCode: result.failureReasons.at(-1) || null,
        result,
      });
      return result;
    } finally {
      pending.delete(key);
    }
  }

  return {
    fetchResearchPageWithCascade,
    attemptFirecrawlForTest(input: ContentFetchInput, attempts: ProviderAttempt[]) {
      return attemptFirecrawl(input, normalizeResearchUrl(input.requestedUrl), attempts);
    },
  };
}
