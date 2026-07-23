export interface OpenClawResearchHit {
  title: string;
  sourceUrl: string;
  sourceDomain: string;
  publishedAt: string | null;
  retrievedAt: string;
  contentExcerpt: string;
  discoveredBy: string;
  extractedBy: string;
}

export interface ScraplingFetchResult {
  success: boolean;
  statusCode: number | null;
  finalUrl: string | null;
  content: string;
  contentLength: number;
  title: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  fetchedAt?: string;
}

export function researchProviderConfigurationStatus(): {
  scrapling: boolean;
  exa: boolean;
  firecrawl: boolean;
};
export function scraplingFetch(url: string, config?: unknown, requestId?: string | null): Promise<ScraplingFetchResult>;
export function fetchResearchUrlWithExa(url: string, timeoutMs?: number): Promise<OpenClawResearchHit>;
export function fetchResearchUrlWithFirecrawl(url: string, timeoutMs?: number): Promise<OpenClawResearchHit>;
