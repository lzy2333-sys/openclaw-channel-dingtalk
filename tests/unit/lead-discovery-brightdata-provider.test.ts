import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  assertBrightDataDryRunOnly,
  getBrightDataConfigStatus,
} from "../../../../local-plugins/prospect-intel/providers/brightdata-config.js";
import { runBrightDataDryRun } from "../../../../local-plugins/prospect-intel/providers/mock-brightdata-provider.js";

describe("mock-brightdata-provider", () => {
  beforeEach(() => {
    delete process.env.BRIGHTDATA_ENABLE_REAL_CALLS;
    delete process.env.BRIGHTDATA_API_TOKEN;
    delete process.env.BRIGHTDATA_ZONE;
    delete process.env.BRIGHTDATA_ENDPOINT;
  });

  it("returns provider=brightdata and dry-run safety flags", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const result = await runBrightDataDryRun({
      query: "mining conveyor belt distributors in South Africa",
      limit: 3,
    });

    expect(result.provider).toBe("brightdata");
    expect(result.mode).toBe("dry-run");
    expect(result.candidates).toHaveLength(3);
    expect(result.safetyFlags.realHttpCalled).toBe(false);
    expect(result.safetyFlags.brightdataRealCall).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("reports env presence without leaking values", () => {
    process.env.BRIGHTDATA_API_TOKEN = "secret-token";
    process.env.BRIGHTDATA_ZONE = "zone-a";

    expect(getBrightDataConfigStatus()).toEqual({
      hasApiToken: true,
      hasZone: true,
      hasEndpoint: false,
      realCallsEnabled: false,
    });
  });

  it("rejects BRIGHTDATA_ENABLE_REAL_CALLS=true", () => {
    process.env.BRIGHTDATA_ENABLE_REAL_CALLS = "true";

    expect(() => assertBrightDataDryRunOnly()).toThrow(
      "Bright Data real calls are not implemented in this MVP. Use dry-run only."
    );
  });
});
