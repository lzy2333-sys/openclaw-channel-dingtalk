import {
  fetchResearchUrlWithExa,
  fetchResearchUrlWithFirecrawl,
  researchProviderConfigurationStatus,
  scraplingFetch,
} from "../../scripts/ci-research.mjs";
import type { ContentFetchProvider, ContentFetchProviderResult } from "./content-fetch-router.js";

function failed(code: string, metadata: Record<string, unknown> = {}): ContentFetchProviderResult {
  return {
    status: "FAILED",
    finalUrl: null,
    httpStatus: null,
    title: null,
    text: "",
    html: null,
    publishedAt: null,
    failureCode: code,
    providerMetadata: metadata,
  };
}

interface OpenClawContentProviderOptions {
  networkAllowed?: boolean;
  implementations?: {
    scraplingFetch?: typeof scraplingFetch;
    fetchResearchUrlWithExa?: typeof fetchResearchUrlWithExa;
    fetchResearchUrlWithFirecrawl?: typeof fetchResearchUrlWithFirecrawl;
  };
}

export function createOpenClawContentProviders(
  options: OpenClawContentProviderOptions = {},
): Record<"scrapling" | "exa" | "firecrawl", ContentFetchProvider> {
  const networkAllowed = options.networkAllowed === true;
  const implementations = {
    scraplingFetch: options.implementations?.scraplingFetch || scraplingFetch,
    fetchResearchUrlWithExa:
      options.implementations?.fetchResearchUrlWithExa || fetchResearchUrlWithExa,
    fetchResearchUrlWithFirecrawl:
      options.implementations?.fetchResearchUrlWithFirecrawl || fetchResearchUrlWithFirecrawl,
  };
  const availability = researchProviderConfigurationStatus();
  return {
    scrapling: {
      name: "scrapling",
      async fetch(input) {
        if (!networkAllowed) {
          return failed("NETWORK_ACCESS_NOT_AUTHORIZED");
        }
        if (!availability.scrapling) {
          return failed("SCRAPLING_NOT_CONFIGURED");
        }
        try {
          const result = await implementations.scraplingFetch(
            input.requestedUrl,
            undefined,
            `${input.runId}:${input.companyId}`,
          );
          if (!result.success) {
            return failed(result.errorCode || "SCRAPLING_FAILED");
          }
          return {
            status: "SUCCESS",
            finalUrl: result.finalUrl || input.requestedUrl,
            httpStatus: result.statusCode,
            title: result.title,
            text: result.content,
            html: null,
            publishedAt: null,
            providerMetadata: { contentLength: result.contentLength },
          };
        } catch (error) {
          return failed(error instanceof Error ? error.message : "SCRAPLING_FAILED");
        }
      },
    },
    exa: {
      name: "exa",
      async fetch(input) {
        if (!networkAllowed) {
          return failed("NETWORK_ACCESS_NOT_AUTHORIZED");
        }
        if (!availability.exa) {
          return failed("EXA_NOT_CONFIGURED");
        }
        try {
          const result = await implementations.fetchResearchUrlWithExa(
            input.requestedUrl,
            input.timeoutMs,
          );
          return {
            status: "SUCCESS",
            finalUrl: result.sourceUrl || input.requestedUrl,
            httpStatus: null,
            title: result.title || null,
            text: result.contentExcerpt || "",
            html: null,
            publishedAt: result.publishedAt || null,
            providerMetadata: {
              discoveredBy: result.discoveredBy,
              extractedBy: result.extractedBy,
            },
          };
        } catch (error) {
          return failed(error instanceof Error ? error.message : "EXA_FAILED");
        }
      },
    },
    firecrawl: {
      name: "firecrawl",
      async fetch(input) {
        if (!networkAllowed) {
          return failed("NETWORK_ACCESS_NOT_AUTHORIZED");
        }
        if (!availability.firecrawl) {
          return failed("FIRECRAWL_NOT_CONFIGURED");
        }
        try {
          const result = await implementations.fetchResearchUrlWithFirecrawl(
            input.requestedUrl,
            input.timeoutMs,
          );
          return {
            status: "SUCCESS",
            finalUrl: result.sourceUrl || input.requestedUrl,
            httpStatus: null,
            title: result.title || null,
            text: result.contentExcerpt || "",
            html: null,
            publishedAt: result.publishedAt || null,
            providerMetadata: { extractedBy: result.extractedBy || "firecrawl" },
          };
        } catch (error) {
          return failed(error instanceof Error ? error.message : "FIRECRAWL_FAILED");
        }
      },
    },
  };
}
