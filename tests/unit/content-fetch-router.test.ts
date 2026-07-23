import { describe, expect, it, vi } from "vitest";
import {
  createContentFetchRouter,
  createMemoryResearchPageCache,
  type ContentFetchProvider,
  type ContentFetchProviderResult,
} from "../../src/research/content-fetch-router.js";

const BASE_INPUT = {
  runId: "run-1",
  companyId: "company-1",
  requestedUrl: "https://www.example.com/about?utm_source=test#team",
  canonicalDomain: "example.com",
  pageType: "about" as const,
  forceRefresh: false,
  providerBudget: {
    maxScraplingCalls: 1,
    maxExaCalls: 1,
    maxFirecrawlCalls: 1,
  },
  timeoutPolicy: {
    scraplingMs: 1_000,
    exaMs: 1_000,
    firecrawlMs: 1_000,
  },
};

function usable(provider: "scrapling" | "exa" | "firecrawl"): ContentFetchProviderResult {
  return {
    status: "SUCCESS",
    finalUrl: "https://example.com/about",
    httpStatus: 200,
    title: "About Example",
    text: "Example Industrial manufactures equipment for mining and construction applications.",
    html: "<html><body>Example Industrial manufactures equipment for mining and construction applications.</body></html>",
    publishedAt: null,
    providerMetadata: { provider },
  };
}

function failed(code: string): ContentFetchProviderResult {
  return {
    status: "FAILED",
    finalUrl: null,
    httpStatus: 503,
    title: null,
    text: "",
    html: null,
    publishedAt: null,
    failureCode: code,
    providerMetadata: {},
  };
}

function provider(
  name: "scrapling" | "exa" | "firecrawl",
  implementation: () => ContentFetchProviderResult | Promise<ContentFetchProviderResult>,
): ContentFetchProvider {
  return { name, fetch: vi.fn(implementation) };
}

function router(providers: {
  scrapling: ContentFetchProvider;
  exa: ContentFetchProvider;
  firecrawl: ContentFetchProvider;
}) {
  return createContentFetchRouter({
    providers,
    cache: createMemoryResearchPageCache(),
    contentPolicyVersion: "test-v1",
    cacheTtlMs: { static: 60_000, dynamic: 10_000 },
  });
}

