#!/usr/bin/env node

import { fileURLToPath } from "node:url";
import { loadCrmFirecrawlRuntime } from "./crm-firecrawl-runtime.js";
import type { UnifiedCustomerResearchRequest } from "./unified-customer-research.js";

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8").trim();
}

export async function runUnifiedCustomerResearchCli(): Promise<void> {
  loadCrmFirecrawlRuntime();
  const raw = await readStdin();
  if (!raw) {
    throw new Error("UNIFIED_CUSTOMER_RESEARCH_INPUT_REQUIRED");
  }
  const request = JSON.parse(raw) as UnifiedCustomerResearchRequest;
  const { runUnifiedCustomerResearch } = await import("./unified-customer-research.js");
  const result = await runUnifiedCustomerResearch(request);
  process.stdout.write(JSON.stringify(result));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  runUnifiedCustomerResearchCli().catch((error) => {
    process.stderr.write(
      JSON.stringify({
        status: "FAILED",
        errorCode: error instanceof Error ? error.message : "UNIFIED_CUSTOMER_RESEARCH_FAILED",
      }),
    );
    process.exitCode = 1;
  });
}
