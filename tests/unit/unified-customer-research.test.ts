import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { ContentFetchProvider } from "../../src/research/content-fetch-router.js";
import { runUnifiedCustomerResearch } from "../../src/research/unified-customer-research.js";

describe("unified customer research entrypoint", () => {
  it("uses the strict router, writes no business data, and returns a sourced package", async () => {
    const cacheDir = mkdtempSync(join(tmpdir(), "openclaw-research-cache-"));
    const scrapling: ContentFetchProvider = {
      name: "scrapling",
      fetch: vi.fn(async (input) => ({
        status: "SUCCESS" as const,
        finalUrl: input.requestedUrl,
        httpStatus: 200,
        title: "Example Industrial",
        text: "Example Industrial manufactures equipment for mining and construction applications. Contact info@example.com.",
        html: null,
        publishedAt: null,
        providerMetadata: {},
      })),
    };
    const exa: ContentFetchProvider = {
      name: "exa",
      fetch: vi.fn(async () => {
        throw new Error("EXA_MUST_NOT_RUN");
      }),
    };
    const firecrawl: ContentFetchProvider = {
      name: "firecrawl",
      fetch: vi.fn(async () => {
        throw new Error("FIRECRAWL_MUST_NOT_RUN");
      }),
    };
    try {
      const result = await runUnifiedCustomerResearch(
        {
          runId: "run-1",
          companyId: "company-1",
          market: "Rwanda",
          country: "Rwanda",
          industryKeywords: ["mining"],
          companyName: "Example Industrial",
          knownDomain: "example.com",
          knownWebsite: "https://example.com/",
          companyIdentity: { status: "VERIFIED" },
          googlePlacesEvidence: [
            {
              placeId: "place-1",
              companyName: "Example Industrial",
              website: "https://example.com/",
              address: "1 Industrial Road",
              phone: null,
              category: "manufacturer",
              source: "google_places_api",
            },
          ],
          budgets: {
            maxGooglePlacesCalls: 1,
            maxGoogleKeywordCalls: 1,
            maxScraplingCalls: 2,
            maxExaCalls: 1,
            maxFirecrawlCalls: 1,
            maxPagesPerCompany: 2,
          },
          timeoutPolicy: { scraplingMs: 1_000, exaMs: 1_000, firecrawlMs: 1_000 },
          networkAllowed: false,
          cacheDir,
        },
        {
          contentProviders: { scrapling, exa, firecrawl },
          googleKeywordProvider: {
            status: () => ({ configured: true, missingConfiguration: [] }),
            search: async (query) => [
              {
                title: "About Example",
                url: "https://example.com/about",
                snippet: "Search summary",
                query,
              },
            ],
          },
        },
      );

      expect(result.providerCascade.order).toEqual(["scrapling", "exa", "firecrawl"]);
      expect(result.research.sourcePages).toHaveLength(2);
      expect(result.research.sourcePages.every((page) => page.sourceSha256)).toBe(true);
      expect(exa.fetch).not.toHaveBeenCalled();
      expect(firecrawl.fetch).not.toHaveBeenCalled();
      expect(result.research.safety.databaseMutations).toBe(0);
      expect(result.research.safety.emailsSent).toBe(0);
    } finally {
      rmSync(cacheDir, { recursive: true, force: true });
    }
  });
});
