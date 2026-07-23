import { describe, expect, it, vi } from "vitest";
import type {
  ContentFetchResult,
  ResearchPageType,
} from "../../src/research/content-fetch-router.js";
import { buildCustomerOutreachResearchPackage } from "../../src/research/customer-outreach-research-service.js";

function page(url: string, pageType: ResearchPageType, text: string): ContentFetchResult {
  return {
    requestedUrl: url,
    canonicalUrl: url,
    finalUrl: url,
    pageType,
    status: "SUCCESS",
    usable: true,
    providerUsed: "scrapling",
    attempts: [
      {
        provider: "scrapling",
        startedAt: "2026-07-23T00:00:00.000Z",
        finishedAt: "2026-07-23T00:00:01.000Z",
        status: "SUCCESS",
        failureCode: null,
        priorFailureCode: null,
        httpStatus: 200,
        contentLength: text.length,
        contentSha256: "a".repeat(64),
        costOrCreditMetadata: {},
      },
    ],
    httpStatus: 200,
    title: "Example",
    text,
    html: null,
    publishedAt: null,
    retrievedAt: "2026-07-23T00:00:01.000Z",
    contentSha256: "a".repeat(64),
    failureReasons: [],
    cacheStatus: "MISS",
    telemetry: {
      stateTransitions: ["START", "SCRAPLING_SUCCESS_STOP"],
      providerCalls: { scrapling: 1, exa: 0, firecrawl: 0 },
    },
  };
}

const candidates = [
  {
    url: "https://example.com/",
    canonicalUrl: "https://example.com/",
    pageType: "homepage" as const,
    title: null,
    searchSnippet: null,
  },
  {
    url: "https://example.com/about",
    canonicalUrl: "https://example.com/about",
    pageType: "about" as const,
    title: null,
    searchSnippet: null,
  },
  {
    url: "https://example.com/contact",
    canonicalUrl: "https://example.com/contact",
    pageType: "contact" as const,
    title: null,
    searchSnippet: null,
  },
];

describe("customer outreach research package", () => {
  it("preserves page hashes/provider provenance and never promotes search snippets", async () => {
    const fetcher = vi.fn(async (input: { requestedUrl: string; pageType: ResearchPageType }) =>
      page(
        input.requestedUrl,
        input.pageType,
        "Example Industrial serves mining and construction customers. info@example.com",
      ),
    );

    const result = await buildCustomerOutreachResearchPackage({
      runId: "run-1",
      companyId: "company-1",
      companyName: "Example Industrial",
      canonicalDomain: "example.com",
      officialWebsite: "https://example.com/",
      companyIdentity: { status: "VERIFIED" },
      pageCandidates: candidates,
      officialSocialCandidates: [],
      sourceDiscoveryTelemetry: {},
      maxPagesPerCompany: 2,
      providerBudget: { maxScraplingCalls: 3, maxExaCalls: 3, maxFirecrawlCalls: 3 },
      timeoutPolicy: { scraplingMs: 1_000, exaMs: 1_000, firecrawlMs: 1_000 },
      fetchResearchPageWithCascade: fetcher,
    });

    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(result.sourcePages.every((source) => source.sourceSha256 === "a".repeat(64))).toBe(true);
    expect(result.sourcePages.every((source) => source.providerUsed === "scrapling")).toBe(true);
    expect(result.safety.searchSnippetsPromotedToVerifiedFact).toBe(false);
  });

  it("keeps a real company with limited pages and no email for contact enrichment", async () => {
    const result = await buildCustomerOutreachResearchPackage({
      runId: "run-1",
      companyId: "company-1",
      companyName: "Example Industrial",
      canonicalDomain: "example.com",
      officialWebsite: "https://example.com/",
      companyIdentity: { status: "VERIFIED" },
      pageCandidates: candidates.slice(0, 1),
      officialSocialCandidates: [],
      sourceDiscoveryTelemetry: {},
      maxPagesPerCompany: 3,
      providerBudget: { maxScraplingCalls: 3, maxExaCalls: 3, maxFirecrawlCalls: 3 },
      timeoutPolicy: { scraplingMs: 1_000, exaMs: 1_000, firecrawlMs: 1_000 },
      fetchResearchPageWithCascade: async (input) =>
        page(
          input.requestedUrl,
          input.pageType,
          "Example Industrial provides engineering services for industrial applications.",
        ),
    });

    expect(result.researchStatus).toBe("LIMITED_BUT_USABLE");
    expect(result.contactEnrichmentStatus).toBe("CONTACT_ENRICHMENT_REQUIRED");
    expect(result.researchConfidence).toBe("MEDIUM");
    expect(result.safety.databaseMutations).toBe(0);
  });
});
