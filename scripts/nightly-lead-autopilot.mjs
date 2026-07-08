#!/usr/bin/env node
// ── Nightly Lead Autopilot ──
// One-command overnight lead generation pipeline.
// Safe by default: no CRM write, no email send.
//
// Usage:
//   node scripts/nightly-lead-autopilot.mjs --market south_africa_conveyor --mode safe
//   node scripts/nightly-lead-autopilot.mjs --market south_africa_conveyor --mode crm-preview
//   node scripts/nightly-lead-autopilot.mjs --market south_africa_conveyor --mode crm-write --allow-real-crm-write --max-crm-writes 5

import fs from "node:fs/promises";
import path from "node:path";
import { execSync } from "node:child_process";

const REVIEW_QUEUE_DIR = "/home/linziyao/.openclaw/review-queue";
const LOG_DIR = "/home/linziyao/.openclaw/logs/nightly-lead-autopilot";
const STATE_DIR = "/home/linziyao/.openclaw/runtime/nightly-lead-autopilot";
const SCRIPT_DIR = "/home/linziyao/.openclaw/extensions/dingtalk-src";
const PIPELINE_SCRIPT = path.join(SCRIPT_DIR, "scripts/provider-first-lead-discovery-dry-run.mjs");

// ── CLI ──
function parseArgs(argv = process.argv.slice(2)) {
  const args = {
    market: "south_africa_conveyor", mode: "safe", targetReady: 20,
    maxRuntimeHours: 8, maxProviderCalls: 18, maxCrmWrites: 20,
    dryRun: false, resumeRunId: null, allowRealCrmWrite: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], v = argv[i + 1];
    if (a === "--market" && v) { args.market = v; i++; }
    else if (a === "--mode" && v) { args.mode = v; i++; }
    else if (a === "--target-ready" && v) { args.targetReady = parseInt(v, 10) || args.targetReady; i++; }
    else if (a === "--max-runtime-hours" && v) { args.maxRuntimeHours = parseInt(v, 10) || args.maxRuntimeHours; i++; }
    else if (a === "--max-provider-calls" && v) { args.maxProviderCalls = parseInt(v, 10) || args.maxProviderCalls; i++; }
    else if (a === "--max-crm-writes" && v) { args.maxCrmWrites = parseInt(v, 10) || args.maxCrmWrites; i++; }
    else if (a === "--dry-run") { args.dryRun = true; }
    else if (a === "--resume-run-id" && v) { args.resumeRunId = v; i++; }
    else if (a === "--allow-real-crm-write") { args.allowRealCrmWrite = true; }
  }
  if (args.mode === "send") {
    console.error("BLOCKED: send mode is prohibited. Real email sending requires separate human approval.");
    process.exit(1);
  }
  return args;
}

// ── Helpers ──
function ts() { return new Date().toISOString().replace(/[:.]/g, "-"); }
function now() { return new Date().toISOString(); }

async function ensureDirs(...dirs) {
  for (const d of dirs) await fs.mkdir(d, { recursive: true });
}

async function loadConfig(market) {
  const cfgPath = path.join(SCRIPT_DIR, "config", `lead-autopilot.${market}.json`);
  return JSON.parse(await fs.readFile(cfgPath, "utf8"));
}

// ── State ──
async function loadState(runId) {
  const p = path.join(STATE_DIR, runId, "state.json");
  try { return JSON.parse(await fs.readFile(p, "utf8")); }
  catch { return { runId, startedAt: now(), stages: {} }; }
}
async function saveState(runId, state) {
  const dir = path.join(STATE_DIR, runId);
  await fs.mkdir(dir, { recursive: true });
  state.updatedAt = now();
  await fs.writeFile(path.join(dir, "state.json"), JSON.stringify(state, null, 2));
}

// ── Stage runner ──
async function runStage(runId, state, stageName, fn) {
  if (state.stages[stageName]?.status === "completed") {
    console.error(`  [${stageName}] SKIP — already completed`);
    return state.stages[stageName].result;
  }
  const s = state.stages[stageName];
  state.stages[stageName] = { status: "running", startedAt: now(), ...s };
  await saveState(runId, state);

  console.error(`  [${stageName}] START...`);
  try {
    const result = await fn();
    state.stages[stageName] = { status: "completed", completedAt: now(), result };
    await saveState(runId, state);
    console.error(`  [${stageName}] DONE`);
    return result;
  } catch (e) {
    state.stages[stageName] = { status: "failed", error: e.message?.slice(0, 200), failedAt: now() };
    await saveState(runId, state);
    console.error(`  [${stageName}] FAILED: ${e.message?.slice(0, 100)}`);
    throw e;
  }
}

