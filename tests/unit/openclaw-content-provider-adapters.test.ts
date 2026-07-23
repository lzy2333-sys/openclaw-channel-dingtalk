import { describe, expect, it, vi } from "vitest";
import { createOpenClawContentProviders } from "../../src/research/openclaw-content-provider-adapters.js";

const INPUT = {
  runId: "run-1",
  companyId: "company-1",
  requestedUrl: "https://example.com/",
  canonicalUrl: "https://example.com/",
  canonicalDomain: "example.com",
  pageType: "homepage" as const,
  timeoutMs: 1_000,
};

describe("OpenClaw content provider network authorization", () => {
  it("does not call any provider implementation when network access is not authorized", async () => {
    const scraplingFetch = vi.fn();
    const fetchResearchUrlWithExa = vi.fn();
    const fetchResearchUrlWithFirecrawl = vi.fn();
    const providers = createOpenClawContentProviders({
      networkAllowed: false,
      implementations: {
        scraplingFetch,
        fetchResearchUrlWithExa,
        fetchResearchUrlWithFirecrawl,
      },
    });

    const results = await Promise.all([
      providers.scrapling.fetch(INPUT),
      providers.exa.fetch(INPUT),
      providers.firecrawl.fetch(INPUT),
    ]);

    expect(results.map((result) => result.failureCode)).toEqual([
      "NETWORK_ACCESS_NOT_AUTHORIZED",
      "NETWORK_ACCESS_NOT_AUTHORIZED",
      "NETWORK_ACCESS_NOT_AUTHORIZED",
    ]);
    expect(scraplingFetch).not.toHaveBeenCalled();
    expect(fetchResearchUrlWithExa).not.toHaveBeenCalled();
    expect(fetchResearchUrlWithFirecrawl).not.toHaveBeenCalled();
  });
});
