import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";

const BLOCKED_MESSAGE =
  "Only /lead dry-run is allowed. No database write, no email, no CRM apply, no real provider call.";

type HandleLeadCommandParams = {
  extractedText: string;
  sendReply: (text: string) => Promise<void>;
};

type ParsedLeadCommand =
  | { kind: "not-lead" }
  | { kind: "blocked" }
  | { kind: "invalid"; error: string }
  | {
    kind: "dry-run";
    provider: string;
    limit: number;
    maxPages: number;
    timeoutMs: number;
    maxBytes: number;
    saveReviewQueue: boolean;
    allowPublicWebReadonly: boolean;
    realSearchSmoke: boolean;
    query: string;
  };

function readString(value: string | undefined): string {
  return typeof value === "string" ? value.trim() : "";
}

function parseLimit(value: string | undefined): number {
  const parsed = Number.parseInt(readString(value), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return 10;
  return Math.min(parsed, 50);
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(readString(value), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return parsed;
}

export function parseLeadCommand(text: string): ParsedLeadCommand {
  const normalized = readString(text);
  if (!/^\/lead\b/i.test(normalized)) {
    return { kind: "not-lead" };
  }

  if (
    /^\/lead\s+(run|send|apply|crm)\b/i.test(normalized) ||
    /^\/lead\s+(brightdata\s+real|real)\b/i.test(normalized)
  ) {
    return { kind: "blocked" };
  }

  const dryRunMatch = normalized.match(/^\/lead\s+dry-run\b(.*)$/i);
  if (!dryRunMatch) {
    return { kind: "invalid", error: BLOCKED_MESSAGE };
  }

  const args = readString(dryRunMatch[1]).split(/\s+/).filter(Boolean);
  let provider = "mock";
  let limit = 10;
  let maxPages = 3;
  let timeoutMs = 8000;
  let maxBytes = 500000;
  let saveReviewQueue = false;
  let allowPublicWebReadonly = false;
  let realSearchSmoke = false;
  let queryStartIndex = -1;

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--provider") {
      provider = readString(args[index + 1] || "mock").toLowerCase();
      index += 1;
      continue;
    }
    if (arg === "--limit") {
      limit = parseLimit(args[index + 1]);
      index += 1;
      continue;
    }
    if (arg === "--max-pages") {
      maxPages = parsePositiveInt(args[index + 1], 3);
      index += 1;
      continue;
    }
    if (arg === "--timeout-ms") {
      timeoutMs = parsePositiveInt(args[index + 1], 8000);
      index += 1;
      continue;
    }
    if (arg === "--max-bytes") {
      maxBytes = parsePositiveInt(args[index + 1], 500000);
      index += 1;
      continue;
    }
    if (arg === "--save-review-queue") {
      saveReviewQueue = true;
      continue;
    }
    if (arg === "--allow-public-web-readonly") {
      allowPublicWebReadonly = true;
      continue;
    }
    if (arg === "--real-search-smoke") {
      realSearchSmoke = true;
      continue;
    }
    if (arg.startsWith("--")) {
      return { kind: "invalid", error: `Unknown argument: ${arg}` };
    }
    queryStartIndex = index;
    break;
  }

  if (provider !== "mock" && provider !== "brightdata" && provider !== "crm-preview" && provider !== "public-web-preview") {
    return { kind: "invalid", error: `Unsupported provider: ${provider}. Only mock, brightdata, crm-preview, or public-web-preview are allowed in dry-run mode.` };
  }
  const query = queryStartIndex >= 0 ? readString(args.slice(queryStartIndex).join(" ")) : "";
  if (!query) {
    return { kind: "invalid", error: "lead dry-run requires a query." };
  }

  return {
    kind: "dry-run",
    provider,
    limit,
    maxPages,
    timeoutMs,
    maxBytes,
    saveReviewQueue,
    allowPublicWebReadonly,
    realSearchSmoke,
    query
  };
}

function runLeadDryRunCli(args: { provider: string; limit: number; maxPages: number; timeoutMs: number; maxBytes: number; saveReviewQueue: boolean; allowPublicWebReadonly: boolean; realSearchSmoke: boolean; query: string }): Promise<string> {
  const scriptPath = fileURLToPath(new URL("../../scripts/lead-discovery-dry-run.mjs", import.meta.url));
  const cliArgs = [
    scriptPath,
    "--provider", args.provider,
    "--limit", String(args.limit),
    "--max-pages", String(args.maxPages),
    "--timeout-ms", String(args.timeoutMs),
    "--max-bytes", String(args.maxBytes),
  ];
  if (args.saveReviewQueue) {
    cliArgs.push("--save-review-queue");
  }
  if (args.allowPublicWebReadonly) {
    cliArgs.push("--allow-public-web-readonly");
  }
  if (args.realSearchSmoke) {
    cliArgs.push("--real-search-smoke");
  }
  cliArgs.push(args.query);
  return new Promise((resolve, reject) => {
    execFile(
      process.execPath,
      cliArgs,
      { maxBuffer: 2 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          reject(new Error(readString(stderr) || error.message));
          return;
        }
        resolve(readString(stdout));
      }
    );
  });
}

export async function handleLeadCommandDispatch(params: HandleLeadCommandParams): Promise<boolean> {
  const parsed = parseLeadCommand(params.extractedText);
  if (parsed.kind === "not-lead") {
    return false;
  }
  if (parsed.kind === "blocked") {
    await params.sendReply(BLOCKED_MESSAGE);
    return true;
  }
  if (parsed.kind === "invalid") {
    await params.sendReply(parsed.error);
    return true;
  }

  try {
    const output = await runLeadDryRunCli(parsed);
    await params.sendReply(output || "Lead dry-run completed with no output.");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await params.sendReply(`Lead dry-run failed: ${message}`);
  }
  return true;
}
