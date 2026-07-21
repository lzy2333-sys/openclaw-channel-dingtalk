export const REQUIRED_DISCOVERY_PROVIDERS = Object.freeze([
  "exa",
  "tavily",
  "firecrawl_search",
  "firecrawl_extract",
  "scrapling",
]);

export function createMandatoryProviderTelemetry() {
  return {
    exa: { calls: 0, successes: 0, failures: 0, candidatesContributed: 0 },
    tavily: { calls: 0, successes: 0, failures: 0, candidatesContributed: 0 },
    firecrawlSearch: { calls: 0, successes: 0, failures: 0, candidatesContributed: 0 },
    firecrawlExtract: { calls: 0, successes: 0, failures: 0, pagesExtracted: 0 },
    scrapling: { calls: 0, successes: 0, failures: 0, pagesFetched: 0 },
    nodeFetch: { calls: 0, successes: 0, failures: 0 },
    receipts: [],
  };
}

export function recordProviderAttempt(telemetry, provider, operation, detail = {}) {
  const startedAt = Date.now();
  return {
    finish(status, result = {}) {
      const latencyMs = Date.now() - startedAt;
      const receipt = {
        provider,
        operation,
        timestamp: new Date().toISOString(),
        status,
        latencyMs,
        resultCount: Number.isFinite(result.resultCount) ? result.resultCount : undefined,
        contentLength: Number.isFinite(result.contentLength) ? result.contentLength : undefined,
        errorCode: result.errorCode || null,
        requestCorrelationId: result.requestCorrelationId || detail.requestCorrelationId || null,
      };
      telemetry.receipts.push(receipt);
      updateCounters(telemetry, provider, operation, status, receipt);
      return receipt;
    },
  };
}

function updateCounters(telemetry, provider, operation, status, receipt) {
  const success = status === "success";
  if (provider === "exa") {
    telemetry.exa.calls++;
    success ? telemetry.exa.successes++ : telemetry.exa.failures++;
    telemetry.exa.candidatesContributed += receipt.resultCount || 0;
  } else if (provider === "tavily") {
    telemetry.tavily.calls++;
    success ? telemetry.tavily.successes++ : telemetry.tavily.failures++;
    telemetry.tavily.candidatesContributed += receipt.resultCount || 0;
  } else if (provider === "firecrawl" && operation === "search") {
    telemetry.firecrawlSearch.calls++;
    success ? telemetry.firecrawlSearch.successes++ : telemetry.firecrawlSearch.failures++;
    telemetry.firecrawlSearch.candidatesContributed += receipt.resultCount || 0;
  } else if (provider === "firecrawl" && (operation === "scrape" || operation === "extract")) {
    telemetry.firecrawlExtract.calls++;
    success ? telemetry.firecrawlExtract.successes++ : telemetry.firecrawlExtract.failures++;
    if (success) telemetry.firecrawlExtract.pagesExtracted++;
  } else if (provider === "scrapling") {
    telemetry.scrapling.calls++;
    success ? telemetry.scrapling.successes++ : telemetry.scrapling.failures++;
    if (success) telemetry.scrapling.pagesFetched++;
  } else if (provider === "node_fetch") {
    telemetry.nodeFetch.calls++;
    success ? telemetry.nodeFetch.successes++ : telemetry.nodeFetch.failures++;
  }
}

export function requiredProviderCounts(telemetry) {
  return {
    EXA_CALLS: telemetry.exa.calls,
    TAVILY_CALLS: telemetry.tavily.calls,
    FIRECRAWL_SEARCH_CALLS: telemetry.firecrawlSearch.calls,
    FIRECRAWL_EXTRACT_CALLS: telemetry.firecrawlExtract.calls,
    SCRAPLING_CALLS: telemetry.scrapling.calls,
    NODE_FETCH_CALLS: telemetry.nodeFetch.calls,
  };
}

export function classifyTavilyStatus(errors = []) {
  const text = errors.join("\n").toLowerCase();
  if (!text) return "AVAILABLE";
  if (/(quota|usage limit|rate limit|too many requests|exceeds your plan|http 432|http 429)/i.test(text)) {
    return "QUOTA_DEGRADED";
  }
  if (/(unauthorized|invalid api key|http 401|http 403)/i.test(text)) {
    return "AUTH_FAILURE";
  }
  if (/(not_configured|no_api_key)/i.test(text)) {
    return "NOT_CONFIGURED";
  }
  return "RUNTIME_FAILURE";
}

