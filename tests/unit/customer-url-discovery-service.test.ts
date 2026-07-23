import { describe, expect, it, vi } from "vitest";
import {
  createGoogleCustomSearchProvider,
  discoverCustomerUrls,
  type GoogleKeywordDiscoveryProvider,
  type GooglePlacesDiscoveryProvider,
} from "../../src/research/customer-url-discovery-service.js";

describe("customer URL discovery", () => {
  it("runs Google Places before Google keyword URL discovery", async () => {
    const order: string[] = [];
    const places: GooglePlacesDiscoveryProvider = {
      search: vi.fn(async () => {
        order.push("places");
        return [
          {
            placeId: "place-1",
            companyName: "Example Industrial",
            website: "https://example.com/",
            address: "1 Industrial Road",
            phone: null,
            category: "manufacturer",
            source: "google_places_api" as const,
          },
        ];
      }),
    };
    const keyword: GoogleKeywordDiscoveryProvider = {
      status: () => ({ configured: true, missingConfiguration: [] }),
      search: vi.fn(async (query) => {
        order.push("keyword");
        return [
          {
            title: "About Example",
            url: "https://www.example.com/about?utm_source=google",
            snippet: "Search summary only",
            query,
          },
        ];
      }),
    };

    const result = await discoverCustomerUrls({
      runId: "run-1",
      market: "Test",
      country: "Test",
      industryKeywords: ["mining"],
      companyName: "Example Industrial",
      knownDomain: "example.com",
      knownWebsite: null,
      searchBudget: { maxGooglePlacesCalls: 1, maxGoogleKeywordCalls: 2 },
      googlePlacesProvider: places,
      googleKeywordProvider: keyword,
    });

    expect(order[0]).toBe("places");
    expect(result.discoveryTelemetry.googlePlacesCalls).toBe(1);
    expect(result.discoveryTelemetry.googleKeywordCalls).toBe(2);
    expect(
      result.pageCandidates.some(
        (candidate) => candidate.canonicalUrl === "https://example.com/about",
      ),
    ).toBe(true);
    expect(result.googleKeywordEvidence[0]?.snippet).toBe("Search summary only");
  });

  it("reports exact missing Google keyword configuration without calling search", async () => {
    const keyword = createGoogleCustomSearchProvider({
      apiKey: "",
      searchEngineId: "",
      networkAllowed: false,
    });
    const search = vi.spyOn(keyword, "search");

    const result = await discoverCustomerUrls({
      runId: "run-1",
      market: "Test",
      country: "Test",
      industryKeywords: ["mining"],
      companyName: "Example Industrial",
      knownDomain: "example.com",
      knownWebsite: "https://example.com/",
      searchBudget: { maxGooglePlacesCalls: 1, maxGoogleKeywordCalls: 16 },
      googlePlacesProvider: { search: async () => [] },
      googleKeywordProvider: keyword,
    });

    expect(result.googleKeywordSearchStatus).toBe("BLOCKED_MISSING_CONFIGURATION");
    expect(result.googleKeywordMissingConfiguration).toEqual([
      "GOOGLE_SEARCH_API_KEY_MISSING",
      "GOOGLE_SEARCH_ENGINE_ID_MISSING",
    ]);
    expect(search).not.toHaveBeenCalled();
  });

  it("does not call Google keyword search when network access is not authorized", async () => {
    const fetchImpl = vi.fn();
    const keyword = createGoogleCustomSearchProvider({
      apiKey: "configured-key",
      searchEngineId: "configured-engine",
      networkAllowed: false,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    const result = await discoverCustomerUrls({
      runId: "run-1",
      market: "Test",
      country: "Test",
      industryKeywords: ["mining"],
      companyName: "Example Industrial",
      knownDomain: "example.com",
      knownWebsite: "https://example.com/",
      searchBudget: { maxGooglePlacesCalls: 1, maxGoogleKeywordCalls: 16 },
      googlePlacesProvider: { search: async () => [] },
      googleKeywordProvider: keyword,
    });

    expect(result.googleKeywordSearchStatus).toBe("BLOCKED_NETWORK_NOT_AUTHORIZED");
    expect(result.discoveryTelemetry.googleKeywordCalls).toBe(0);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("uses keyword search only for URL discovery and keeps snippets out of verified findings", async () => {
    const result = await discoverCustomerUrls({
      runId: "run-1",
      market: "Test",
      country: "Test",
      industryKeywords: [],
      companyName: "Example Industrial",
      knownDomain: "example.com",
      knownWebsite: null,
      searchBudget: { maxGooglePlacesCalls: 1, maxGoogleKeywordCalls: 1 },
      googlePlacesProvider: { search: async () => [] },
      googleKeywordProvider: {
        status: () => ({ configured: true, missingConfiguration: [] }),
        search: async (query) => [
          {
            title: "Example",
            url: "https://example.com/",
            snippet: "Example is definitely buying conveyor belts",
            query,
          },
        ],
      },
    });

    expect(result.googleKeywordEvidence[0]?.snippet).toContain("definitely buying");
    expect(result.pageCandidates[0]).not.toHaveProperty("classification");
  });
});
