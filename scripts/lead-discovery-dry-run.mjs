#!/usr/bin/env node

import { parseLeadDiscoveryArgs, runLeadDiscoveryDryRun, writeLeadDiscoveryReport } from "./lead-discovery-dry-run-lib.mjs";

async function main() {
  const parsed = parseLeadDiscoveryArgs(process.argv.slice(2));
  const execution = await runLeadDiscoveryDryRun(parsed);
  await writeLeadDiscoveryReport(execution.markdown, { provider: parsed.provider });
  process.stdout.write(`${execution.markdown}\n`);
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
