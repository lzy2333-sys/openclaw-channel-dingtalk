#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loadCrmFirecrawlRuntime } from "../src/research/crm-firecrawl-runtime.ts";

const CRM_ROOT = process.env.AAA_CONVEYOR_CRM_ROOT || "/home/linziyao/work/AAAconveyor_crm";

const runtime = loadCrmFirecrawlRuntime();
const stdout = execFileSync("node", [`${CRM_ROOT}/scripts/customer-discovery-production.cjs`, "--runtime-preflight"], {
  cwd: "/tmp",
  env: {
    PATH: process.env.PATH || "/usr/bin",
    HOME: process.env.HOME || "/home/linziyao",
    AAA_CONVEYOR_CRM_ROOT: CRM_ROOT,
    NO_SEND: "true",
    CUSTOMER_INTELLIGENCE_NO_SEND: "true",
    OUTREACH_EXECUTION_DISABLED: "true",
    SNOVIO_WRITE_DISABLED: "true",
    CRM_WRITE_DISABLED: "true",
    DATABASE_WRITE_DISABLED: "true",
  },
  encoding: "utf8",
  maxBuffer: 1024 * 1024,
});
const crm = JSON.parse(stdout);
const result = {
  OPENCLAW_DELEGATED_RUNTIME_BOOTSTRAPPED: true,
  OPENCLAW_ENTRY: fileURLToPath(import.meta.url),
  CRM_ENTRY: `${CRM_ROOT}/scripts/customer-discovery-production.cjs`,
  CRM_ROOT_RESOLVED: runtime.crmRoot,
  FIRECRAWL_ENV_FILE_FOUND: runtime.envFileFound,
  FIRECRAWL_CONFIG_LOADED: runtime.configLoaded && crm.FIRECRAWL_CONFIG_LOADED === true,
  FIRECRAWL_KEY_PRESENT: runtime.keyPresent && crm.FIRECRAWL_KEY_PRESENT === true,
  FIRECRAWL_KEY_FINGERPRINT: runtime.keyFingerprint,
  FIRECRAWL_BASE_URL: runtime.baseUrl,
  FIRECRAWL_CLIENT_READY: crm.FIRECRAWL_CLIENT_READY === true,
  FIRECRAWL_RUNTIME_STATE: crm.FIRECRAWL_RUNTIME_STATE,
  FIRECRAWL_SECRET_EXPOSED_IN_ARGS: process.argv.some((arg) => arg.startsWith("fc-")),
  EXTERNAL_PROVIDER_REQUESTS: 0,
  DISCOVERY_COMPANIES_CREATED: 0,
  CRM_WRITES: 0,
  EMAILS_SENT: 0,
};
console.log(JSON.stringify(result, null, 2));
process.exit(result.FIRECRAWL_CLIENT_READY ? 0 : 1);
