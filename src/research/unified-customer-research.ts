import { homedir } from "node:os";
import { join } from "node:path";
import { createContentFetchRouter, createFileResearchPageCache } from "./content-fetch-router.js";
import { buildCustomerOutreachResearchPackage } from "./customer-outreach-research-service.js";
import {
  createGoogleCustomSearchProvider,
  discoverCustomerUrls,
  type GooglePlacesDiscoveryEvidence,
} from "./customer-url-discovery-service.js";
import { createOpenClawContentProviders } from "./openclaw-content-provider-adapters.js";

export interface UnifiedCustomerResearchRequest {
  runId: string;
  companyId: string;
  market: string;
  country: string;
  industryKeywords: string[];
  companyName: string;
  knownDomain: string;
  knownWebsite: string;
  companyIdentity: Record<string, unknown>;
  googlePlacesEvidence: GooglePlacesDiscoveryEvidence[];
  budgets: {
    maxGooglePlacesCalls: number;
    maxGoogleKeywordCalls: number;
    maxScraplingCalls: number;
    maxExaCalls: number;
    maxFirecrawlCalls: number;
    maxPagesPerCompany: number;
  };
  timeoutPolicy: {
    scraplingMs: number;
    exaMs: number;
    firecrawlMs: number;
  };
  forceRefresh?: boolean;
  networkAllowed: boolean;
  cacheDir?: string;
}

export async function runUnifiedCustomerResearch(
  request: UnifiedCustomerResearchRequest,
  dependencies: {
    contentProviders?: ReturnType<typeof createOpenClawContentProviders>;
    googleKeywordProvider?: ReturnType<typeof createGoogleCustomSearchProvider>;
  } = {},
) {
  const googleKeywordProvider =
    dependencies.googleKeywordProvider ||
    createGoogleCustomSearchProvider({
      networkAllowed: request.networkAllowed,
    });
  let placesRead = false;
  const discovery = await discoverCustomerUrls({
    runId: request.runId,
    market: request.market,
    country: request.country,
    industryKeywords: request.industryKeywords,
    companyName: request.companyName,
    knownDomain: request.knownDomain,
    knownWebsite: request.knownWebsite,
    searchBudget: {
      maxGooglePlacesCalls: request.budgets.maxGooglePlacesCalls,
      maxGoogleKeywordCalls: request.budgets.maxGoogleKeywordCalls,
    },
    googlePlacesProvider: {
      async search() {
        if (placesRead) {
          return [];
        }
        placesRead = true;
        return request.googlePlacesEvidence;
      },
    },
    googleKeywordProvider,
  });

  const officialWebsite =
    request.knownWebsite || discovery.officialWebsiteCandidates[0]?.canonicalUrl || "";
  let canonicalDomain = request.knownDomain;
  if (!canonicalDomain && officialWebsite) {
    try {
      canonicalDomain = new URL(officialWebsite).hostname.replace(/^www\./, "");
    } catch {
      canonicalDomain = "";
    }
  }
  const cacheDir =
    request.cacheDir ||
    process.env.OPENCLAW_RESEARCH_PAGE_CACHE_DIR ||
    join(homedir(), ".openclaw", "cache", "customer-research-pages");
  const staticTtlMs = Number(
    process.env.OPENCLAW_RESEARCH_STATIC_TTL_MS || 7 * 24 * 60 * 60 * 1000,
  );
  const dynamicTtlMs = Number(process.env.OPENCLAW_RESEARCH_DYNAMIC_TTL_MS || 24 * 60 * 60 * 1000);
  const router = createContentFetchRouter({
    providers:
      dependencies.contentProviders ||
      createOpenClawContentProviders({
        networkAllowed: request.networkAllowed,
      }),
    cache: createFileResearchPageCache(cacheDir),
    contentPolicyVersion: "RESEARCH_PAGE_USABILITY_V1",
    cacheTtlMs: { static: staticTtlMs, dynamic: dynamicTtlMs },
  });

  const research =
    officialWebsite && canonicalDomain
      ? await buildCustomerOutreachResearchPackage({
          runId: request.runId,
          companyId: request.companyId,
          companyName: request.companyName,
          canonicalDomain,
          officialWebsite,
          companyIdentity: request.companyIdentity,
          pageCandidates: discovery.pageCandidates,
          officialSocialCandidates: discovery.officialSocialCandidates,
          sourceDiscoveryTelemetry: discovery.discoveryTelemetry,
          maxPagesPerCompany: request.budgets.maxPagesPerCompany,
          providerBudget: {
            maxScraplingCalls: request.budgets.maxScraplingCalls,
            maxExaCalls: request.budgets.maxExaCalls,
            maxFirecrawlCalls: request.budgets.maxFirecrawlCalls,
          },
          timeoutPolicy: request.timeoutPolicy,
          fetchResearchPageWithCascade: (input) =>
            router.fetchResearchPageWithCascade({
              ...input,
              forceRefresh: request.forceRefresh === true,
            }),
        })
      : {
          packageVersion: "CUSTOMER_OUTREACH_RESEARCH_V1",
          runId: request.runId,
          companyId: request.companyId,
          companyName: request.companyName,
          canonicalDomain,
          officialWebsite,
          companyIdentity: request.companyIdentity,
          sourcePages: [],
          providerAttempts: [],
          providerTelemetry: [],
          cacheTelemetry: { freshHits: 0, pendingRequestsReused: 0, misses: 0 },
          researchStatus: "FAILED",
          contactEnrichmentStatus: "CONTACT_ENRICHMENT_REQUIRED",
          researchConfidence: "LOW",
          safety: {
            searchSnippetsPromotedToVerifiedFact: false,
            databaseMutations: 0,
            crmWrites: 0,
            snovioWrites: 0,
            emailsSent: 0,
          },
        };

  return {
    schemaVersion: "OPENCLAW_UNIFIED_CUSTOMER_RESEARCH_V1",
    discovery,
    research,
    providerCascade: {
      order: ["scrapling", "exa", "firecrawl"],
      successShortCircuit: true,
      parallelProviderCalls: false,
      firecrawlRequiresPriorFailures: true,
    },
    configuration: {
      googleKeywordSearchStatus: discovery.googleKeywordSearchStatus,
      googleKeywordMissingConfiguration: discovery.googleKeywordMissingConfiguration,
      staticCacheTtlMs: staticTtlMs,
      dynamicCacheTtlMs: dynamicTtlMs,
    },
    safety: {
      liveProviderCallsAllowed: request.networkAllowed,
      databaseMutations: 0,
      crmWrites: 0,
      snovioWrites: 0,
      emailsSent: 0,
    },
  };
}
