import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { loadCrmFirecrawlRuntime, resolveCrmRoot } from "../../src/research/crm-firecrawl-runtime";

const key = ["fc", "unit", "runtime", "key", "000000000000"].join("-");

const previous = {
  root: process.env.AAA_CONVEYOR_CRM_ROOT,
  key: process.env.FIRECRAWL_API_KEY,
  url: process.env.FIRECRAWL_API_URL,
};

function restoreEnv() {
  if (previous.root === undefined) {
    delete process.env.AAA_CONVEYOR_CRM_ROOT;
  } else {
    process.env.AAA_CONVEYOR_CRM_ROOT = previous.root;
  }
  if (previous.key === undefined) {
    delete process.env.FIRECRAWL_API_KEY;
  } else {
    process.env.FIRECRAWL_API_KEY = previous.key;
  }
  if (previous.url === undefined) {
    delete process.env.FIRECRAWL_API_URL;
  } else {
    process.env.FIRECRAWL_API_URL = previous.url;
  }
}

describe("CRM Firecrawl runtime bootstrap", () => {
  afterEach(() => restoreEnv());

  it("loads the CRM Firecrawl env from an explicit CRM root without exposing the key", () => {
    const crmRoot = mkdtempSync(join(tmpdir(), "openclaw-crm-root-"));
    mkdirSync(join(crmRoot, "scripts"), { recursive: true });
    writeFileSync(join(crmRoot, ".env.firecrawl.local"), `FIRECRAWL_API_KEY=${key}\n`);
    delete process.env.FIRECRAWL_API_KEY;
    process.env.AAA_CONVEYOR_CRM_ROOT = crmRoot;

    const status = loadCrmFirecrawlRuntime();

    expect(resolveCrmRoot()).toBe(crmRoot);
    expect(status.envFileFound).toBe(true);
    expect(status.configLoaded).toBe(true);
    expect(status.keyPresent).toBe(true);
    expect(status.keyFingerprint).toHaveLength(12);
    expect(JSON.stringify(status)).not.toContain(key);
    expect(status.baseUrl).toBe("https://api.firecrawl.dev");
    expect(status.state).toBe("FIRECRAWL_READY");
  });

  it("fails closed when the CRM Firecrawl env is missing", () => {
    const crmRoot = mkdtempSync(join(tmpdir(), "openclaw-crm-root-missing-"));
    delete process.env.FIRECRAWL_API_KEY;
    process.env.AAA_CONVEYOR_CRM_ROOT = crmRoot;

    const status = loadCrmFirecrawlRuntime();

    expect(status.envFileFound).toBe(false);
    expect(status.configLoaded).toBe(false);
    expect(status.keyPresent).toBe(false);
    expect(status.state).toBe("FIRECRAWL_NOT_CONFIGURED");
  });

  it("scheduled preflight does not expose the Firecrawl key or run discovery", () => {
    const source = readFileSync("scripts/nightly-lead-autopilot.mjs", "utf8");
    expect(source).toContain("--runtime-preflight");
    expect(source).toContain("EXTERNAL_PROVIDER_REQUESTS: 0");
    expect(source).not.toContain("FIRECRAWL_API_KEY=");
    expect(source).not.toContain("--firecrawl-api-key");
  });
});
