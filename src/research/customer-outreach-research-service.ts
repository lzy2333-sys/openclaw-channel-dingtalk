import type {
  ContentFetchInput,
  ContentFetchResult,
  ResearchPageType,
} from "./content-fetch-router.js";

export type FindingClassification =
  | "VERIFIED_FACT"
  | "RECENT_OFFICIAL_SIGNAL"
  | "REASONABLE_INFERENCE"
  | "UNSUPPORTED";

export interface CustomerResearchFinding {
  statement: string;
  classification: FindingClassification;
  sourceUrl: string;
  sourceTitle: string | null;
  publishedAt: string | null;
  retrievedAt: string;
  sourceSha256: string;
  providerUsed: "scrapling" | "exa" | "firecrawl";
  confidence: "HIGH" | "MEDIUM" | "LOW";
}

export interface CustomerResearchPageCandidate {
  url: string;
  canonicalUrl: string;
  pageType: ResearchPageType;
  title: string | null;
  searchSnippet: string | null;
}

export interface CustomerOutreachResearchInput {
  runId: string;
  companyId: string;
  companyName: string;
  canonicalDomain: string;
  officialWebsite: string;
  companyIdentity: Record<string, unknown>;
  pageCandidates: CustomerResearchPageCandidate[];
  officialSocialCandidates: CustomerResearchPageCandidate[];
  sourceDiscoveryTelemetry: Record<string, unknown>;
  maxPagesPerCompany: number;
  providerBudget: ContentFetchInput["providerBudget"];
  timeoutPolicy: ContentFetchInput["timeoutPolicy"];
  fetchResearchPageWithCascade: (input: ContentFetchInput) => Promise<ContentFetchResult>;
}

const PAGE_PRIORITY: Record<ResearchPageType, number> = {
  homepage: 1,
  about: 2,
  products: 3,
  services: 4,
  industries: 5,
  projects: 6,
  news: 7,
  faq: 8,
  quality: 9,
  downloads: 10,
  contact: 11,
  social: 12,
  other: 13,
};

function extractEmails(text: string): string[] {
  return [
    ...new Set(
      [...text.matchAll(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi)].map((match) =>
        match[0].toLowerCase(),
      ),
    ),
  ];
}

function findingFromPage(page: ContentFetchResult): CustomerResearchFinding | null {
  if (!page.usable || !page.providerUsed || !page.contentSha256) {
    return null;
  }
  const statement = page.text.replace(/\s+/g, " ").trim().slice(0, 500);
  if (!statement) {
    return null;
  }
  return {
    statement,
    classification:
      page.pageType === "news" || page.pageType === "projects"
        ? "RECENT_OFFICIAL_SIGNAL"
        : "VERIFIED_FACT",
    sourceUrl: page.finalUrl || page.canonicalUrl,
    sourceTitle: page.title,
    publishedAt: page.publishedAt,
    retrievedAt: page.retrievedAt,
    sourceSha256: page.contentSha256,
    providerUsed: page.providerUsed,
    confidence: page.providerUsed === "scrapling" ? "HIGH" : "MEDIUM",
  };
}

function findingsForType(
  findings: Array<{ page: ContentFetchResult; finding: CustomerResearchFinding }>,
  types: ResearchPageType[],
): CustomerResearchFinding[] {
  return findings.filter((item) => types.includes(item.page.pageType)).map((item) => item.finding);
}