export function evaluateRequiredProviderGate(telemetry, options = {}) {
  const tavilyErrors = telemetry.receipts
    .filter((receipt) => receipt.provider === "tavily" && receipt.status !== "success")
    .map((receipt) => receipt.errorCode || "");
  const tavilyStatus = telemetry.tavily.successes > 0 ? "AVAILABLE" : classifyTavilyStatus(tavilyErrors);
  const tavilyRequiredForGate = tavilyStatus !== "QUOTA_DEGRADED";
  const nonTavilyRequired = [
    ["exa", telemetry.exa],
    ["firecrawl_search", telemetry.firecrawlSearch],
    ["firecrawl_extract", telemetry.firecrawlExtract],
    ["scrapling", telemetry.scrapling],
  ];
  const required = tavilyRequiredForGate
    ? [["exa", telemetry.exa], ["tavily", telemetry.tavily], ["firecrawl_search", telemetry.firecrawlSearch], ["firecrawl_extract", telemetry.firecrawlExtract], ["scrapling", telemetry.scrapling]]
    : nonTavilyRequired;
  const missing = required.filter(([, entry]) => entry.calls === 0).map(([name]) => name);
  if (missing.length > 0) {
    return {
      requiredProviderGate: "FAIL",
      runAcceptance: "FAIL_PROVIDER_REQUIREMENT",
      terminalStatus: "PROVIDER_REQUIREMENT_INCOMPLETE",
      missingProviders: missing,
      complete: false,
      tavilyStatus,
      tavilyRequiredForGate,
    };
  }

  const allUnavailable = required.every(([, entry]) => entry.calls > 0 && entry.successes === 0);
  if (allUnavailable) {
    return {
      requiredProviderGate: "FAIL",
      runAcceptance: "ALL_PROVIDERS_UNAVAILABLE",
      terminalStatus: "ALL_PROVIDERS_UNAVAILABLE",
      missingProviders: [],
      complete: false,
      tavilyStatus,
      tavilyRequiredForGate,
    };
  }

  const failedProviders = required.filter(([, entry]) => entry.successes === 0 || entry.failures > 0).map(([name]) => name);
  if (failedProviders.length > 0) {
    return {
      requiredProviderGate: "FAIL",
      runAcceptance: "DEGRADED_PROVIDER_FAILURE",
      terminalStatus: "PARTIAL_PROVIDER_DEGRADED",
      missingProviders: [],
      failedProviders,
      complete: false,
      tavilyStatus,
      tavilyRequiredForGate,
    };
  }

  if (tavilyStatus === "QUOTA_DEGRADED") {
    return {
      requiredProviderGate: "PASS_WITH_TAVILY_QUOTA_DEGRADED",
      runAcceptance: "PASS_WITH_TAVILY_QUOTA_DEGRADED",
      terminalStatus: "DISCOVERY_PROVIDER_GATE_PASSED",
      missingProviders: [],
      failedProviders: ["tavily"],
      complete: true,
      tavilyStatus,
      tavilyRequiredForGate,
    };
  }

  if (options.qualifiedCustomers === 0 && options.queryPlanExecuted && options.candidatesExhausted) {
    return {
      requiredProviderGate: "PASS",
      runAcceptance: "NO_QUALIFIED_CUSTOMER_FOUND",
      terminalStatus: "NO_QUALIFIED_CUSTOMER_FOUND",
      missingProviders: [],
      complete: true,
      tavilyStatus,
      tavilyRequiredForGate,
    };
  }

  return {
    requiredProviderGate: "PASS",
    runAcceptance: "PASS",
    terminalStatus: "DISCOVERY_PROVIDER_GATE_PASSED",
    missingProviders: [],
    complete: true,
    tavilyStatus,
    tavilyRequiredForGate,
  };
}

export function normalizeProviderCandidate(hit) {
  let sourceDomain = "";
  try {
    sourceDomain = new URL(hit.sourceUrl || hit.url || "").hostname.replace(/^www\./, "");
  } catch {}
  return {
    title: hit.title || "",
    sourceUrl: hit.sourceUrl || hit.url || "",
    sourceDomain,
    contentExcerpt: (hit.contentExcerpt || hit.text || hit.content || "").slice(0, 1200),
    providers: [hit.discoveredBy || hit.provider].filter(Boolean),
    providerTrace: [hit.providerTrace || hit.discoveredBy || hit.provider].filter(Boolean).flat(),
  };
}

export function mergeAndDedupeProviderCandidates(candidateGroups) {
  const byKey = new Map();
  for (const group of candidateGroups) {
    for (const raw of group || []) {
      const item = normalizeProviderCandidate(raw);
      if (!item.sourceUrl && !item.title) continue;
      const key = item.sourceDomain || item.sourceUrl || item.title.toLowerCase();
      const existing = byKey.get(key);
      if (existing) {
        existing.providers = [...new Set([...existing.providers, ...item.providers])];
        existing.providerTrace = [...new Set([...existing.providerTrace, ...item.providerTrace])];
        if (!existing.contentExcerpt && item.contentExcerpt) existing.contentExcerpt = item.contentExcerpt;
      } else {
        byKey.set(key, item);
      }
    }
  }
  return [...byKey.values()];
}
