import { normalizeResearchUrl, type ResearchPageType } from "./content-fetch-router.js";

export interface GooglePlacesDiscoveryEvidence {
  placeId: string;
  companyName: string;
  website: string | null;
  address: string | null;
  phone: string | null;
  category: string | null;
  source: "google_places_api";
}

export interface GoogleKeywordSearchHit {
  title: string;
  url: string;
  snippet: string;
  query: string;
}

export interface GooglePlacesDiscoveryProvider {
  search(input: {
    market: string;
    country: string;
    industryKeywords: string[];
    companyName: string | null;
    maxCalls: number;
  }): Promise<GooglePlacesDiscoveryEvidence[]>;
}

export interface GoogleKeywordDiscoveryProvider {
  status(): {
    configured: boolean;
    missingConfiguration: string[];
    statusCode?: "READY" | "BLOCKED_MISSING_CONFIGURATION" | "BLOCKED_NETWORK_NOT_AUTHORIZED";
  };
  search(query: string, limit: number): Promise<GoogleKeywordSearchHit[]>;
}

export interface CustomerUrlDiscoveryInput {
  runId: string;
  market: string;
  country: string;
  industryKeywords: string[];
  companyName: string | null;
  knownDomain: string | null;
  knownWebsite: string | null;
  searchBudget: {
    maxGooglePlacesCalls: number;
    maxGoogleKeywordCalls: number;
  };
  googlePlacesProvider: GooglePlacesDiscoveryProvider;
  googleKeywordProvider: GoogleKeywordDiscoveryProvider;
}

export interface DiscoveredPageCandidate {
  url: string;
  canonicalUrl: string;
  pageType: ResearchPageType;
  discoveredBy: "known_input" | "google_places_api" | "google_keyword_api";
  sourceQuery: string | null;
  title: string | null;
  searchSnippet: string | null;
}

const KEYWORD_SUFFIXES: Array<{ suffix: string; pageType: ResearchPageType }> = [
  { suffix: "official website", pageType: "homepage" },
  { suffix: "about", pageType: "about" },
  { suffix: "products", pageType: "products" },
  { suffix: "services", pageType: "services" },
  { suffix: "solutions", pageType: "services" },
  { suffix: "industries", pageType: "industries" },
  { suffix: "projects", pageType: "projects" },
  { suffix: "case studies", pageType: "projects" },
  { suffix: "blog", pageType: "news" },
  { suffix: "news", pageType: "news" },
  { suffix: "faq", pageType: "faq" },
  { suffix: "certifications", pageType: "quality" },
  { suffix: "contact", pageType: "contact" },
  { suffix: "LinkedIn", pageType: "social" },
  { suffix: "Facebook", pageType: "social" },
  { suffix: "YouTube", pageType: "social" },
];

function inferPageType(urlValue: string, fallback: ResearchPageType): ResearchPageType {
  const value = urlValue.toLowerCase();
  if (/linkedin|facebook|youtube/.test(value)) {
    return "social";
  }
  if (/contact/.test(value)) {
    return "contact";
  }
  if (/certif|quality/.test(value)) {
    return "quality";
  }
  if (/faq/.test(value)) {
    return "faq";
  }
  if (/blog|news/.test(value)) {
    return "news";
  }
  if (/project|case.?stud/.test(value)) {
    return "projects";
  }
  if (/industr|application/.test(value)) {
    return "industries";
  }
  if (/service|solution/.test(value)) {
    return "services";
  }
  if (/product/.test(value)) {
    return "products";
  }
  if (/about|company/.test(value)) {
    return "about";
  }
  return fallback;
}

function safeCandidate(
  value: string,
  pageType: ResearchPageType,
  discoveredBy: DiscoveredPageCandidate["discoveredBy"],
  sourceQuery: string | null,
  title: string | null,
  searchSnippet: string | null,
): DiscoveredPageCandidate | null {
  try {
    if (!/^https?:\/\//i.test(value)) {
      return null;
    }
    const canonicalUrl = normalizeResearchUrl(value);
    return {
      url: value,
      canonicalUrl,
      pageType: inferPageType(canonicalUrl, pageType),
      discoveredBy,
      sourceQuery,
      title,
      searchSnippet,
    };
  } catch {
    return null;
  }
}

