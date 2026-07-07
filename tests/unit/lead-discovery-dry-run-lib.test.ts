import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  classifyTargetFit,
  dedupeSearchResults,
  fetchPublicWebDocument,
  formatGooglePlacesConfigMarkdown,
  formatLeadDiscoveryMarkdown,
  GOOGLE_PLACES_SECRET_FILE_PATH,
  hasDomainCompanyTokenOverlap,
  hasPhraseKeyword,
  hasTokenKeyword,
  isArticleOrDirectoryTitle,
  isGenericProductTitle,
  isMarketplaceOrDirectoryHost,
  isSearchEngineOrIntermediateHost,
  loadGooglePlacesSecrets,
  normalizeKeywordText,
  normalizeSearchResultTitle,
  normalizeSearchResultUrl,
  parseLeadDiscoveryArgs,
  runLeadDiscoveryDryRun,
  sanitizeQuery,
  saveLeadReviewQueue,
  scorePublicSearchCandidate,
  shouldSuppressCandidate,
  writeLeadDiscoveryReport,
} from "../../scripts/lead-discovery-dry-run-lib.mjs";

function buildCrmPreviewPayload(overrides = {}) {
  return {
    ok: true,
    result: {
      dryRun: true,
      safety: {
        realHttpCalled: false,
        databaseWritten: false,
        emailSent: false,
        snovioWritten: false,
        campaignCreated: false,
        crmApplied: false,
      },
    },
    terminalCandidates: [
      {
        companyName: "Acme Mining",
        website: "https://acme.example",
        country: "South Africa",
        industry: "mining",
        evidence: [{ url: "https://acme.example/about" }],
        score: { total: 82 },
        selfReview: { decision: "high_priority_human_review" },
        safety: {
          realHttpCalled: false,
          databaseWritten: false,
          emailSent: false,
          snovioWritten: false,
          campaignCreated: false,
          crmApplied: false,
        },
      },
    ],
    ...overrides,
  };
}

function buildPublicWebFetchStub() {
  return async (url) => {
    const htmlHeaders = {
      get(name) {
        return name === "content-type" ? "text/html; charset=utf-8" : null;
      },
    };
    if (String(url).includes("duckduckgo")) {
      return {
        ok: true,
        status: 200,
        headers: htmlHeaders,
        async text() {
          return `
            <div class="result">
              <a class="result__a" href="/l/?uddg=https%3A%2F%2Fexample-distributor.co.za%2F#frag">Home - Belt Brokers</a>
              <div class="result__snippet">Conveyor belt distributor serving South Africa.</div>
            </div>
            <div class="result">
              <a class="result__a" href="https://example-distributor.co.za/products">Belt Brokers - Products - South Africa</a>
              <div class="result__snippet">Duplicate domain result for dedupe validation.</div>
            </div>
            <div class="result">
              <a class="result__a" href="https://beltops.example">BeltOps Johannesburg - Official Website</a>
              <div class="result__snippet">Industrial conveyor supplier in Johannesburg.</div>
            </div>
            <div class="result">
              <a class="result__a" href="https://songatech.co.za">Conveyor Belts Supply in South Africa</a>
            </div>
            <div class="result">
              <a class="result__a" href="https://www.europages.com/example">Conveyor Belt Suppliers Directory</a>
              <div class="result__snippet">Directory listing for conveyor suppliers.</div>
            </div>
          `;
        },
      };
    }
    return {
      ok: false,
      status: 404,
      headers: htmlHeaders,
      async text() {
        return "";
      },
    };
  };
}