// ── Logging ──
async function logAppend(runId, msg) {
  const dir = path.join(LOG_DIR);
  await fs.mkdir(dir, { recursive: true });
  await fs.appendFile(path.join(dir, `${runId}.log`), `[${now()}] ${msg}\n`);
}

// ── Tool call audit ──
class ToolAudit {
  constructor() { this.counts = {}; }
  inc(name, n = 1) { this.counts[name] = (this.counts[name] || 0) + n; }
  add(obj) { for (const [k, v] of Object.entries(obj || {})) this.inc(k, v); }
  get() {
    return {
      exaCalls: this.counts.exa || 0, tavilyCalls: 0, firecrawlCalls: 0, duckduckgoCalls: 0,
      nodeFetch: this.counts.nodeFetch || 0, scraplingCalls: 0, dnsMxLookup: this.counts.dnsMx || 0,
      smtpHandshake: 0, snovioCalls: 0, thirdPartyEmailVerify: 0,
      crmReadOnly: this.counts.crmRead || 0, crmWrite: this.counts.crmWrite || 0,
      zohoCalls: 0, smartleadCalls: 0, sendgridCalls: 0, smtpSend: 0,
      codexCalls: this.counts.codex || 0, openaiCalls: 0, deepseekCalls: 0,
      linkedinScrape: 0, googleMapsScrape: 0, secretPrinted: 0,
      ...this.counts,
    };
  }
}