export async function discoverCustomerUrls(input: CustomerUrlDiscoveryInput) {
  const telemetry = {
    order: [] as string[],
    googlePlacesCalls: 0,
    googleKeywordCalls: 0,
    duplicateUrlsAvoided: 0,
    budgetExhausted: [] as string[],
  };
  const candidates = new Map<string, DiscoveredPageCandidate>();
  const add = (candidate: DiscoveredPageCandidate | null) => {
    if (!candidate) {
      return;
    }
    if (candidates.has(candidate.canonicalUrl)) {
      telemetry.duplicateUrlsAvoided += 1;
      return;
    }
    candidates.set(candidate.canonicalUrl, candidate);
  };

  if (input.knownWebsite) {
    add(
      safeCandidate(input.knownWebsite, "homepage", "known_input", null, input.companyName, null),
    );
  }

  telemetry.order.push("GOOGLE_PLACES_DISCOVERY");
  let places: GooglePlacesDiscoveryEvidence[] = [];
  if (input.searchBudget.maxGooglePlacesCalls > 0) {
    telemetry.googlePlacesCalls += 1;
    places = await input.googlePlacesProvider.search({
      market: input.market,
      country: input.country,
      industryKeywords: input.industryKeywords,
      companyName: input.companyName,
      maxCalls: input.searchBudget.maxGooglePlacesCalls,
    });
    for (const place of places) {
      if (place.website) {
        add(
          safeCandidate(
            place.website,
            "homepage",
            "google_places_api",
            null,
            place.companyName,
            null,
          ),
        );
      }
    }
  } else {
    telemetry.budgetExhausted.push("GOOGLE_PLACES_BUDGET_EXHAUSTED");
  }

  const names = [input.companyName, ...places.map((place) => place.companyName)].filter(
    (value): value is string => Boolean(value?.trim()),
  );
  const uniqueNames = [...new Set(names)];
  const keywordStatus = input.googleKeywordProvider.status();
  const keywordEvidence: GoogleKeywordSearchHit[] = [];
  telemetry.order.push("GOOGLE_KEYWORD_DISCOVERY");
  if (keywordStatus.configured) {
    outer: for (const companyName of uniqueNames) {
      for (const definition of KEYWORD_SUFFIXES) {
        if (telemetry.googleKeywordCalls >= input.searchBudget.maxGoogleKeywordCalls) {
          telemetry.budgetExhausted.push("GOOGLE_KEYWORD_BUDGET_EXHAUSTED");
          break outer;
        }
        const query = `${companyName} ${definition.suffix}`;
        telemetry.googleKeywordCalls += 1;
        const hits = await input.googleKeywordProvider.search(query, 5);
        keywordEvidence.push(...hits);
        for (const hit of hits) {
          add(
            safeCandidate(
              hit.url,
              definition.pageType,
              "google_keyword_api",
              query,
              hit.title,
              hit.snippet,
            ),
          );
        }
      }
    }
  }

  const pageCandidates = [...candidates.values()];
  const officialSocialCandidates = pageCandidates.filter(
    (candidate) => candidate.pageType === "social",
  );
  const officialWebsiteCandidates = pageCandidates.filter(
    (candidate) => candidate.pageType !== "social",
  );
  return {
    runId: input.runId,
    companyCandidates: places,
    officialWebsiteCandidates,
    pageCandidates,
    officialSocialCandidates,
    googlePlacesEvidence: places,
    googleKeywordEvidence: keywordEvidence,
    googleKeywordSearchStatus:
      keywordStatus.statusCode ||
      (keywordStatus.configured ? "READY" : "BLOCKED_MISSING_CONFIGURATION"),
    googleKeywordMissingConfiguration: keywordStatus.missingConfiguration,
    discoveryTelemetry: telemetry,
  };
}

export function createGoogleCustomSearchProvider(options: {
  apiKey?: string;
  searchEngineId?: string;
  networkAllowed: boolean;
  fetchImpl?: typeof fetch;
}): GoogleKeywordDiscoveryProvider {
  const apiKey =
    options.apiKey || process.env.GOOGLE_SEARCH_API_KEY || process.env.GOOGLE_CSE_API_KEY || "";
  const searchEngineId =
    options.searchEngineId ||
    process.env.GOOGLE_SEARCH_ENGINE_ID ||
    process.env.GOOGLE_CSE_CX ||
    "";
  return {
    status() {
      const missingConfiguration = [
        ...(!apiKey ? ["GOOGLE_SEARCH_API_KEY_MISSING"] : []),
        ...(!searchEngineId ? ["GOOGLE_SEARCH_ENGINE_ID_MISSING"] : []),
      ];
      return {
        configured: Boolean(apiKey && searchEngineId && options.networkAllowed),
        missingConfiguration,
        statusCode:
          missingConfiguration.length > 0
            ? "BLOCKED_MISSING_CONFIGURATION"
            : options.networkAllowed
              ? "READY"
              : "BLOCKED_NETWORK_NOT_AUTHORIZED",
      };
    },
    async search(query, limit) {
      if (!apiKey || !searchEngineId) {
        throw new Error("GOOGLE_KEYWORD_SEARCH_CONFIGURATION_MISSING");
      }
      if (!options.networkAllowed) {
        throw new Error("GOOGLE_KEYWORD_SEARCH_NETWORK_DISABLED");
      }
      const endpoint = new URL("https://customsearch.googleapis.com/customsearch/v1");
      endpoint.searchParams.set("key", apiKey);
      endpoint.searchParams.set("cx", searchEngineId);
      endpoint.searchParams.set("q", query);
      endpoint.searchParams.set("num", String(Math.min(10, Math.max(1, limit))));
      const response = await (options.fetchImpl || fetch)(endpoint, {
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) {
        throw new Error(`GOOGLE_KEYWORD_SEARCH_HTTP_${response.status}`);
      }
      const body = (await response.json()) as {
        items?: Array<{ title?: string; link?: string; snippet?: string }>;
      };
      return (body.items || []).flatMap((item) =>
        item.link
          ? [
              {
                title: item.title || "",
                url: item.link,
                snippet: item.snippet || "",
                query,
              },
            ]
          : [],
      );
    },
  };
}