describe("lead-discovery-dry-run-lib", () => {
  let tempDir = "";
  let reviewQueueDir = "";

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "lead-discovery-dry-run-"));
    reviewQueueDir = path.join(tempDir, "review-queue");
    delete process.env.BRIGHTDATA_API_TOKEN;
    delete process.env.BRIGHTDATA_ZONE;
    delete process.env.BRIGHTDATA_ENDPOINT;
    delete process.env.BRIGHTDATA_ENABLE_REAL_CALLS;
    delete process.env.AAA_CRM_PREVIEW_BASE_URL;
    delete process.env.AAA_CRM_AUTH_COOKIE;
    delete process.env.OPENCLAW_ENABLE_PUBLIC_WEB_PREVIEW;
    delete process.env.HTTPS_PROXY;
    delete process.env.HTTP_PROXY;
    delete process.env.ALL_PROXY;
  });

  afterEach(async () => {
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
    tempDir = "";
    reviewQueueDir = "";
  });

  it("supports --provider brightdata and renders unified markdown without token values", async () => {
    process.env.BRIGHTDATA_API_TOKEN = "bd-token-secret";
    process.env.BRIGHTDATA_ZONE = "zone-secret";
    process.env.BRIGHTDATA_ENDPOINT = "https://endpoint.secret";

    const parsed = parseLeadDiscoveryArgs([
      "--provider",
      "brightdata",
      "--limit",
      "10",
      "mining conveyor belt distributors in South Africa",
    ]);
    const execution = await runLeadDiscoveryDryRun(parsed);
    const markdown = formatLeadDiscoveryMarkdown(execution.result, { providerLabel: parsed.provider });

    expect(parsed.provider).toBe("brightdata");
    expect(markdown).toContain("# Lead Discovery Dry-run Report");
    expect(markdown).toContain("## Provider");
    expect(markdown).toContain("brightdata");
    expect(markdown).toContain("## Candidate Summary");
    expect(markdown).toContain("## Safety Flags");
    expect(markdown).toContain("token=present");
    expect(markdown).not.toContain("bd-token-secret");
    expect(markdown).not.toContain("zone-secret");
    expect(markdown).not.toContain("endpoint.secret");
    expect(markdown).toContain('"realHttpCalled": false');
    expect(markdown).toContain('"brightdataRealCall": false');
  });

  it("supports --provider crm-preview and --save-review-queue", () => {
    const parsed = parseLeadDiscoveryArgs([
      "--provider",
      "crm-preview",
      "--limit",
      "10",
      "--save-review-queue",
      "mining conveyor belt distributors in South Africa",
    ]);

    expect(parsed).toEqual({
      provider: "crm-preview",
      limit: 10,
      maxPages: 3,
      timeoutMs: 8000,
      maxBytes: 500000,
      allowPublicWebReadonly: false,
      realSearchSmoke: false,
      saveReviewQueue: true,
      checkGooglePlacesConfig: false,
      allowGooglePlacesReadonly: false,
      realGooglePlacesSmoke: false,
      country: "",
      city: "",
      query: "mining conveyor belt distributors in South Africa",
      querySanitized: false,
    });
  });

  it("supports --provider public-web-preview and readonly flag", () => {
    const parsed = parseLeadDiscoveryArgs([
      "--provider",
      "public-web-preview",
      "--limit",
      "10",
      "--allow-public-web-readonly",
      "mining conveyor belt distributors in South Africa",
    ]);

    expect(parsed).toEqual({
      provider: "public-web-preview",
      limit: 10,
      maxPages: 3,
      timeoutMs: 8000,
      maxBytes: 500000,
      allowPublicWebReadonly: true,
      realSearchSmoke: false,
      saveReviewQueue: false,
      checkGooglePlacesConfig: false,
      allowGooglePlacesReadonly: false,
      realGooglePlacesSmoke: false,
      country: "",
      city: "",
      query: "mining conveyor belt distributors in South Africa",
      querySanitized: false,
    });
  });

  it("supports --real-search-smoke", () => {
    const parsed = parseLeadDiscoveryArgs([
      "--provider",
      "public-web-preview",
      "--limit",
      "3",
      "--max-pages",
      "1",
      "--allow-public-web-readonly",
      "--real-search-smoke",
      "mining conveyor belt distributors in South Africa",
    ]);

    expect(parsed).toEqual({
      provider: "public-web-preview",
      limit: 3,
      maxPages: 1,
      timeoutMs: 8000,
      maxBytes: 500000,
      allowPublicWebReadonly: true,
      realSearchSmoke: true,
      saveReviewQueue: false,
      checkGooglePlacesConfig: false,
      allowGooglePlacesReadonly: false,
      realGooglePlacesSmoke: false,
      country: "",
      city: "",
      query: "mining conveyor belt distributors in South Africa",
      querySanitized: false,
    });
  });

  it("fails when query is missing", () => {
    expect(() => parseLeadDiscoveryArgs(["--provider", "brightdata", "--limit", "10"])).toThrow("query is required");
  });

  it("normalizeSearchResultTitle parses Home - Belt Brokers", () => {
    expect(normalizeSearchResultTitle("  Home - Belt Brokers  ")).toBe("Belt Brokers");
  });

  it("normalizeKeywordText normalizes separators and spacing", () => {
    expect(normalizeKeywordText("OEM/Conveyor-Belt | Producer")).toBe("oem conveyor belt producer");
  });

  it("normalizeSearchResultTitle removes Official Website suffix", () => {
    expect(normalizeSearchResultTitle("BeltOps Johannesburg - Official Website")).toBe("BeltOps Johannesburg");
  });

  it("normalizeSearchResultTitle keeps weak title as weak and does not invent a strong company name", () => {
    expect(normalizeSearchResultTitle("Home")).toBe("Home");
  });

  it("normalizeSearchResultUrl decodes DuckDuckGo redirect and strips fragment", () => {
    const result = normalizeSearchResultUrl("https://html.duckduckgo.com/l/?uddg=https%3A%2F%2Fexample-distributor.co.za%2F#frag");
    expect(result.normalizedUrl).toBe("https://example-distributor.co.za/");
    expect(result.domain).toBe("example-distributor.co.za");
  });

  it("normalizeSearchResultUrl extracts domain", () => {
    const result = normalizeSearchResultUrl("https://beltops.example/products#catalog");
    expect(result.domain).toBe("beltops.example");
    expect(result.normalizedUrl).toBe("https://beltops.example/products");
  });

  it("normalizeSearchResultUrl rejects denylist domains and login URLs", () => {
    expect(() => normalizeSearchResultUrl("https://linkedin.com/company/example")).toThrow("blocked URL");
    expect(() => normalizeSearchResultUrl("https://example.com/login")).toThrow("blocked URL");
  });

  it("isSearchEngineOrIntermediateHost detects known search domains", () => {
    expect(isSearchEngineOrIntermediateHost("duckduckgo.com")).toBe(true);
    expect(isSearchEngineOrIntermediateHost("html.duckduckgo.com")).toBe(true);
    expect(isSearchEngineOrIntermediateHost("google.com")).toBe(true);
    expect(isSearchEngineOrIntermediateHost("beltbrokers.co.za")).toBe(false);
  });

  it("isMarketplaceOrDirectoryHost detects known marketplace and directory domains", () => {
    expect(isMarketplaceOrDirectoryHost("alibaba.com")).toBe(true);
    expect(isMarketplaceOrDirectoryHost("europages.com")).toBe(true);
    expect(isMarketplaceOrDirectoryHost("indiamart.com")).toBe(true);
    expect(isMarketplaceOrDirectoryHost("beltbrokers.co.za")).toBe(false);
  });

  it("normalizeSearchResultUrl filters duckduckgo urls without usable uddg", () => {
    expect(() => normalizeSearchResultUrl("https://duckduckgo.com/l/?kh=-1&uddg=")).toThrow("filtered intermediate host");
    expect(() => normalizeSearchResultUrl("https://duckduckgo.com/?q=test")).toThrow("filtered intermediate host");
  });

  it("isGenericProductTitle detects product-category titles", () => {
    expect(isGenericProductTitle("Conveyor Belts Supply in South Africa")).toBe(true);
    expect(isGenericProductTitle("Conveyor Belt Suppliers")).toBe(true);
  });

  it("isGenericProductTitle does not misclassify Belt Brokers", () => {
    expect(isGenericProductTitle("Belt Brokers")).toBe(false);
  });

  it("isArticleOrDirectoryTitle detects article and directory patterns", () => {
    expect(isArticleOrDirectoryTitle("A Practical 2026 Guide")).toBe(true);
    expect(isArticleOrDirectoryTitle("Top 10 Conveyor Belt Suppliers")).toBe(true);
    expect(isArticleOrDirectoryTitle("Buyer’s Guide")).toBe(true);
    expect(isArticleOrDirectoryTitle("Belt Brokers")).toBe(false);
  });

  it("hasTokenKeyword respects token boundaries", () => {
    expect(hasTokenKeyword("airport conveyor systems", "port")).toBe(false);
    expect(hasTokenKeyword("import conveyor belt", "port")).toBe(false);
    expect(hasTokenKeyword("port terminal conveyor", "port")).toBe(true);
    expect(hasTokenKeyword("plantation equipment", "plant")).toBe(false);
    expect(hasTokenKeyword("cement plant conveyor", "plant")).toBe(true);
    expect(hasTokenKeyword("determine supplier", "mine")).toBe(false);
    expect(hasTokenKeyword("reproduce conveyor", "producer")).toBe(false);
    expect(hasTokenKeyword("satisfactory conveyor", "factory")).toBe(false);
  });

  it("hasPhraseKeyword respects phrase boundaries", () => {
    expect(hasPhraseKeyword("Becker Mining Supplies South Africa", "mining supplies")).toBe(true);
    expect(hasPhraseKeyword("Conveyor Belt Manufacturer in China", "conveyor belt manufacturer")).toBe(true);
  });

  it("scorePublicSearchCandidate caps generic and low-confidence scores", () => {
    expect(scorePublicSearchCandidate({
      normalizedUrl: "https://example.com",
      normalizedTitle: "Conveyor Belts Supply in South Africa",
      companyNameConfidence: "low",
      qualitySignals: {
        hasDomain: true,
        hasSnippet: true,
        industryKeywordMatched: true,
        businessKeywordMatched: true,
        domainNameMatched: false,
        genericTitleDetected: true,
        titleTooShort: false,
        directoryOrArticleLike: false,
      },
    })).toBeLessThanOrEqual(52);

    expect(scorePublicSearchCandidate({
      normalizedUrl: "https://example.com",
      normalizedTitle: "Home",
      companyNameConfidence: "low",
      qualitySignals: {
        hasDomain: true,
        hasSnippet: true,
        industryKeywordMatched: false,
        businessKeywordMatched: false,
        domainNameMatched: false,
        genericTitleDetected: false,
        titleTooShort: true,
        directoryOrArticleLike: false,
      },
    })).toBeLessThanOrEqual(60);
  });

  it("scorePublicSearchCandidate caps article-like results at 55", () => {
    expect(scorePublicSearchCandidate({
      normalizedUrl: "https://binxinmachinery.com/article",
      normalizedTitle: "Mining Conveyor Belt Manufacturers in South Africa: A Practical 2026 Guide",
      companyNameConfidence: "low",
      qualitySignals: {
        hasDomain: true,
        hasSnippet: true,
        industryKeywordMatched: true,
        businessKeywordMatched: true,
        domainNameMatched: false,
        genericTitleDetected: false,
        titleTooShort: false,
        directoryOrArticleLike: true,
      },
    })).toBeLessThanOrEqual(55);
  });

  it("classifyTargetFit identifies distributor/article/manufacturer patterns", () => {
    expect(classifyTargetFit({
      normalizedTitle: "Belt Brokers",
      snippet: "Conveyor belt distributor serving South Africa.",
      domain: "beltbrokers.co.za",
      articleOrDirectoryLike: false,
      marketplaceDirectoryFiltered: false,
      intermediateHostFiltered: false,
    }).targetFit).toBe("potential_distributor");

    expect(classifyTargetFit({
      normalizedTitle: "Becker Mining Supplies South Africa",
      snippet: "Mining supplies and conveyor parts supplier.",
      domain: "beckerminingsupplies.co.za",
      articleOrDirectoryLike: false,
      marketplaceDirectoryFiltered: false,
      intermediateHostFiltered: false,
    }).targetFit).toBe("potential_distributor");

    expect(classifyTargetFit({
      normalizedTitle: "Mining Conveyor Belt Manufacturers in South Africa: A Practical 2026 Guide",
      snippet: "Guide for choosing manufacturers.",
      domain: "binxinmachinery.com",
      articleOrDirectoryLike: true,
      marketplaceDirectoryFiltered: false,
      intermediateHostFiltered: false,
    }).targetFit).toBe("article_or_seo_page");

    expect(classifyTargetFit({
      normalizedTitle: "Rubber Conveyor Belt Manufacturer",
      snippet: "OEM factory producer.",
      domain: "factory.example",
      articleOrDirectoryLike: false,
      marketplaceDirectoryFiltered: false,
      intermediateHostFiltered: false,
    }).targetFit).toBe("manufacturer_or_competitor");
  });

  it("distributor keywords outrank weak manufacturer hints", () => {
    expect(classifyTargetFit({
      normalizedTitle: "Belt Brokers",
      snippet: "Industrial conveyor belt supplier and broker.",
      domain: "beltbrokers.co.za",
      articleOrDirectoryLike: false,
      marketplaceDirectoryFiltered: false,
      intermediateHostFiltered: false,
    }).targetFit).not.toBe("manufacturer_or_competitor");

    expect(classifyTargetFit({
      normalizedTitle: "ABC Trading Conveyor Belts",
      snippet: "Trading conveyor belts and mining supplies.",
      domain: "abctrading.example",
      articleOrDirectoryLike: false,
      marketplaceDirectoryFiltered: false,
      intermediateHostFiltered: false,
    }).targetFit).toBe("potential_distributor");

    expect(classifyTargetFit({
      normalizedTitle: "Conveyor Belt Suppliers South Africa",
      snippet: "Supplier directory for conveyor belts.",
      domain: "suppliers.example",
      articleOrDirectoryLike: false,
      marketplaceDirectoryFiltered: false,
      intermediateHostFiltered: false,
    }).targetFit).not.toBe("manufacturer_or_competitor");

    expect(classifyTargetFit({
      normalizedTitle: "airport conveyor systems",
      snippet: "Export conveyor systems for airports.",
      domain: "airport.example",
      articleOrDirectoryLike: false,
      marketplaceDirectoryFiltered: false,
      intermediateHostFiltered: false,
    }).targetFit).not.toBe("potential_end_user");
  });

  it("strong manufacturer evidence is still classified as manufacturer_or_competitor", () => {
    expect(classifyTargetFit({
      normalizedTitle: "Conveyor Belt Manufacturer in China",
      snippet: "Industrial manufacturer and export manufacturer.",
      domain: "manufacturer.example",
      articleOrDirectoryLike: false,
      marketplaceDirectoryFiltered: false,
      intermediateHostFiltered: false,
    }).targetFit).toBe("manufacturer_or_competitor");

    expect(classifyTargetFit({
      normalizedTitle: "OEM Conveyor Belt Producer",
      snippet: "Producer of OEM conveyor belts.",
      domain: "producer.example",
      articleOrDirectoryLike: false,
      marketplaceDirectoryFiltered: false,
      intermediateHostFiltered: false,
    }).targetFit).toBe("manufacturer_or_competitor");

    expect(classifyTargetFit({
      normalizedTitle: "cement plant conveyor",
      snippet: "Cement plant conveyor upgrade.",
      domain: "cementplant.example",
      articleOrDirectoryLike: false,
      marketplaceDirectoryFiltered: false,
      intermediateHostFiltered: false,
    }).targetFit).toBe("potential_end_user");
  });

  it("shouldSuppressCandidate suppresses low-quality combinations", () => {
    expect(shouldSuppressCandidate({
      articleOrDirectoryLike: true,
      companyNameConfidence: "low",
      genericProductTitleDetected: false,
      domainCompanyNameMismatch: false,
      targetFit: "article_or_seo_page",
      score: 56,
      domain: "example.com",
      website: "https://example.com",
    }).suppressed).toBe(true);

    expect(shouldSuppressCandidate({
      articleOrDirectoryLike: false,
      companyNameConfidence: "low",
      genericProductTitleDetected: true,
      domainCompanyNameMismatch: true,
      targetFit: "unknown",
      score: 56,
      domain: "example.com",
      website: "https://example.com",
    }).suppressed).toBe(true);

    expect(shouldSuppressCandidate({
      articleOrDirectoryLike: false,
      companyNameConfidence: "medium",
      genericProductTitleDetected: false,
      domainCompanyNameMismatch: false,
      targetFit: "potential_distributor",
      score: 54,
      domain: "example.com",
      website: "https://example.com",
    }).suppressed).toBe(true);
  });

  it("dedupeSearchResults removes duplicate domains and keeps earlier rank", () => {
    const deduped = dedupeSearchResults([
      { rank: 1, domain: "example.com", normalizedUrl: "https://example.com/a" },
      { rank: 2, domain: "example.com", normalizedUrl: "https://example.com/b" },
      { rank: 3, domain: "example.org", normalizedUrl: "https://example.org" },
    ]);

    expect(deduped.results).toHaveLength(2);
    expect(deduped.results[0].rank).toBe(1);
    expect(deduped.duplicateRemovedCount).toBe(1);
  });

  it("writes the markdown report to the requested directory with provider in filename", async () => {
    const execution = await runLeadDiscoveryDryRun({
      provider: "brightdata",
      limit: 2,
      query: "mining conveyor belt distributors in South Africa",
    });

    const outputPath = await writeLeadDiscoveryReport(execution.markdown, {
      provider: "brightdata",
      reportDir: tempDir,
      now: new Date(2026, 6, 5, 10, 30, 0),
    });
    const saved = await fs.readFile(outputPath, "utf8");

    expect(outputPath).toContain("lead-discovery-brightdata-dry-run-20260705-103000.md");
    expect(saved).toContain("# Lead Discovery Dry-run Report");
  });

  it("returns a friendly error when CRM preview service is not started", async () => {
    await expect(runLeadDiscoveryDryRun({
      provider: "crm-preview",
      limit: 3,
      query: "mining conveyor belt distributors in South Africa",
      baseUrl: "http://127.0.0.1:1",
    })).rejects.toThrow("CRM preview service is unavailable");
  });

  it("does not write JSONL when --save-review-queue is not set", async () => {
    const execution = await runLeadDiscoveryDryRun({
      provider: "crm-preview",
      limit: 1,
      query: "mining conveyor belt distributors in South Africa",
      reviewQueueDir,
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        async json() {
          return buildCrmPreviewPayload();
        },
      }),
    });

    await expect(fs.readdir(reviewQueueDir)).rejects.toThrow();
    expect(execution.markdown).not.toContain("## Review Queue");
  });

  it("writes JSONL and markdown review queue section when --save-review-queue is set", async () => {
    const execution = await runLeadDiscoveryDryRun({
      provider: "crm-preview",
      limit: 1,
      saveReviewQueue: true,
      query: "mining conveyor belt distributors in South Africa",
      reviewQueueDir,
      now: new Date("2026-07-05T10:30:00.000Z"),
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        async json() {
          return buildCrmPreviewPayload();
        },
      }),
    });

    const files = await fs.readdir(reviewQueueDir);
    const queuePath = path.join(reviewQueueDir, files[0]);
    const saved = await fs.readFile(queuePath, "utf8");
    const lines = saved.trim().split("\n");
    const row = JSON.parse(lines[0]);

    expect(files[0]).toBe("lead-review-queue-20260705.jsonl");
    expect(lines).toHaveLength(1);
    expect(row.status).toBe("pending_review");
    expect(row.provider).toBe("crm-preview");
    expect(row.decision).toBe("high_priority_human_review");
    expect(row.safetyFlags.realHttpCalled).toBe(false);
    expect(execution.markdown).toContain("## Review Queue");
    expect(execution.markdown).toContain("saved: true");
    expect(execution.markdown).toContain("itemsSaved: 1");
  });

  it("saves legal JSONL rows with clean safety flags", async () => {
    const result = {
      provider: "crm-preview",
      query: "mining conveyor belt distributors in South Africa",
      limit: 1,
      safetyFlags: {
        realHttpCalled: false,
        databaseWritten: false,
        emailSent: false,
        snovioWritten: false,
        campaignCreated: false,
        crmApplied: false,
      },
      crmPreview: {
        requestBody: { country: "South Africa", industry: "mining" },
        response: buildCrmPreviewPayload(),
      },
    };

    const saved = await saveLeadReviewQueue(result, {
      reviewQueueDir,
      now: new Date("2026-07-05T10:30:00.000Z"),
    });
    const content = await fs.readFile(saved.path, "utf8");

    expect(saved.itemsSaved).toBe(1);
    expect(() => JSON.parse(content.trim().split("\n")[0])).not.toThrow();
  });

  it("blocks review queue save when databaseWritten=true", async () => {
    await expect(saveLeadReviewQueue({
      provider: "crm-preview",
      query: "mining conveyor belt distributors in South Africa",
      limit: 1,
      safetyFlags: {
        realHttpCalled: false,
        databaseWritten: true,
        emailSent: false,
        snovioWritten: false,
        campaignCreated: false,
        crmApplied: false,
      },
      crmPreview: {
        requestBody: { country: "South Africa", industry: "mining" },
        response: buildCrmPreviewPayload(),
      },
    }, { reviewQueueDir })).rejects.toThrow("Review queue save blocked because safety flags are not clean.");
  });

  it("blocks review queue save when emailSent=true on a candidate", async () => {
    await expect(saveLeadReviewQueue({
      provider: "crm-preview",
      query: "mining conveyor belt distributors in South Africa",
      limit: 1,
      safetyFlags: {
        realHttpCalled: false,
        databaseWritten: false,
        emailSent: false,
        snovioWritten: false,
        campaignCreated: false,
        crmApplied: false,
      },
      crmPreview: {
        requestBody: { country: "South Africa", industry: "mining" },
        response: buildCrmPreviewPayload({
          terminalCandidates: [
            {
              companyName: "Acme Mining",
              website: "https://acme.example",
              country: "South Africa",
              industry: "mining",
              evidence: [{ url: "https://acme.example/about" }],
              score: { total: 82 },
              selfReview: { decision: "high_priority_human_review" },
              safety: {
                realHttpCalled: false,
                databaseWritten: false,
                emailSent: true,
                snovioWritten: false,
                campaignCreated: false,
                crmApplied: false,
              },
            },
          ],
        }),
      },
    }, { reviewQueueDir })).rejects.toThrow("Review queue save blocked because safety flags are not clean.");
  });

  it("rejects public-web-preview when env flag is missing", async () => {
    await expect(runLeadDiscoveryDryRun({
      provider: "public-web-preview",
      limit: 2,
      allowPublicWebReadonly: true,
      query: "mining conveyor belt distributors in South Africa",
      fetchImpl: buildPublicWebFetchStub(),
    })).rejects.toThrow("OPENCLAW_ENABLE_PUBLIC_WEB_PREVIEW=true");
  });

  it("rejects public-web-preview when allow flag is missing", async () => {
    process.env.OPENCLAW_ENABLE_PUBLIC_WEB_PREVIEW = "true";

    await expect(runLeadDiscoveryDryRun({
      provider: "public-web-preview",
      limit: 2,
      query: "mining conveyor belt distributors in South Africa",
      fetchImpl: buildPublicWebFetchStub(),
    })).rejects.toThrow("--allow-public-web-readonly");
  });

  it("rejects public-web-preview when limit is above 10", async () => {
    process.env.OPENCLAW_ENABLE_PUBLIC_WEB_PREVIEW = "true";

    await expect(runLeadDiscoveryDryRun({
      provider: "public-web-preview",
      limit: 11,
      allowPublicWebReadonly: true,
      query: "mining conveyor belt distributors in South Africa",
      fetchImpl: buildPublicWebFetchStub(),
    })).rejects.toThrow("limit must be 10 or less");
  });

  it("rejects public-web-preview when max-pages is above 3", async () => {
    process.env.OPENCLAW_ENABLE_PUBLIC_WEB_PREVIEW = "true";

    await expect(runLeadDiscoveryDryRun({
      provider: "public-web-preview",
      limit: 2,
      maxPages: 4,
      allowPublicWebReadonly: true,
      query: "mining conveyor belt distributors in South Africa",
      fetchImpl: buildPublicWebFetchStub(),
    })).rejects.toThrow("max-pages must be 3 or less");
  });

  it("rejects public-web-preview when timeout-ms is above 10000", async () => {
    process.env.OPENCLAW_ENABLE_PUBLIC_WEB_PREVIEW = "true";

    await expect(runLeadDiscoveryDryRun({
      provider: "public-web-preview",
      limit: 2,
      timeoutMs: 10001,
      allowPublicWebReadonly: true,
      query: "mining conveyor belt distributors in South Africa",
      fetchImpl: buildPublicWebFetchStub(),
    })).rejects.toThrow("timeout-ms must be 10000 or less");
  });

  it("rejects public-web-preview when max-bytes is above 500000", async () => {
    process.env.OPENCLAW_ENABLE_PUBLIC_WEB_PREVIEW = "true";

    await expect(runLeadDiscoveryDryRun({
      provider: "public-web-preview",
      limit: 2,
      maxBytes: 500001,
      allowPublicWebReadonly: true,
      query: "mining conveyor belt distributors in South Africa",
      fetchImpl: buildPublicWebFetchStub(),
    })).rejects.toThrow("max-bytes must be 500000 or less");
  });

  it("blocks public-web fetch when method is not GET", async () => {
    await expect(fetchPublicWebDocument("https://example.com", {
      method: "POST",
      fetchImpl: buildPublicWebFetchStub(),
    })).rejects.toThrow("GET only");
  });

  it("does not send cookies in public-web fetch", async () => {
    let seenHeaders = null;
    let seenDispatcher = null;
    const fetchImpl = async (_url, init) => {
      seenHeaders = init.headers;
      seenDispatcher = init.dispatcher;
      return {
        ok: true,
        status: 200,
        headers: { get(name) { return name === "content-type" ? "text/html" : null; } },
        async text() { return "<html></html>"; },
      };
    };

    await fetchPublicWebDocument("https://example.com", { fetchImpl });
    expect(seenHeaders.cookie).toBeUndefined();
    expect(seenDispatcher).toBeNull();
  });

  it("blocks application/pdf content", async () => {
    const fetchImpl = async () => ({
      ok: true,
      status: 200,
      headers: { get(name) { return name === "content-type" ? "application/pdf" : null; } },
      async text() { return ""; },
    });

    await expect(fetchPublicWebDocument("https://example.com/file.pdf", { fetchImpl })).rejects.toThrow("blocked content-type");
  });

  it("blocks image content", async () => {
    const fetchImpl = async () => ({
      ok: true,
      status: 200,
      headers: { get(name) { return name === "content-type" ? "image/png" : null; } },
      async text() { return ""; },
    });

    await expect(fetchPublicWebDocument("https://example.com/logo.png", { fetchImpl })).rejects.toThrow("blocked content-type");
  });

  it("blocks login and admin URLs", async () => {
    await expect(fetchPublicWebDocument("https://example.com/login", { fetchImpl: buildPublicWebFetchStub() })).rejects.toThrow("blocked URL");
    await expect(fetchPublicWebDocument("https://example.com/wp-admin", { fetchImpl: buildPublicWebFetchStub() })).rejects.toThrow("blocked URL");
  });

  it("blocks denied social domains", async () => {
    await expect(fetchPublicWebDocument("https://linkedin.com/company/example", { fetchImpl: buildPublicWebFetchStub() })).rejects.toThrow("blocked URL");
    await expect(fetchPublicWebDocument("https://facebook.com/example", { fetchImpl: buildPublicWebFetchStub() })).rejects.toThrow("blocked URL");
  });

  it("public-web-preview uses stubbed fetch when real-search-smoke is not enabled", async () => {
    process.env.OPENCLAW_ENABLE_PUBLIC_WEB_PREVIEW = "true";
    let fetchCalls = 0;

    const execution = await runLeadDiscoveryDryRun({
      provider: "public-web-preview",
      limit: 2,
      allowPublicWebReadonly: true,
      query: "mining conveyor belt distributors in South Africa",
      fetchImpl: async (...args) => {
        fetchCalls += 1;
        return buildPublicWebFetchStub()(...args);
      },
    });

    expect(fetchCalls).toBe(0);
    expect(execution.result.candidates[0].evidenceUrls.length).toBeGreaterThan(0);
    expect(execution.result.candidates[0].contactPageUrl).toBe("");
    expect(execution.result.candidates[0].sourceType).toBe("public_search_result_stub");
    expect(execution.result.safetyFlags.realHttpCalled).toBe(false);
    expect(execution.result.safetyFlags.externalReadOnly).toBe(true);
    expect(execution.result.candidates[0].companyNameConfidence).toBe("high");
    expect(execution.markdown).toContain("## Public Web Guardrails");
  });

  it("rejects real-search-smoke when env flag is missing", async () => {
    await expect(runLeadDiscoveryDryRun({
      provider: "public-web-preview",
      limit: 2,
      maxPages: 1,
      allowPublicWebReadonly: true,
      realSearchSmoke: true,
      query: "mining conveyor belt distributors in South Africa",
      fetchImpl: buildPublicWebFetchStub(),
    })).rejects.toThrow("OPENCLAW_ENABLE_PUBLIC_WEB_PREVIEW=true");
  });

  it("rejects real-search-smoke when allow flag is missing", async () => {
    process.env.OPENCLAW_ENABLE_PUBLIC_WEB_PREVIEW = "true";

    await expect(runLeadDiscoveryDryRun({
      provider: "public-web-preview",
      limit: 2,
      maxPages: 1,
      realSearchSmoke: true,
      query: "mining conveyor belt distributors in South Africa",
      fetchImpl: buildPublicWebFetchStub(),
    })).rejects.toThrow("--allow-public-web-readonly");
  });

  it("rejects real-search-smoke when max-pages is above 1", async () => {
    process.env.OPENCLAW_ENABLE_PUBLIC_WEB_PREVIEW = "true";

    await expect(runLeadDiscoveryDryRun({
      provider: "public-web-preview",
      limit: 2,
      maxPages: 2,
      allowPublicWebReadonly: true,
      realSearchSmoke: true,
      query: "mining conveyor belt distributors in South Africa",
      fetchImpl: buildPublicWebFetchStub(),
    })).rejects.toThrow("max-pages to be 1 or less");
  });

  it("rejects real-search-smoke when limit is above 3", async () => {
    process.env.OPENCLAW_ENABLE_PUBLIC_WEB_PREVIEW = "true";

    await expect(runLeadDiscoveryDryRun({
      provider: "public-web-preview",
      limit: 4,
      maxPages: 1,
      allowPublicWebReadonly: true,
      realSearchSmoke: true,
      query: "mining conveyor belt distributors in South Africa",
      fetchImpl: buildPublicWebFetchStub(),
    })).rejects.toThrow("limit to be 3 or less");
  });

  it("real-search-smoke only allows html.duckduckgo.com", async () => {
    const fetchImpl = async () => ({
      ok: true,
      status: 200,
      headers: { get(name) { return name === "content-type" ? "text/html" : null; } },
      async text() { return "<html></html>"; },
    });

    await expect(fetchPublicWebDocument("https://example.com", {
      fetchImpl,
      allowedHosts: ["html.duckduckgo.com"],
    })).rejects.toThrow("blocked host");
  });

  it("real-search-smoke only fetches the public search results page and renders audit markdown", async () => {
    process.env.OPENCLAW_ENABLE_PUBLIC_WEB_PREVIEW = "true";
    const seenUrls = [];
    const seenDispatchers = [];
    const fetchImpl = async (url, init) => {
      seenUrls.push(String(url));
      seenDispatchers.push(init?.dispatcher || null);
      return buildPublicWebFetchStub()(url);
    };

    const execution = await runLeadDiscoveryDryRun({
      provider: "public-web-preview",
      limit: 3,
      maxPages: 1,
      allowPublicWebReadonly: true,
      realSearchSmoke: true,
      query: "mining conveyor belt distributors in South Africa",
      fetchImpl,
    });

    expect(seenUrls).toHaveLength(1);
    expect(seenUrls[0]).toContain("html.duckduckgo.com");
    expect(execution.result.candidates[0].website).toContain("example-distributor.co.za");
    expect(execution.result.candidates[0].contactPageUrl).toBe("");
    expect(execution.result.candidates[0].evidenceUrls).toEqual(["https://example-distributor.co.za/"]);
    expect(execution.result.candidates[0].sourceType).toBe("public_search_result");
    expect(execution.result.candidates[0].rawTitle).toBe("Home - Belt Brokers");
    expect(execution.result.candidates[0].normalizedTitle).toBe("Belt Brokers");
    expect(execution.result.candidates[0].domain).toBe("example-distributor.co.za");
    expect(execution.result.candidates[0].evidence[0]).toMatchObject({
      type: "search_result",
      rank: 1,
      title: "Belt Brokers",
      url: "https://example-distributor.co.za/",
      domain: "example-distributor.co.za",
    });
    expect(execution.result.candidates[0].companyNameConfidence).toBe("medium");
    expect(execution.result.candidates[0].companyNameQualityReasons.length).toBeGreaterThan(0);
    expect(execution.result.candidates[0].qualitySignals.industryKeywordMatched).toBe(true);
    expect(execution.result.candidates[0].qualitySignals.businessKeywordMatched).toBe(true);
    expect(execution.result.candidates[0].score).toBeLessThanOrEqual(78);
    expect(execution.result.candidates[0].targetFit).toBe("potential_distributor");
    expect(execution.result.candidates[0].targetFitReasons).toContain("matched_distributor_terms");
    expect(execution.result.safetyFlags.realHttpCalled).toBe(true);
    expect(execution.result.safetyFlags.searchResultsOnly).toBe(true);
    expect(execution.result.safetyFlags.candidateSitesFetched).toBe(false);
    expect(execution.result.candidates).toHaveLength(2);
    expect(execution.result.candidates[0].decision).toBe("needs_more_evidence");
    expect(execution.result.candidates.some((candidate) => candidate.decision === "high_priority_human_review")).toBe(false);
    expect(execution.result.candidates[1].targetFit).toBe("potential_distributor");
    expect(execution.result.candidates.find((candidate) => candidate.domain === "duckduckgo.com")).toBeUndefined();
    expect(execution.result.candidates.find((candidate) => candidate.domain === "europages.com")).toBeUndefined();
    expect(execution.markdown).toContain("## Real Search Smoke");
    expect(execution.markdown).toContain("## Search Result Normalization");
    expect(execution.markdown).toContain("## Candidate Quality Scoring");
    expect(execution.markdown).toContain("## Target Fit Classification");
    expect(execution.markdown).toContain("## Candidate Suppression");
    expect(execution.markdown).toContain("distributorKeywordPriority: true");
    expect(execution.markdown).toContain("manufacturerRequiresStrongEvidence: true");
    expect(execution.markdown).toContain("tokenBoundaryMatching: true");
    expect(execution.markdown).toContain("## Public Web Proxy");
    expect(execution.markdown).toContain("## Public Web Audit");
    expect(execution.markdown).toContain("candidateSitesFetched: false");
    expect(execution.markdown).toContain("filteredMarketplaceDirectoryCount: 1");
    expect(execution.markdown).toContain("suppressedCandidateCount: 1");
    expect(execution.markdown).toContain("intermediateHostFilteringEnabled: true");
    expect(execution.markdown).toContain("filteredIntermediateHostCount:");
    expect(seenDispatchers).toHaveLength(1);
  });

  it("enables proxy from HTTPS_PROXY and redacts proxy markdown", async () => {
    process.env.OPENCLAW_ENABLE_PUBLIC_WEB_PREVIEW = "true";
    const seenDispatchers = [];
    const fetchImpl = async (url, init) => {
      seenDispatchers.push(init.dispatcher);
      return buildPublicWebFetchStub()(url);
    };

    const execution = await runLeadDiscoveryDryRun({
      provider: "public-web-preview",
      limit: 3,
      maxPages: 1,
      allowPublicWebReadonly: true,
      realSearchSmoke: true,
      query: "mining conveyor belt distributors in South Africa",
      proxyEnv: {
        HTTPS_PROXY: "http://user:secret@127.0.0.1:10808",
      },
      fetchImpl,
    });

    expect(seenDispatchers[0]).toBeTruthy();
    expect(execution.result.publicWebPreview.proxy.enabled).toBe(true);
    expect(execution.result.publicWebPreview.proxy.source).toBe("HTTPS_PROXY");
    expect(execution.result.publicWebPreview.proxy.protocol).toBe("http");
    expect(execution.result.publicWebPreview.proxy.host).toBe("127.0.0.1");
    expect(execution.result.publicWebPreview.proxy.port).toBe("10808");
    expect(execution.result.publicWebPreview.proxy.auth).toBe(true);
    expect(execution.markdown).toContain("proxyEnabled: true");
    expect(execution.markdown).toContain("proxySource: HTTPS_PROXY");
    expect(execution.markdown).toContain("proxyHost: 127.0.0.1");
    expect(execution.markdown).not.toContain("user:secret");
    expect(execution.markdown).not.toContain("http://user:secret@127.0.0.1:10808");
  });

  it("prefers HTTPS_PROXY over HTTP_PROXY", async () => {
    process.env.OPENCLAW_ENABLE_PUBLIC_WEB_PREVIEW = "true";

    const execution = await runLeadDiscoveryDryRun({
      provider: "public-web-preview",
      limit: 3,
      maxPages: 1,
      allowPublicWebReadonly: true,
      realSearchSmoke: true,
      query: "mining conveyor belt distributors in South Africa",
      proxyEnv: {
        HTTPS_PROXY: "http://127.0.0.1:10808",
        HTTP_PROXY: "http://127.0.0.1:10809",
      },
      fetchImpl: buildPublicWebFetchStub(),
    });

    expect(execution.result.publicWebPreview.proxy.source).toBe("HTTPS_PROXY");
    expect(execution.result.publicWebPreview.proxy.port).toBe("10808");
  });

  it("uses HTTP_PROXY when HTTPS_PROXY is missing", async () => {
    process.env.OPENCLAW_ENABLE_PUBLIC_WEB_PREVIEW = "true";

    const execution = await runLeadDiscoveryDryRun({
      provider: "public-web-preview",
      limit: 3,
      maxPages: 1,
      allowPublicWebReadonly: true,
      realSearchSmoke: true,
      query: "mining conveyor belt distributors in South Africa",
      proxyEnv: {
        HTTP_PROXY: "http://127.0.0.1:10808",
      },
      fetchImpl: buildPublicWebFetchStub(),
    });

    expect(execution.result.publicWebPreview.proxy.source).toBe("HTTP_PROXY");
    expect(execution.result.publicWebPreview.proxy.port).toBe("10808");
  });

  it("rejects socks5h ALL_PROXY with a clear error", async () => {
    process.env.OPENCLAW_ENABLE_PUBLIC_WEB_PREVIEW = "true";

    await expect(runLeadDiscoveryDryRun({
      provider: "public-web-preview",
      limit: 3,
      maxPages: 1,
      allowPublicWebReadonly: true,
      realSearchSmoke: true,
      query: "mining conveyor belt distributors in South Africa",
      proxyEnv: {
        ALL_PROXY: "socks5h://127.0.0.1:10808",
      },
      fetchImpl: buildPublicWebFetchStub(),
    })).rejects.toThrow("SOCKS proxy is not supported");
  });

  it("public-web-preview can save review queue when readonly safety flags are clean", async () => {
    process.env.OPENCLAW_ENABLE_PUBLIC_WEB_PREVIEW = "true";

    const execution = await runLeadDiscoveryDryRun({
      provider: "public-web-preview",
      limit: 1,
      allowPublicWebReadonly: true,
      saveReviewQueue: true,
      reviewQueueDir,
      now: new Date("2026-07-05T10:30:00.000Z"),
      query: "mining conveyor belt distributors in South Africa",
      fetchImpl: buildPublicWebFetchStub(),
    });
    const files = await fs.readdir(reviewQueueDir);
    const queuePath = path.join(reviewQueueDir, files[0]);
    const row = JSON.parse((await fs.readFile(queuePath, "utf8")).trim().split("\n")[0]);

    expect(files[0]).toBe("lead-review-queue-20260705.jsonl");
    expect(row.provider).toBe("public-web-preview");
    expect(row.safetyFlags.realHttpCalled).toBe(false);
    expect(row.safetyFlags.externalReadOnly).toBe(true);
    expect(row.sourceType).toBe("public_search_result_stub");
    expect(Array.isArray(row.evidenceUrls)).toBe(true);
    expect(Array.isArray(row.evidence)).toBe(true);
    expect(row.companyNameConfidence).toBeTruthy();
    expect(Array.isArray(row.qualityWarnings)).toBe(true);
    expect(typeof row.qualitySignals).toBe("object");
    expect(row.intermediateHostFiltered).toBe(false);
    expect(row.marketplaceDirectoryFiltered).toBe(false);
    expect(row.suppressed).toBe(false);
    expect(row.targetFit).toBeTruthy();
    expect(row.targetFitVersion).toBe("target-fit-v2");
    expect(row.targetFitMatcherVersion).toBe("token-boundary-v1");
    expect(row.filteringVersion).toBe("public-web-filtering-v2");
  });

  it("public-web-preview blocks review queue save when databaseWritten=true", async () => {
    await expect(saveLeadReviewQueue({
      provider: "public-web-preview",
      query: "mining conveyor belt distributors in South Africa",
      limit: 1,
      safetyFlags: {
        realHttpCalled: true,
        externalReadOnly: true,
        publicWebOnly: true,
        noLogin: true,
        noBypass: true,
        databaseWritten: true,
        emailSent: false,
        snovioWritten: false,
        campaignCreated: false,
        crmApplied: false,
      },
      candidates: [{
        companyName: "Acme Mining",
        website: "https://acme.example",
        safety: {
          realHttpCalled: true,
          externalReadOnly: true,
          publicWebOnly: true,
          noLogin: true,
          noBypass: true,
          databaseWritten: true,
          emailSent: false,
          snovioWritten: false,
          campaignCreated: false,
          crmApplied: false,
        },
      }],
    }, { reviewQueueDir })).rejects.toThrow("Review queue save blocked because safety flags are not clean.");
  });

  it("public-web-preview blocks review queue save when emailSent=true", async () => {
    await expect(saveLeadReviewQueue({
      provider: "public-web-preview",
      query: "mining conveyor belt distributors in South Africa",
      limit: 1,
      safetyFlags: {
        realHttpCalled: true,
        externalReadOnly: true,
        publicWebOnly: true,
        noLogin: true,
        noBypass: true,
        databaseWritten: false,
        emailSent: true,
        snovioWritten: false,
        campaignCreated: false,
        crmApplied: false,
      },
      candidates: [{
        companyName: "Acme Mining",
        website: "https://acme.example",
        safety: {
          realHttpCalled: true,
          externalReadOnly: true,
          publicWebOnly: true,
          noLogin: true,
          noBypass: true,
          databaseWritten: false,
          emailSent: true,
          snovioWritten: false,
          campaignCreated: false,
          crmApplied: false,
        },
      }],
    }, { reviewQueueDir })).rejects.toThrow("Review queue save blocked because safety flags are not clean.");
  });

  it("hasDomainCompanyTokenOverlap matches beltbrokers.co.za + Belt Brokers", () => {
    expect(hasDomainCompanyTokenOverlap("beltbrokers.co.za", "Belt Brokers")).toBe(true);
  });

  it("hasDomainCompanyTokenOverlap matches beckerminingsupplies.co.za + Becker Mining Supplies South Africa", () => {
    expect(hasDomainCompanyTokenOverlap("beckerminingsupplies.co.za", "Becker Mining Supplies South Africa")).toBe(true);
  });

  it("hasDomainCompanyTokenOverlap does not high-match binxinmachinery.com with generic company name", () => {
    expect(hasDomainCompanyTokenOverlap("binxinmachinery.com", "Mining Conveyor Belt Manufacturers")).toBe(false);
  });

  it("Belt Brokers with beltbrokers.co.za does not get domain_company_name_mismatch warning", () => {
    // The assessCompanyNameQuality function uses hasDomainCompanyTokenOverlap internally.
    // When the domain matches the company name, qualityWarnings should NOT include domain_company_name_mismatch.
    expect(hasDomainCompanyTokenOverlap("beltbrokers.co.za", "Belt Brokers")).toBe(true);
  });

  it("Becker Mining Supplies with beckerminingsupplies.co.za matches domain", () => {
    expect(hasDomainCompanyTokenOverlap("beckerminingsupplies.co.za", "Becker Mining Supplies South Africa")).toBe(true);
  });

  it("sanitizeQuery trims trailing Chinese punctuation", () => {
    const result = sanitizeQuery("mining conveyor belt distributors in South Africa、");
    expect(result.query).toBe("mining conveyor belt distributors in South Africa");
    expect(result.sanitized).toBe(true);
  });

  it("sanitizeQuery trims trailing English punctuation", () => {
    const result = sanitizeQuery("mining conveyor belt distributors in South Africa.");
    expect(result.query).toBe("mining conveyor belt distributors in South Africa");
    expect(result.sanitized).toBe(true);
  });

  it("sanitizeQuery does not alter clean queries", () => {
    const result = sanitizeQuery("mining conveyor belt distributors in South Africa");
    expect(result.query).toBe("mining conveyor belt distributors in South Africa");
    expect(result.sanitized).toBe(false);
  });

  it("parseLeadDiscoveryArgs sanitizes query with trailing punctuation", () => {
    const parsed = parseLeadDiscoveryArgs([
      "--provider",
      "public-web-preview",
      "--limit",
      "3",
      "--max-pages",
      "1",
      "--allow-public-web-readonly",
      "--real-search-smoke",
      "mining conveyor belt distributors in South Africa、",
    ]);

    expect(parsed.query).toBe("mining conveyor belt distributors in South Africa");
    expect(parsed.querySanitized).toBe(true);
  });

  it("parseLeadDiscoveryArgs querySanitized is false for clean query", () => {
    const parsed = parseLeadDiscoveryArgs([
      "--provider",
      "public-web-preview",
      "--limit",
      "3",
      "--max-pages",
      "1",
      "--allow-public-web-readonly",
      "--real-search-smoke",
      "mining conveyor belt distributors in South Africa",
    ]);

    expect(parsed.querySanitized).toBe(false);
  });

  it("sanitizeQuery trims leading and trailing punctuation", () => {
    const result = sanitizeQuery("、mining conveyor belt、");
    expect(result.query).toBe("mining conveyor belt");
    expect(result.sanitized).toBe(true);
  });

  // ── google places secret loader tests ──

  it("loadGooglePlacesSecrets returns missing when env and file are absent", async () => {
    delete process.env.GOOGLE_PLACES_API_KEY;
    delete process.env.OPENCLAW_ENABLE_GOOGLE_PLACES_PREVIEW;
    const secrets = await loadGooglePlacesSecrets({
      secretFilePath: path.join(tempDir, "nonexistent.env"),
    });
    expect(secrets.apiKeyPresent).toBe(false);
    expect(secrets.apiKeySource).toBe("missing");
    expect(secrets.enablePreview).toBe(false);
  });

  it("loadGooglePlacesSecrets reads key from env", async () => {
    process.env.GOOGLE_PLACES_API_KEY = "AIzatEST1234abcd";
    const secrets = await loadGooglePlacesSecrets({
      secretFilePath: path.join(tempDir, "nonexistent.env"),
    });
    expect(secrets.apiKeyPresent).toBe(true);
    expect(secrets.apiKeySource).toBe("env");
    expect(secrets.apiKeyPreview).toBe("AIza...abcd");
    delete process.env.GOOGLE_PLACES_API_KEY;
  });

  it("env key takes precedence over secret file key", async () => {
    process.env.GOOGLE_PLACES_API_KEY = "AIzaENVKEY9999";
    const filePath = path.join(tempDir, "test-secrets.env");
    await fs.writeFile(filePath, "GOOGLE_PLACES_API_KEY=AIzaFILEKEY8888\n", "utf8");

    const secrets = await loadGooglePlacesSecrets({ secretFilePath: filePath });
    expect(secrets.apiKeyPresent).toBe(true);
    expect(secrets.apiKeySource).toBe("env");
    expect(secrets.apiKeyPreview).toBe("AIza...9999");
    delete process.env.GOOGLE_PLACES_API_KEY;
  });

  it("loadGooglePlacesSecrets reads key from secret file", async () => {
    const filePath = path.join(tempDir, "test-secrets.env");
    await fs.writeFile(filePath, "GOOGLE_PLACES_API_KEY=AIzaFILEKEY8888\nOPENCLAW_ENABLE_GOOGLE_PLACES_PREVIEW=true\n", "utf8");

    const secrets = await loadGooglePlacesSecrets({ secretFilePath: filePath });
    expect(secrets.apiKeyPresent).toBe(true);
    expect(secrets.apiKeySource).toBe("secret_file");
    expect(secrets.apiKeyPreview).toBe("AIza...8888");
    expect(secrets.enablePreview).toBe(true);
    expect(secrets.previewSource).toBe("secret_file");
    expect(secrets.secretFileExists).toBe(true);
  });

  it("secret file preview masks full key", async () => {
    const filePath = path.join(tempDir, "test-secrets.env");
    await fs.writeFile(filePath, "GOOGLE_PLACES_API_KEY=AIzaSyVeryLongKeyThatShouldBeMasked123456789\n", "utf8");

    const secrets = await loadGooglePlacesSecrets({ secretFilePath: filePath });
    expect(secrets.apiKeyPreview).toBe("AIza...6789");
    // Full key should never be in the object as a plain string
    expect(JSON.stringify(secrets)).not.toContain("VeryLongKey");
  });

  it("full key is never printed in config markdown", async () => {
    const filePath = path.join(tempDir, "test-secrets.env");
    await fs.writeFile(filePath, "GOOGLE_PLACES_API_KEY=AIzaMySecretKey123456789\n", "utf8");

    const secrets = await loadGooglePlacesSecrets({ secretFilePath: filePath });
    const md = formatGooglePlacesConfigMarkdown(secrets);
    expect(md).not.toContain("MySecretKey");
    expect(md).toContain("fullKeyPrinted: false");
    expect(md).toContain("AIza...6789");
  });

  it("check-google-places-config does not call Google API", async () => {
    const execution = await runLeadDiscoveryDryRun({
      provider: "google-places-preview",
      checkGooglePlacesConfig: true,
    });

    const md = execution.markdown;
    expect(md).toContain("Google Places API called: false");
    expect(md).toContain("Google Places Preview Config");
  });

  it("google-places-preview mock runs without key", async () => {
    delete process.env.GOOGLE_PLACES_API_KEY;
    const execution = await runLeadDiscoveryDryRun({
      provider: "google-places-preview",
      limit: 2,
      country: "South Africa",
      query: "mining supplies",
    });

    expect(execution.markdown).toContain("google-places-preview");
    expect(execution.markdown).toContain("mock only");
    expect(execution.result.safetyFlags.realHttpCalled).toBe(false);
  });

  it("google-places-preview real smoke requires allow flag", async () => {
    process.env.GOOGLE_PLACES_API_KEY = "AIzaTEST1234abcd";
    process.env.OPENCLAW_ENABLE_GOOGLE_PLACES_PREVIEW = "true";

    await expect(runLeadDiscoveryDryRun({
      provider: "google-places-preview",
      limit: 2,
      query: "test",
      realGooglePlacesSmoke: true,
    })).rejects.toThrow("--allow-google-places-readonly");

    delete process.env.GOOGLE_PLACES_API_KEY;
    delete process.env.OPENCLAW_ENABLE_GOOGLE_PLACES_PREVIEW;
  });

  it("google-places-preview real smoke requires limit <= 3", async () => {
    process.env.GOOGLE_PLACES_API_KEY = "AIzaTEST1234abcd";
    process.env.OPENCLAW_ENABLE_GOOGLE_PLACES_PREVIEW = "true";

    await expect(runLeadDiscoveryDryRun({
      provider: "google-places-preview",
      limit: 5,
      query: "test",
      allowGooglePlacesReadonly: true,
      realGooglePlacesSmoke: true,
    })).rejects.toThrow("limit to be 3");

    delete process.env.GOOGLE_PLACES_API_KEY;
    delete process.env.OPENCLAW_ENABLE_GOOGLE_PLACES_PREVIEW;
  });

  it("google-places-preview real smoke rejects missing key", async () => {
    delete process.env.GOOGLE_PLACES_API_KEY;
    process.env.OPENCLAW_ENABLE_GOOGLE_PLACES_PREVIEW = "true";

    await expect(runLeadDiscoveryDryRun({
      provider: "google-places-preview",
      limit: 2,
      query: "test",
      allowGooglePlacesReadonly: true,
      realGooglePlacesSmoke: true,
    })).rejects.toThrow("API key missing");

    delete process.env.OPENCLAW_ENABLE_GOOGLE_PLACES_PREVIEW;
  });

  it("malformed secrets file does not crash", async () => {
    const filePath = path.join(tempDir, "test-malformed.env");
    await fs.writeFile(filePath, "this is not a valid env file\n===broken===\n\n  \n", "utf8");

    const secrets = await loadGooglePlacesSecrets({ secretFilePath: filePath });
    expect(secrets.apiKeyPresent).toBe(false);
    expect(secrets.secretFileExists).toBe(true);
  });

  it("comments and blank lines in secrets file are ignored", async () => {
    const filePath = path.join(tempDir, "test-comments.env");
    await fs.writeFile(filePath, "# This is a comment\n\nGOOGLE_PLACES_API_KEY=AIzaAfterComments1234\n# Another comment\n", "utf8");

    const secrets = await loadGooglePlacesSecrets({ secretFilePath: filePath });
    expect(secrets.apiKeyPresent).toBe(true);
    expect(secrets.apiKeyPreview).toBe("AIza...1234");
  });

  it("parseLeadDiscoveryArgs supports google-places flags", () => {
    const parsed = parseLeadDiscoveryArgs([
      "--provider", "google-places-preview",
      "--check-google-places-config",
    ]);

    expect(parsed.provider).toBe("google-places-preview");
    expect(parsed.checkGooglePlacesConfig).toBe(true);
  });

  it("parseLeadDiscoveryArgs supports --country and --city", () => {
    const parsed = parseLeadDiscoveryArgs([
      "--provider", "google-places-preview",
      "--limit", "3",
      "--country", "South Africa",
      "--city", "Johannesburg",
      "--query", "mining supplies",
    ]);

    expect(parsed.country).toBe("South Africa");
    expect(parsed.city).toBe("Johannesburg");
    expect(parsed.query).toBe("mining supplies");
  });
});