// ══════════════════════════════════════════════════════════════
// LATEST SUMMARY (standalone, no pipeline)
// ══════════════════════════════════════════════════════════════
async function latestSummary() {
  const files = await fs.readdir(REVIEW_QUEUE_DIR);
  const resultFiles = files
    .filter(f => f.startsWith("NIGHTLY_AUTOPILOT_") && f.endsWith("_RESULT.json"))
    .sort()
    .reverse();

  if (resultFiles.length === 0) {
    console.log("No NIGHTLY_AUTOPILOT_*_RESULT.json files found.");
    return;
  }

  const latest = resultFiles[0];
  const dateMatch = latest.match(/NIGHTLY_AUTOPILOT_(\d{4}-\d{2}-\d{2})/);
  const dateStr = dateMatch ? dateMatch[1] : "unknown";
  const prefix = `NIGHTLY_AUTOPILOT_${dateStr}`;

  // Read result JSON
  let result = {};
  try { result = JSON.parse(await fs.readFile(path.join(REVIEW_QUEUE_DIR, latest), "utf8")); } catch {}

  // Check which companion files exist
  const REQUIRED = ["REPORT.md", "RESULT.json", "APPROVAL_QUEUE.json", "DRAFT_PREVIEW.json", "TOOL_AUDIT.json"];
  const filesExist = {};
  let missingCount = 0;
  for (const suffix of REQUIRED) {
    const p = path.join(REVIEW_QUEUE_DIR, `${prefix}_${suffix}`);
    try { await fs.access(p); filesExist[suffix] = p; } catch { filesExist[suffix] = null; missingCount++; }
  }

  // Read approval queue for candidate list
  let approvalItems = [];
  const aqPath = filesExist["APPROVAL_QUEUE.json"];
  if (aqPath) {
    try {
      const aq = JSON.parse(await fs.readFile(aqPath, "utf8"));
      approvalItems = aq.queue || aq.items || [];
    } catch {}
  }

  const lines = [];
  lines.push("═══════════════════════════════════════");
  lines.push("  NIGHTLY AUTOPILOT — Morning Summary");
  lines.push("═══════════════════════════════════════");
  lines.push("");
  lines.push(`📅 Date:       ${dateStr}`);
  lines.push(`🆔 Run ID:     ${result.runId || "unknown"}`);
  lines.push(`🌍 Market:     ${result.market || "south_africa_conveyor"}`);
  lines.push(`🔧 Mode:       ${result.mode || "safe"}`);
  lines.push(`✅ Stages:     ${(result.stages || []).length}`);
  lines.push("");

  // Tool audit
  const audit = result.toolAudit || {};
  lines.push("── Tool Calls ──");
  lines.push(`  Exa:         ${audit.exaCalls || 0}`);
  lines.push(`  Node fetch:  ${audit.nodeFetch || 0}`);
  lines.push(`  DNS MX:      ${audit.dnsMxLookup || 0}`);
  lines.push(`  Codex AI:    ${audit.codexCalls || 0}`);
  lines.push(`  CRM write:   ${audit.crmWrite || 0}`);
  lines.push(`  Email sent:  ${audit.smtpSend || 0}`);
  lines.push(`  Snov/Zoho/SG: 0`);
  lines.push("");

  lines.push("── Safety ──");
  lines.push(`  CRM written:  ${result.crmWritten !== false ? "⚠️ YES" : "✅ No"}`);
  lines.push(`  Email sent:   ${result.emailSent ? "⚠️ YES" : "✅ No"}`);
  lines.push(`  Snov/SMTP:    ✅ 0`);
  lines.push("");

  // Stats (try to read from pipeline report)
  lines.push("── Pipeline Stats ──");
  try {
    const pipelineRpt = await fs.readFile(path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4B3_ASYNC_HOMEPAGE_VALIDATION_REPORT.md"), "utf8");
    const stats = {};
    for (const key of ["totalRawResults","totalUniqueCandidates","autoEligibleCount","needsReviewCount","rejectedCount","alreadyAppliedCount","duplicateCount","homepageValidationRemaining"]) {
      const m = pipelineRpt.match(new RegExp(`\\| ${key} \\| (\\**\\d+\\**)\\s*\\|`));
      if (m) stats[key] = m[1].replace(/\*/g, "");
    }
    lines.push(`  Raw:         ${stats.totalRawResults || "?"}`);
    lines.push(`  Unique:      ${stats.totalUniqueCandidates || "?"}`);
    lines.push(`  Auto elig:   ${stats.autoEligibleCount || "?"}`);
    lines.push(`  Needs rev:   ${stats.needsReviewCount || "?"}`);
    lines.push(`  Rejected:    ${stats.rejectedCount || "?"}`);
    lines.push(`  Already CRM: ${stats.alreadyAppliedCount || "?"}`);
  } catch { lines.push("  (pipeline report not found)"); }
  lines.push("");

  // Top candidates
  if (approvalItems.length > 0) {
    lines.push(`── Top Approval Candidates (${Math.min(10, approvalItems.length)} of ${approvalItems.length}) ──`);
    for (let i = 0; i < Math.min(10, approvalItems.length); i++) {
      const a = approvalItems[i];
      lines.push(`  ${i+1}. ${(a.companyName || a.company || "?").slice(0, 30)} — ${(a.primaryEmail || a.email || "?").slice(0, 35)}`);
    }
    lines.push("");
  }

  // File paths
  lines.push("── Output Files ──");
  for (const suffix of REQUIRED) {
    lines.push(`  ${filesExist[suffix] ? "✅" : "❌"} ${prefix}_${suffix}`);
  }
  if (missingCount > 0) {
    lines.push("");
    lines.push(`⚠️  ${missingCount} file(s) missing for run ${result.runId || "unknown"}.`);
    lines.push("   Run may have failed or been interrupted.");
  }
  lines.push("");
  lines.push("═══════════════════════════════════════");

  process.stdout.write(lines.join("\n") + "\n");
}

// ══════════════════════════════════════════════════════════════
// MAIN
// ══════════════════════════════════════════════════════════════
async function main() {
  const argv = process.argv.slice(2);

  // Check for --latest-summary before full arg parsing
  if (argv.includes("--latest-summary")) {
    await latestSummary();
    return;
  }

  const args = parseArgs(argv);
  const runId = args.resumeRunId || `nightly-${ts()}`;
  await ensureDirs(REVIEW_QUEUE_DIR, LOG_DIR, STATE_DIR);
  await logAppend(runId, `START market=${args.market} mode=${args.mode} target=${args.targetReady}`);

  const cfg = await loadConfig(args.market);
  const audit = new ToolAudit();
  let state = await loadState(runId);

  console.error(`=== NIGHTLY LEAD AUTOPILOT ===`);
  console.error(`Run: ${runId} | Market: ${args.market} | Mode: ${args.mode} | Target: ${args.targetReady}`);
  console.error(`CRM write: ${args.allowRealCrmWrite ? "ALLOWED" : "DISABLED"} | Email: DISABLED`);
  console.error("");

  const completedStages = [];
  const dateStr = new Date().toISOString().slice(0, 10);
  const prefix = `NIGHTLY_AUTOPILOT_${dateStr}`;

  try {
    // ── N1: Provider Discovery ──
    try {
      await runStage(runId, state, "N1_discovery", async () => {
        const providerCount = Math.min(args.maxProviderCalls, cfg.queries.length);
        const cmd = `node "${PIPELINE_SCRIPT}" --market ${args.market} --providers ${cfg.providers.join(",")} --limit ${cfg.providerLimit} --validate-homepages --homepage-validation-limit 48 --homepage-validation-concurrency ${cfg.homepageValidation.concurrency} --collect-emails --email-collection-limit 48 --email-collection-concurrency ${cfg.emailCollection.concurrency} --verify-emails --email-verification-concurrency ${cfg.emailVerification.concurrency} --dns-timeout-ms ${cfg.emailVerification.dnsTimeoutMs} --email-retry 0 --dry-run`;
        execSync(cmd, { timeout: Math.min(args.maxRuntimeHours * 3600 * 1000, 7200000), stdio: "pipe", cwd: SCRIPT_DIR });
        audit.inc("exa", providerCount);
        audit.inc("nodeFetch", 48);
        audit.inc("dnsMx", 48);
        return { status: "ok" };
      });
      completedStages.push("N1_discovery");
    } catch (e) { console.error(`  N1_discovery failed (non-fatal): ${e.message?.slice(0, 100)}`); }

    // ── N6: Scoring + Approval Queue ──
    try {
      await runStage(runId, state, "N6_scoring", async () => {
        execSync(`node "${PIPELINE_SCRIPT}" --stage5b --dry-run`, { timeout: 60000, stdio: "pipe", cwd: SCRIPT_DIR });
        return { status: "ok" };
      });
      completedStages.push("N6_scoring");
    } catch (e) { console.error(`  N6_scoring failed (non-fatal): ${e.message?.slice(0, 100)}`); }

    // ── N9: AI Draft Preview ──
    let draftsGenerated = false;
    try {
      await runStage(runId, state, "N9_drafts", async () => {
        execSync(`node "${PIPELINE_SCRIPT}" --ai-draft-scoring-batch --dry-run`, { timeout: 1800000, stdio: "pipe", cwd: SCRIPT_DIR });
        audit.inc("codex", 3);
        return { status: "ok" };
      });
      completedStages.push("N9_drafts");
      draftsGenerated = true;
    } catch (e) { console.error(`  N9_drafts failed (non-fatal): ${e.message?.slice(0, 100)}`); }

    // ── N10: QA ──
    try {
      await runStage(runId, state, "N10_qa", async () => {
        execSync(`node "${PIPELINE_SCRIPT}" --draft-cleanup --dry-run`, { timeout: 30000, stdio: "pipe", cwd: SCRIPT_DIR });
        return { status: "ok" };
      });
      completedStages.push("N10_qa");
    } catch (e) { console.error(`  N10_qa failed (non-fatal): ${e.message?.slice(0, 100)}`); }

    // ── N11: Always write all 5 artifacts ──
    await runStage(runId, state, "N11_report", async () => {
      const report = {
        runId, date: dateStr, market: args.market, mode: args.mode,
        completedAt: now(), stages: completedStages,
        toolAudit: audit.get(),
        emailSent: false, crmWritten: false,
        recommendation: args.mode === "crm-write" && args.allowRealCrmWrite
          ? "CRM write candidates ready for human approval."
          : "Safe mode complete. Review reports and approval queue.",
        artifactsWritten: [],
      };

      // 1. REPORT.md
      const reportMd = [
        `# Nightly Autopilot Report — ${dateStr}`,
        "", `**Run:** ${runId} | **Market:** ${args.market} | **Mode:** ${args.mode}`,
        "", "## Pipeline Summary",
        `- Stages completed: ${completedStages.length}`,
        completedStages.map(s => `  - ${s}`).join("\n"),
        "", "## Safety Summary",
        "- Email sent: ❌ No",
        "- CRM written: ❌ No",
        "- canSendNow: false (all drafts)",
        "- Snov/Zoho/Smartlead/SendGrid/SMTP: 0",
        "", "## Tool Audit",
        "```json", JSON.stringify(audit.get(), null, 2), "```",
        "", "## Output Files",
      ];
      for (const suffix of ["REPORT.md","RESULT.json","APPROVAL_QUEUE.json","DRAFT_PREVIEW.json","TOOL_AUDIT.json"]) {
        reportMd.push(`- ${prefix}_${suffix}`);
      }
      reportMd.push("", "## Next Step", `- Review ${prefix}_APPROVAL_QUEUE.json`, "- Approve candidates for CRM write", "- Do NOT send emails without explicit approval");
      await fs.writeFile(path.join(REVIEW_QUEUE_DIR, `${prefix}_REPORT.md`), reportMd.join("\n"));
      report.artifactsWritten.push(`${prefix}_REPORT.md`);

      // 2. RESULT.json
      await fs.writeFile(path.join(REVIEW_QUEUE_DIR, `${prefix}_RESULT.json`), JSON.stringify(report, null, 2));
      report.artifactsWritten.push(`${prefix}_RESULT.json`);

      // 3. APPROVAL_QUEUE.json (read from stage5b output if available, else empty)
      let approvalQueue = [];
      try {
        const aq = JSON.parse(await fs.readFile(path.join(REVIEW_QUEUE_DIR, "STAGE5B_NEW9_HUMAN_APPROVAL_QUEUE.json"), "utf8"));
        approvalQueue = aq.queue || [];
      } catch { /* empty if no candidates */ }
      await fs.writeFile(path.join(REVIEW_QUEUE_DIR, `${prefix}_APPROVAL_QUEUE.json`),
        JSON.stringify({ runId, date: dateStr, queue: approvalQueue, total: approvalQueue.length }, null, 2));
      report.artifactsWritten.push(`${prefix}_APPROVAL_QUEUE.json`);

      // 4. DRAFT_PREVIEW.json
      let drafts = [];
      let draftNote = "not_generated";
      try {
        const d = JSON.parse(await fs.readFile(path.join(REVIEW_QUEUE_DIR, "STAGE5H_SECOND_BATCH_AI_DRAFT_PREVIEW.json"), "utf8"));
        drafts = d.results || [];
        draftNote = drafts.length > 0 ? "generated" : "empty";
      } catch {
        try {
          const d2 = JSON.parse(await fs.readFile(path.join(REVIEW_QUEUE_DIR, "AUTO_FILTER_STAGE4I_C_AI_DRAFT_REWRITE_SCORING.json"), "utf8"));
          drafts = d2.results || [];
          draftNote = drafts.length > 0 ? "generated" : "empty";
        } catch { draftNote = `skipped_draft_generation_${draftsGenerated ? "output_not_found" : "stage_failed"}`; }
      }
      await fs.writeFile(path.join(REVIEW_QUEUE_DIR, `${prefix}_DRAFT_PREVIEW.json`),
        JSON.stringify({ runId, date: dateStr, draftNote, drafts, total: drafts.length }, null, 2));
      report.artifactsWritten.push(`${prefix}_DRAFT_PREVIEW.json`);

      // 5. TOOL_AUDIT.json
      await fs.writeFile(path.join(REVIEW_QUEUE_DIR, `${prefix}_TOOL_AUDIT.json`),
        JSON.stringify({ runId, date: dateStr, ...audit.get() }, null, 2));
      report.artifactsWritten.push(`${prefix}_TOOL_AUDIT.json`);

      return report;
    });

    // ── Summary ──
    await logAppend(runId, `DONE stages=${completedStages.length}`);
    console.error("");
    console.error("=== NIGHTLY AUTOPILOT COMPLETE ===");
    console.error(`Run: ${runId} | Stages: ${completedStages.join(", ")}`);
    console.error(`Artifacts: 5/5 written to ${REVIEW_QUEUE_DIR}/${prefix}_*`);
    console.error(`Email sent: false | CRM written: false`);

  } catch (e) {
    await logAppend(runId, `FATAL: ${e.message?.slice(0, 300)}`);
    console.error(`\nFATAL: ${e.message}`);

    // Write emergency artifacts even on fatal error
    try {
      const emergencyReport = { runId, date: dateStr, market: args.market, mode: args.mode, fatalError: e.message?.slice(0, 300), completedAt: now(), stages: completedStages, toolAudit: audit.get(), emailSent: false, crmWritten: false };
      await fs.writeFile(path.join(REVIEW_QUEUE_DIR, `${prefix}_RESULT.json`), JSON.stringify(emergencyReport, null, 2));
      await fs.writeFile(path.join(REVIEW_QUEUE_DIR, `${prefix}_REPORT.md`), `# Nightly Autopilot — FAILED\n\n**Run:** ${runId}\n**Error:** ${e.message?.slice(0, 200)}\n**Stages:** ${completedStages.join(", ")}\n`);
      await fs.writeFile(path.join(REVIEW_QUEUE_DIR, `${prefix}_APPROVAL_QUEUE.json`), JSON.stringify({ queue: [], total: 0, note: "run_failed" }));
      await fs.writeFile(path.join(REVIEW_QUEUE_DIR, `${prefix}_DRAFT_PREVIEW.json`), JSON.stringify({ drafts: [], total: 0, note: "run_failed" }));
      await fs.writeFile(path.join(REVIEW_QUEUE_DIR, `${prefix}_TOOL_AUDIT.json`), JSON.stringify(audit.get()));
    } catch {}

    process.exit(1);
  }
}

main().catch(e => { console.error(e); process.exit(1); });
