#!/usr/bin/env node

import { execFile } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ciResearchScript = join(__dirname, "ci-research.mjs");
const artifactDir = process.argv.includes("--artifact-dir")
  ? process.argv[process.argv.indexOf("--artifact-dir") + 1]
  : join(process.cwd(), "artifacts", "mandatory-provider-dry-run", new Date().toISOString().replace(/[:.]/g, "-"));

const request = {
  taskType: "customer_discovery_required_providers",
  requireMandatoryProviders: true,
  query: process.argv.includes("--query")
    ? process.argv[process.argv.indexOf("--query") + 1]
    : "South Africa quarry cement mining conveyor",
  company: {
    companyName: "Mandatory Provider Gate Dry Run",
    country: "South Africa",
    domain: "example.com",
  },
  maxResults: 3,
  candidateLimit: 10,
  extractUrl: "https://example.com/",
  dryRun: true,
  artifactDir,
};

function runCiResearch() {
  return new Promise((resolve, reject) => {
    const child = execFile(
      "node",
      [ciResearchScript],
      {
        timeout: 120_000,
        maxBuffer: 20 * 1024 * 1024,
        env: {
          ...process.env,
          NO_SEND: "true",
          CUSTOMER_INTELLIGENCE_NO_SEND: "true",
          OUTREACH_EXECUTION_DISABLED: "true",
          DEEPSEEK_OUTREACH_DRAFTING_DISABLED: "true",
          SNOVIO_MODE: "disabled",
          SNOVIO_WRITE_DISABLED: "true",
        },
      },
      (error, stdout, stderr) => {
        if (error) {
          reject(new Error(`${error.message}: ${stderr}`));
          return;
        }
        try {
          resolve(JSON.parse(stdout.trim()));
        } catch (parseError) {
          reject(new Error(`invalid ci-research JSON: ${parseError.message}`));
        }
      },
    );
    child.stdin?.write(JSON.stringify(request));
    child.stdin?.end();
  });
}

mkdirSync(artifactDir, { recursive: true });
const result = await runCiResearch();
const summary = {
  artifactDir,
  requiredProviderGate: result.providerGate?.requiredProviderGate || "FAIL",
  runAcceptance: result.providerGate?.runAcceptance || "FAIL_PROVIDER_REQUIREMENT",
  metrics: result.metrics,
  errors: result.errors,
  safety: result.safety,
};
writeFileSync(join(artifactDir, "mandatory-provider-dry-run-summary.json"), JSON.stringify(summary, null, 2));
process.stdout.write(JSON.stringify(summary, null, 2));
