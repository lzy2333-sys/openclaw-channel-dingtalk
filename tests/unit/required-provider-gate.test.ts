import { describe, expect, it } from "vitest";

import {
  createMandatoryProviderTelemetry,
  evaluateRequiredProviderGate,
  mergeAndDedupeProviderCandidates,
  recordProviderAttempt,
} from "../../scripts/required-provider-gate.mjs";

function passAllProviders() {
  const telemetry = createMandatoryProviderTelemetry();
  recordProviderAttempt(telemetry, "exa", "search").finish("success", { resultCount: 1 });
  recordProviderAttempt(telemetry, "tavily", "search").finish("success", { resultCount: 1 });
  recordProviderAttempt(telemetry, "firecrawl", "search").finish("success", { resultCount: 1 });
  recordProviderAttempt(telemetry, "firecrawl", "scrape").finish("success", { contentLength: 100 });
  recordProviderAttempt(telemetry, "scrapling", "fetch").finish("success", { contentLength: 100 });
  return telemetry;
}

describe("required provider gate", () => {
  it.each([
    ["exa"],
    ["tavily"],
    ["firecrawl_search"],
    ["firecrawl_extract"],
    ["scrapling"],
  ])("fails when %s has zero calls", (missing) => {
    const telemetry = createMandatoryProviderTelemetry();
    if (missing !== "exa") recordProviderAttempt(telemetry, "exa", "search").finish("success", { resultCount: 1 });
    if (missing !== "tavily") recordProviderAttempt(telemetry, "tavily", "search").finish("success", { resultCount: 1 });
    if (missing !== "firecrawl_search") recordProviderAttempt(telemetry, "firecrawl", "search").finish("success", { resultCount: 1 });
    if (missing !== "firecrawl_extract") recordProviderAttempt(telemetry, "firecrawl", "scrape").finish("success", { contentLength: 100 });
    if (missing !== "scrapling") recordProviderAttempt(telemetry, "scrapling", "fetch").finish("success", { contentLength: 100 });

    const gate = evaluateRequiredProviderGate(telemetry);
    expect(gate.requiredProviderGate).toBe("FAIL");
    expect(gate.runAcceptance).toBe("FAIL_PROVIDER_REQUIREMENT");
    expect(gate.missingProviders).toContain(missing);
  });

  it("does not allow node fetch success to bypass mandatory providers", () => {
    const telemetry = createMandatoryProviderTelemetry();
    recordProviderAttempt(telemetry, "node_fetch", "fetch").finish("success", { contentLength: 1000 });

    const gate = evaluateRequiredProviderGate(telemetry);
    expect(gate.requiredProviderGate).toBe("FAIL");
    expect(gate.runAcceptance).toBe("FAIL_PROVIDER_REQUIREMENT");
    expect(gate.missingProviders).toEqual(["exa", "tavily", "firecrawl_search", "firecrawl_extract", "scrapling"]);
  });

  it("reports degraded provider failure instead of complete success", () => {
    const telemetry = passAllProviders();
    recordProviderAttempt(telemetry, "firecrawl", "scrape").finish("failure", { errorCode: "timeout" });

    const gate = evaluateRequiredProviderGate(telemetry);
    expect(gate.requiredProviderGate).toBe("FAIL");
    expect(gate.runAcceptance).toBe("DEGRADED_PROVIDER_FAILURE");
  });

  it("allows Tavily quota exhaustion without weakening Scrapling gate", () => {
    const telemetry = passAllProviders();
    telemetry.tavily = { calls: 1, successes: 0, failures: 1, candidatesContributed: 0 };
    telemetry.receipts.push({
      provider: "tavily",
      operation: "search",
      status: "failure",
      errorCode: "Tavily HTTP 432: usage limit",
    });

    const gate = evaluateRequiredProviderGate(telemetry);
    expect(gate.requiredProviderGate).toBe("PASS_WITH_TAVILY_QUOTA_DEGRADED");
    expect(gate.runAcceptance).toBe("PASS_WITH_TAVILY_QUOTA_DEGRADED");
    expect(gate.tavilyRequiredForGate).toBe(false);
  });

  it("does not treat Tavily auth failure as quota degradation", () => {
    const telemetry = passAllProviders();
    telemetry.tavily = { calls: 1, successes: 0, failures: 1, candidatesContributed: 0 };
    telemetry.receipts.push({
      provider: "tavily",
      operation: "search",
      status: "failure",
      errorCode: "Tavily HTTP 401 unauthorized",
    });

    const gate = evaluateRequiredProviderGate(telemetry);
    expect(gate.requiredProviderGate).toBe("FAIL");
    expect(gate.runAcceptance).toBe("DEGRADED_PROVIDER_FAILURE");
  });

  it("reports all providers unavailable separately from no customers", () => {
    const telemetry = createMandatoryProviderTelemetry();
    recordProviderAttempt(telemetry, "exa", "search").finish("failure", { errorCode: "network" });
    recordProviderAttempt(telemetry, "tavily", "search").finish("failure", { errorCode: "network" });
    recordProviderAttempt(telemetry, "firecrawl", "search").finish("failure", { errorCode: "network" });
    recordProviderAttempt(telemetry, "firecrawl", "scrape").finish("failure", { errorCode: "network" });
    recordProviderAttempt(telemetry, "scrapling", "fetch").finish("failure", { errorCode: "network" });

    const gate = evaluateRequiredProviderGate(telemetry, {
      qualifiedCustomers: 0,
      queryPlanExecuted: true,
      candidatesExhausted: true,
    });
    expect(gate.terminalStatus).toBe("ALL_PROVIDERS_UNAVAILABLE");
  });

  it("only allows no qualified customer after provider exhaustion", () => {
    const gate = evaluateRequiredProviderGate(passAllProviders(), {
      qualifiedCustomers: 0,
      queryPlanExecuted: true,
      candidatesExhausted: true,
    });
    expect(gate.requiredProviderGate).toBe("PASS");
    expect(gate.terminalStatus).toBe("NO_QUALIFIED_CUSTOMER_FOUND");
  });

  it("deduplicates duplicate domains while preserving provider traces", () => {
    const merged = mergeAndDedupeProviderCandidates([
      [{ title: "Acme", sourceUrl: "https://www.acme.example/about", discoveredBy: "exa" }],
      [{ title: "Acme Products", sourceUrl: "https://acme.example/products", discoveredBy: "tavily" }],
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.providers.sort()).toEqual(["exa", "tavily"]);
  });
});
