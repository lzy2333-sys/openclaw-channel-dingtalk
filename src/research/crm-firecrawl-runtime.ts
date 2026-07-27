import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const DEFAULT_CRM_ROOT = "/home/linziyao/work/AAAconveyor_crm";
const loadedFiles = new Set<string>();

export interface CrmFirecrawlRuntimeStatus {
  crmRoot: string;
  envFileFound: boolean;
  configLoaded: boolean;
  keyPresent: boolean;
  keyFingerprint: string;
  baseUrl: string;
  state: "FIRECRAWL_READY" | "FIRECRAWL_NOT_CONFIGURED";
}

function parseEnv(content: string): Record<string, string> {
  const values: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }
    const index = line.indexOf("=");
    if (index <= 0) {
      continue;
    }
    const key = line.slice(0, index).trim();
    let value = line.slice(index + 1).trim();
    if ((value.startsWith("\"") && value.endsWith("\"")) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

export function resolveCrmRoot(): string {
  const explicit = process.env.AAA_CONVEYOR_CRM_ROOT?.trim();
  return resolve(explicit || DEFAULT_CRM_ROOT);
}

export function loadCrmFirecrawlRuntime(): CrmFirecrawlRuntimeStatus {
  const crmRoot = resolveCrmRoot();
  const files = [".env.firecrawl.local", ".env.local", ".env"];
  let envFileFound = false;
  for (const file of files) {
    const envPath = join(crmRoot, file);
    if (!existsSync(envPath)) {
      continue;
    }
    envFileFound = true;
    if (loadedFiles.has(envPath)) {
      continue;
    }
    loadedFiles.add(envPath);
    const parsed = parseEnv(readFileSync(envPath, "utf8"));
    for (const [key, value] of Object.entries(parsed)) {
      if (process.env[key] === undefined || process.env[key] === "") {
        process.env[key] = value;
      }
    }
  }
  const apiKey = process.env.FIRECRAWL_API_KEY?.trim() || "";
  const baseUrl = (process.env.FIRECRAWL_API_URL || "https://api.firecrawl.dev").replace(/\/+$/u, "");
  return {
    crmRoot,
    envFileFound,
    configLoaded: Boolean(apiKey),
    keyPresent: Boolean(apiKey),
    keyFingerprint: apiKey ? createHash("sha256").update(apiKey).digest("hex").slice(0, 12) : "NOT_AVAILABLE",
    baseUrl,
    state: apiKey ? "FIRECRAWL_READY" : "FIRECRAWL_NOT_CONFIGURED",
  };
}