export async function buildCustomerOutreachResearchPackage(input: CustomerOutreachResearchInput) {
  const unique = new Map<string, CustomerResearchPageCandidate>();
  for (const candidate of input.pageCandidates) {
    if (candidate.pageType === "social") {
      continue;
    }
    if (!unique.has(candidate.canonicalUrl)) {
      unique.set(candidate.canonicalUrl, candidate);
    }
  }
  const candidates = [...unique.values()].toSorted(
    (left, right) => PAGE_PRIORITY[left.pageType] - PAGE_PRIORITY[right.pageType],
  );
  const selected = candidates.slice(0, Math.max(0, input.maxPagesPerCompany));
  const pages: ContentFetchResult[] = [];
  for (const candidate of selected) {
    pages.push(
      await input.fetchResearchPageWithCascade({
        runId: input.runId,
        companyId: input.companyId,
        requestedUrl: candidate.url,
        canonicalDomain: input.canonicalDomain,
        pageType: candidate.pageType,
        forceRefresh: false,
        providerBudget: input.providerBudget,
        timeoutPolicy: input.timeoutPolicy,
      }),
    );
  }

  const accepted = pages.flatMap((page) => {
    const finding = findingFromPage(page);
    return finding ? [{ page, finding }] : [];
  });
  const allText = pages
    .filter((page) => page.usable)
    .map((page) => page.text)
    .join("\n");
  const publicEmails = extractEmails(allText);
  const contactPages = pages
    .filter((page) => page.usable && page.pageType === "contact")
    .map((page) => page.finalUrl || page.canonicalUrl);
  const hasCoreBusinessEvidence = accepted.some(({ page }) =>
    ["homepage", "about", "products", "services", "industries"].includes(page.pageType),
  );
  const baseResearchStatus = hasCoreBusinessEvidence
    ? accepted.length >= 3
      ? "COMPLETE"
      : "LIMITED_BUT_USABLE"
    : "FAILED";
  const researchStatus = baseResearchStatus;
  const reasonableInferences: CustomerResearchFinding[] =
    accepted.length > 0
      ? [
          {
            statement:
              "Conveyor products may be relevant where the company's verified operations involve bulk-material movement; this remains an inference, not confirmed demand.",
            classification: "REASONABLE_INFERENCE",
            sourceUrl: accepted[0].finding.sourceUrl,
            sourceTitle: accepted[0].finding.sourceTitle,
            publishedAt: null,
            retrievedAt: accepted[0].finding.retrievedAt,
            sourceSha256: accepted[0].finding.sourceSha256,
            providerUsed: accepted[0].finding.providerUsed,
            confidence: "LOW",
          },
        ]
      : [];

  return {
    packageVersion: "CUSTOMER_OUTREACH_RESEARCH_V1",
    runId: input.runId,
    companyId: input.companyId,
    companyName: input.companyName,
    canonicalDomain: input.canonicalDomain,
    officialWebsite: input.officialWebsite,
    companyIdentity: input.companyIdentity,
    aboutUsFindings: findingsForType(accepted, ["homepage", "about"]),
    productsAndServices: findingsForType(accepted, ["products", "services"]),
    industriesAndApplications: findingsForType(accepted, ["industries"]),
    salesChannels: findingsForType(accepted, ["contact"]),
    officialSocialProfiles: input.officialSocialCandidates.map((candidate) => candidate.url),
    recentCompanyUpdates: findingsForType(accepted, ["news"]),
    recentProductUpdates: findingsForType(accepted, ["news", "products"]),
    recentProjects: findingsForType(accepted, ["projects"]),
    blogAndNewsFindings: findingsForType(accepted, ["news"]),
    faqFindings: findingsForType(accepted, ["faq"]),
    qualityAndCertificationEmphasis: findingsForType(accepted, ["quality"]),
    frequentlyEmphasizedSellingPoints: findingsForType(accepted, ["homepage", "about", "products"]),
    possibleConveyorApplications: reasonableInferences,
    possibleOperationalChallenges: [],
    publicEmails,
    contactPages,
    personalizationAnchors: accepted.slice(0, 3).map((item) => item.finding),
    sourcePages: pages.map((page) => ({
      requestedUrl: page.requestedUrl,
      finalUrl: page.finalUrl,
      pageType: page.pageType,
      sourceSha256: page.contentSha256,
      providerUsed: page.providerUsed,
      usable: page.usable,
      cacheStatus: page.cacheStatus,
    })),
    providerAttempts: pages.flatMap((page) => page.attempts),
    providerTelemetry: pages.map((page) => page.telemetry),
    cacheTelemetry: {
      freshHits: pages.filter((page) => page.cacheStatus === "FRESH_HIT").length,
      pendingRequestsReused: pages.filter((page) => page.cacheStatus === "PENDING_REQUEST_REUSED")
        .length,
      misses: pages.filter((page) => page.cacheStatus === "MISS").length,
    },
    discoveryTelemetry: input.sourceDiscoveryTelemetry,
    researchStatus,
    contactEnrichmentStatus:
      publicEmails.length > 0 ? "PUBLIC_EMAIL_FOUND" : "CONTACT_ENRICHMENT_REQUIRED",
    researchConfidence: accepted.length >= 3 ? "HIGH" : accepted.length > 0 ? "MEDIUM" : "LOW",
    researchCompletedAt: new Date().toISOString(),
    safety: {
      searchSnippetsPromotedToVerifiedFact: false,
      databaseMutations: 0,
      crmWrites: 0,
      snovioWrites: 0,
      emailsSent: 0,
    },
  };
}