describe("strict content provider cascade", () => {
  it("stops after usable Scrapling content", async () => {
    const providers = {
      scrapling: provider("scrapling", () => usable("scrapling")),
      exa: provider("exa", () => usable("exa")),
      firecrawl: provider("firecrawl", () => usable("firecrawl")),
    };

    const result = await router(providers).fetchResearchPageWithCascade(BASE_INPUT);

    expect(result.providerUsed).toBe("scrapling");
    expect(result.usable).toBe(true);
    expect(providers.scrapling.fetch).toHaveBeenCalledTimes(1);
    expect(providers.exa.fetch).not.toHaveBeenCalled();
    expect(providers.firecrawl.fetch).not.toHaveBeenCalled();
  });

  it("calls Exa exactly once only after unusable Scrapling content", async () => {
    const providers = {
      scrapling: provider("scrapling", () => failed("SCRAPLING_TIMEOUT")),
      exa: provider("exa", () => usable("exa")),
      firecrawl: provider("firecrawl", () => usable("firecrawl")),
    };

    const result = await router(providers).fetchResearchPageWithCascade(BASE_INPUT);

    expect(result.providerUsed).toBe("exa");
    expect(result.attempts.map((attempt) => attempt.provider)).toEqual(["scrapling", "exa"]);
    expect(result.attempts[1]?.priorFailureCode).toBe("SCRAPLING_TIMEOUT");
    expect(providers.exa.fetch).toHaveBeenCalledTimes(1);
    expect(providers.firecrawl.fetch).not.toHaveBeenCalled();
  });

  it("calls Firecrawl exactly once only after Scrapling and Exa failures", async () => {
    const providers = {
      scrapling: provider("scrapling", () => failed("SCRAPLING_EMPTY")),
      exa: provider("exa", () => failed("EXA_NO_CONTENT")),
      firecrawl: provider("firecrawl", () => usable("firecrawl")),
    };

    const result = await router(providers).fetchResearchPageWithCascade(BASE_INPUT);

    expect(result.providerUsed).toBe("firecrawl");
    expect(result.attempts.map((attempt) => attempt.provider)).toEqual([
      "scrapling",
      "exa",
      "firecrawl",
    ]);
    expect(result.attempts[2]?.priorFailureCode).toBe("EXA_NO_CONTENT");
    expect(result.failureReasons).toEqual(["SCRAPLING_EMPTY", "EXA_NO_CONTENT"]);
    expect(providers.firecrawl.fetch).toHaveBeenCalledTimes(1);
  });

  it("never runs paid providers in parallel", async () => {
    let active = 0;
    let maximumActive = 0;
    const sequentialFailure = (code: string) => async () => {
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      await Promise.resolve();
      active -= 1;
      return failed(code);
    };
    const providers = {
      scrapling: provider("scrapling", sequentialFailure("SCRAPLING_FAILED")),
      exa: provider("exa", sequentialFailure("EXA_FAILED")),
      firecrawl: provider("firecrawl", async () => {
        active += 1;
        maximumActive = Math.max(maximumActive, active);
        await Promise.resolve();
        active -= 1;
        return usable("firecrawl");
      }),
    };

    await router(providers).fetchResearchPageWithCascade(BASE_INPUT);

    expect(maximumActive).toBe(1);
  });

  it("deduplicates canonical URL variants and merges concurrent requests", async () => {
    let resolveFetch: ((value: ContentFetchProviderResult) => void) | undefined;
    const pending = new Promise<ContentFetchProviderResult>((resolve) => {
      resolveFetch = resolve;
    });
    const providers = {
      scrapling: provider("scrapling", () => pending),
      exa: provider("exa", () => usable("exa")),
      firecrawl: provider("firecrawl", () => usable("firecrawl")),
    };
    const service = router(providers);

    const first = service.fetchResearchPageWithCascade(BASE_INPUT);
    const second = service.fetchResearchPageWithCascade({
      ...BASE_INPUT,
      requestedUrl: "https://example.com/about/",
    });
    resolveFetch?.(usable("scrapling"));
    const [firstResult, secondResult] = await Promise.all([first, second]);

    expect(providers.scrapling.fetch).toHaveBeenCalledTimes(1);
    expect(firstResult.contentSha256).toBe(secondResult.contentSha256);
    expect(secondResult.cacheStatus).toBe("PENDING_REQUEST_REUSED");
  });

  it("uses a fresh cache entry without calling any provider", async () => {
    const providers = {
      scrapling: provider("scrapling", () => usable("scrapling")),
      exa: provider("exa", () => usable("exa")),
      firecrawl: provider("firecrawl", () => usable("firecrawl")),
    };
    const service = router(providers);
    await service.fetchResearchPageWithCascade(BASE_INPUT);
    vi.mocked(providers.scrapling.fetch).mockClear();

    const result = await service.fetchResearchPageWithCascade({
      ...BASE_INPUT,
      requestedUrl: "https://example.com/about/",
    });

    expect(result.cacheStatus).toBe("FRESH_HIT");
    expect(providers.scrapling.fetch).not.toHaveBeenCalled();
    expect(providers.exa.fetch).not.toHaveBeenCalled();
    expect(providers.firecrawl.fetch).not.toHaveBeenCalled();
  });

  it("bypasses a fresh cache entry only when forceRefresh is true", async () => {
    const providers = {
      scrapling: provider("scrapling", () => usable("scrapling")),
      exa: provider("exa", () => usable("exa")),
      firecrawl: provider("firecrawl", () => usable("firecrawl")),
    };
    const service = router(providers);
    await service.fetchResearchPageWithCascade(BASE_INPUT);

    const result = await service.fetchResearchPageWithCascade({
      ...BASE_INPUT,
      forceRefresh: true,
      providerBudget: { ...BASE_INPUT.providerBudget, maxScraplingCalls: 2 },
    });

    expect(result.cacheStatus).toBe("FORCE_REFRESH");
    expect(providers.scrapling.fetch).toHaveBeenCalledTimes(2);
  });

  it("rejects a JavaScript shell and escalates instead of treating HTTP 200 as success", async () => {
    const providers = {
      scrapling: provider("scrapling", () => ({
        ...usable("scrapling"),
        text: "You need to enable JavaScript to run this app.",
        html: "<div>You need to enable JavaScript to run this app.</div>",
      })),
      exa: provider("exa", () => usable("exa")),
      firecrawl: provider("firecrawl", () => usable("firecrawl")),
    };

    const result = await router(providers).fetchResearchPageWithCascade(BASE_INPUT);

    expect(result.providerUsed).toBe("exa");
    expect(result.attempts[0]?.failureCode).toBe("JAVASCRIPT_SHELL");
  });

  it("enforces provider budgets before an attempt", async () => {
    const providers = {
      scrapling: provider("scrapling", () => failed("SCRAPLING_FAILED")),
      exa: provider("exa", () => usable("exa")),
      firecrawl: provider("firecrawl", () => usable("firecrawl")),
    };

    const result = await router(providers).fetchResearchPageWithCascade({
      ...BASE_INPUT,
      providerBudget: { ...BASE_INPUT.providerBudget, maxExaCalls: 0 },
    });

    expect(result.status).toBe("BUDGET_EXHAUSTED");
    expect(result.failureReasons).toContain("EXA_BUDGET_EXHAUSTED");
    expect(providers.exa.fetch).not.toHaveBeenCalled();
    expect(providers.firecrawl.fetch).not.toHaveBeenCalled();
  });

  it("never permits Firecrawl without both prior failure receipts", async () => {
    const providers = {
      scrapling: provider("scrapling", () => failed("SCRAPLING_FAILED")),
      exa: provider("exa", () => failed("EXA_FAILED")),
      firecrawl: provider("firecrawl", () => usable("firecrawl")),
    };
    const service = router(providers);

    await expect(service.attemptFirecrawlForTest(BASE_INPUT, [])).rejects.toThrow(
      "FIRECRAWL_REQUIRES_SCRAPLING_AND_EXA_FAILURES",
    );
    expect(providers.firecrawl.fetch).not.toHaveBeenCalled();
  });
});
