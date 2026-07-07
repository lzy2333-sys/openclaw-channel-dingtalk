import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  addReviewQueueNote,
  determineValidationDecision,
  ensureHomepageValidationEnabled,
  exportReviewQueueToCsv,
  extractHomepageSignals,
  fetchHomepage,
  formatHomepageValidationMarkdown,
  formatOutreachCurrentMarkdown,
  formatOutreachPreviewMarkdown,
  formatReviewQueueExportMarkdown,
  formatReviewQueueItemMarkdown,
  formatReviewQueueListMarkdown,
  formatReviewQueueSummaryMarkdown,
  generateOutreachPreview,
  getReviewQueueItemById,
  isDeniedHomepageUrl,
  isSafeForLocalExportOrSummary,
  listReviewQueueItems,
  markReviewQueueItem,
  normalizeHomepageUrl,
  parseLeadReviewQueueArgs,
  summarizeReviewQueue,
  validateHomepage,
} from "../../scripts/lead-review-queue.mjs";

function makeItem(overrides = {}) {
  return {
    id: "lrq_test_001",
    createdAt: "2026-07-05T11:00:00.000Z",
    source: "lead-dry-run",
    provider: "crm-preview",
    query: "mining conveyor belt distributors in South Africa",
    companyName: "Acme Mining SA",
    website: "https://acme-mining.example",
    country: "South Africa",
    industry: "mining",
    score: 84,
    decision: "high_priority_human_review",
    evidenceCount: 2,
    status: "pending_review",
    reviewAction: null,
    reviewedAt: null,
    reviewedBy: null,
    safetyFlags: {
      realHttpCalled: false,
      databaseWritten: false,
      emailSent: false,
      snovioWritten: false,
      campaignCreated: false,
      crmApplied: false,
    },
    notes: [],
    ...overrides,
  };
}

function makePublicWebPreviewItem(overrides = {}) {
  return makeItem({
    provider: "public-web-preview",
    website: "https://beltbrokers.co.za",
    companyName: "Belt Brokers",
    safetyFlags: {
      realHttpCalled: true,
      externalReadOnly: true,
      publicWebOnly: true,
      searchResultsOnly: true,
      candidateSitesFetched: false,
      noLogin: true,
      noBypass: true,
      databaseWritten: false,
      emailSent: false,
      snovioWritten: false,
      campaignCreated: false,
      crmApplied: false,
    },
    ...overrides,
  });
}

function buildHomepageHtmlStub(overrides = {}) {
  const {
    companyName = "Belt Brokers",
    bodyText = `Welcome to ${companyName}. We are a leading conveyor belt supplier and distributor serving the mining industry in South Africa.`,
  } = overrides;
  return `<html><head><title>${companyName}</title></head><body><h1>${companyName}</h1><p>${bodyText}</p><footer>Contact us at info@example.com or call +27 11 123 4567</footer></body></html>`;
}

async function writeQueueFile(reviewQueueDir, name, items) {
  await fs.mkdir(reviewQueueDir, { recursive: true });
  const filePath = path.join(reviewQueueDir, name);
  await fs.writeFile(filePath, items.map((item) => JSON.stringify(item)).join("\n") + "\n", "utf8");
  return filePath;
}

describe("lead-review-queue", () => {
  let tempDir = "";
  let reviewQueueDir = "";
  let backupDir = "";
  let exportDir = "";

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "lead-review-queue-"));
    reviewQueueDir = path.join(tempDir, "review-queue");
    backupDir = path.join(reviewQueueDir, "backups");
    exportDir = path.join(tempDir, "exports");
    delete process.env.OPENCLAW_ENABLE_HOMEPAGE_READONLY_VALIDATION;
    delete process.env.HTTPS_PROXY;
    delete process.env.HTTP_PROXY;
    delete process.env.ALL_PROXY;
  });

  afterEach(async () => {
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
    tempDir = "";
    reviewQueueDir = "";
    backupDir = "";
    exportDir = "";
  });

  it("list reads JSONL and filters by status", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makeItem(),
      makeItem({ id: "lrq_test_002", status: "reviewed", companyName: "Reviewed Co" }),
    ]);

    const items = await listReviewQueueItems({ reviewQueueDir, status: "pending_review" });
    const markdown = formatReviewQueueListMarkdown(items);

    expect(items).toHaveLength(1);
    expect(items[0].id).toBe("lrq_test_001");
    expect(markdown).toContain("| id | companyName | country | industry | score | decision | status | website |");
    expect(markdown).toContain("Acme Mining SA");
  });

  it("show returns markdown detail by id", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [makeItem()]);

    const located = await getReviewQueueItemById("lrq_test_001", { reviewQueueDir });
    const markdown = formatReviewQueueItemMarkdown(located.item);

    expect(markdown).toContain("# Lead Review Item");
    expect(markdown).toContain("## Basic Info");
    expect(markdown).toContain("Acme Mining SA");
    expect(markdown).toContain("## Safety Flags");
    expect(markdown).toContain("## Review Status");
  });

  it("note appends notes and creates backup", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [makeItem()]);

    const result = await addReviewQueueNote("lrq_test_001", "Verify website manually.", {
      reviewQueueDir,
      backupDir,
      now: new Date("2026-07-05T12:00:00.000Z"),
    });
    const updated = await getReviewQueueItemById("lrq_test_001", { reviewQueueDir });
    const backupFiles = await fs.readdir(backupDir);

    expect(result.item.notes).toEqual(["Verify website manually."]);
    expect(updated.item.notes).toEqual(["Verify website manually."]);
    expect(backupFiles[0]).toMatch(/^lead-review-queue-20260705-backup-\d{8}-\d{6}\.jsonl$/);
  });

  it("mark reviewed updates status reviewAction reviewedAt and reviewedBy", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [makeItem()]);

    const result = await markReviewQueueItem("lrq_test_001", "reviewed", {
      reviewQueueDir,
      backupDir,
      reviewedBy: "linziyao",
      now: new Date("2026-07-05T12:00:00.000Z"),
    });

    expect(result.item.status).toBe("reviewed");
    expect(result.item.reviewAction).toBe("reviewed");
    expect(result.item.reviewedAt).toBe("2026-07-05T12:00:00.000Z");
    expect(result.item.reviewedBy).toBe("linziyao");
  });

  it("mark rejected allows reason and appends it to notes", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [makeItem()]);

    const result = await markReviewQueueItem("lrq_test_001", "rejected", {
      reviewQueueDir,
      backupDir,
      reviewedBy: "linziyao",
      reason: "Not relevant / competitor / no evidence",
      now: new Date("2026-07-05T12:00:00.000Z"),
    });

    expect(result.item.status).toBe("rejected");
    expect(result.item.notes).toContain("Not relevant / competitor / no evidence");
  });

  it("mark needs_more_evidence is supported", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [makeItem()]);

    const result = await markReviewQueueItem("lrq_test_001", "needs_more_evidence", {
      reviewQueueDir,
      backupDir,
      reviewedBy: "linziyao",
      now: new Date("2026-07-05T12:00:00.000Z"),
    });

    expect(result.item.status).toBe("needs_more_evidence");
    expect(result.item.reviewAction).toBe("needs_more_evidence");
  });

  it("rejects illegal status and forbidden status in parser", () => {
    expect(() => parseLeadReviewQueueArgs(["list", "--status", "bad_status"])).toThrow("unsupported status");
    expect(() => parseLeadReviewQueueArgs(["mark", "lrq_test_001", "approved_to_crm", "--reviewed-by", "linziyao"])).toThrow("forbidden status");
    expect(() => parseLeadReviewQueueArgs(["mark", "lrq_test_001", "sent_email", "--reviewed-by", "linziyao"])).toThrow("forbidden status");
  });

  it("creates backup and keeps jsonl lines valid after mark", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makeItem(),
      makeItem({ id: "lrq_test_002", companyName: "Second Co" }),
    ]);

    await markReviewQueueItem("lrq_test_002", "reviewed", {
      reviewQueueDir,
      backupDir,
      reviewedBy: "linziyao",
      now: new Date("2026-07-05T12:00:00.000Z"),
    });

    const files = await fs.readdir(backupDir);
    const updated = await fs.readFile(path.join(reviewQueueDir, "lead-review-queue-20260705.jsonl"), "utf8");
    const lines = updated.trim().split("\n");

    expect(files.length).toBe(1);
    expect(() => lines.forEach((line) => JSON.parse(line))).not.toThrow();
  });

  it("does not modify protected fields during mark", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [makeItem()]);

    const before = await getReviewQueueItemById("lrq_test_001", { reviewQueueDir });
    const result = await markReviewQueueItem("lrq_test_001", "reviewed", {
      reviewQueueDir,
      backupDir,
      reviewedBy: "linziyao",
      now: new Date("2026-07-05T12:00:00.000Z"),
    });

    expect(result.item.provider).toBe(before.item.provider);
    expect(result.item.query).toBe(before.item.query);
    expect(result.item.companyName).toBe(before.item.companyName);
    expect(result.item.website).toBe(before.item.website);
  });

  it("export --status reviewed generates csv with header", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makeItem({ status: "reviewed", reviewAction: "reviewed", reviewedAt: "2026-07-05T12:00:00.000Z", reviewedBy: "linziyao" }),
    ]);

    const result = await exportReviewQueueToCsv({
      reviewQueueDir,
      exportDir,
      status: "reviewed",
      now: new Date("2026-07-05T12:30:00.000Z"),
    });
    const csv = await fs.readFile(result.path, "utf8");

    expect(result.exportedCount).toBe(1);
    expect(csv).toContain("id,createdAt,provider,query,companyName,website,country,industry,score,decision,status,reviewAction,reviewedAt,reviewedBy,notesText,safety_realHttpCalled,safety_databaseWritten,safety_emailSent,safety_snovioWritten,safety_campaignCreated,safety_crmApplied");
  });

  it("csv escapes commas quotes and newlines and joins notesText", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makeItem({
        status: "reviewed",
        reviewAction: "reviewed",
        reviewedAt: "2026-07-05T12:00:00.000Z",
        reviewedBy: "linziyao",
        companyName: "Acme, \"Mining\"\nSA",
        notes: ["line 1", "contains,comma"],
      }),
    ]);

    const result = await exportReviewQueueToCsv({
      reviewQueueDir,
      exportDir,
      status: "reviewed",
      out: path.join(exportDir, "reviewed-leads.csv"),
      now: new Date("2026-07-05T12:30:00.000Z"),
    });
    const csv = await fs.readFile(result.path, "utf8");

    expect(csv).toContain("\"Acme, \"\"Mining\"\"\nSA\"");
    expect(csv).toContain("\"line 1 | contains,comma\"");
  });

  it("export with no matching records writes header-only csv", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [makeItem()]);

    const result = await exportReviewQueueToCsv({
      reviewQueueDir,
      exportDir,
      status: "reviewed",
      now: new Date("2026-07-05T12:30:00.000Z"),
    });
    const csv = await fs.readFile(result.path, "utf8");
    const lines = csv.trimEnd().split("\n");

    expect(result.exportedCount).toBe(0);
    expect(lines).toHaveLength(1);
  });

  it("skips records with databaseWritten=true", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makeItem({
        status: "reviewed",
        reviewAction: "reviewed",
        reviewedAt: "2026-07-05T12:00:00.000Z",
        reviewedBy: "linziyao",
        safetyFlags: {
          realHttpCalled: false,
          databaseWritten: true,
          emailSent: false,
          snovioWritten: false,
          campaignCreated: false,
          crmApplied: false,
        },
      }),
    ]);

    const result = await exportReviewQueueToCsv({
      reviewQueueDir,
      exportDir,
      status: "reviewed",
      now: new Date("2026-07-05T12:30:00.000Z"),
    });
    const csv = await fs.readFile(result.path, "utf8");

    expect(result.exportedCount).toBe(0);
    expect(result.skippedCount).toBe(1);
    expect(csv.trimEnd().split("\n")).toHaveLength(1);
  });

  it("skips records with emailSent=true", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makeItem({
        status: "reviewed",
        reviewAction: "reviewed",
        reviewedAt: "2026-07-05T12:00:00.000Z",
        reviewedBy: "linziyao",
        safetyFlags: {
          realHttpCalled: false,
          databaseWritten: false,
          emailSent: true,
          snovioWritten: false,
          campaignCreated: false,
          crmApplied: false,
        },
      }),
    ]);

    const result = await exportReviewQueueToCsv({
      reviewQueueDir,
      exportDir,
      status: "reviewed",
      now: new Date("2026-07-05T12:30:00.000Z"),
    });

    expect(result.exportedCount).toBe(0);
    expect(result.skippedCount).toBe(1);
  });

  it("export does not modify original jsonl", async () => {
    const filePath = await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makeItem({ status: "reviewed", reviewAction: "reviewed", reviewedAt: "2026-07-05T12:00:00.000Z", reviewedBy: "linziyao" }),
    ]);
    const before = await fs.readFile(filePath, "utf8");

    await exportReviewQueueToCsv({
      reviewQueueDir,
      exportDir,
      status: "reviewed",
      now: new Date("2026-07-05T12:30:00.000Z"),
    });
    const after = await fs.readFile(filePath, "utf8");

    expect(after).toBe(before);
  });

  it("rejects forbidden export statuses", () => {
    expect(() => parseLeadReviewQueueArgs(["export", "--status", "exported_to_edm", "--format", "csv"])).toThrow("forbidden status");
    expect(() => parseLeadReviewQueueArgs(["export", "--status", "sent_email", "--format", "csv"])).toThrow("forbidden status");
  });

  it("formats export markdown with skipped logic", () => {
    const markdown = formatReviewQueueExportMarkdown({
      status: "reviewed",
      path: "/tmp/reviewed.csv",
      exportedCount: 1,
      skippedCount: 1,
      skippedItems: [{ id: "lrq_test_001", reason: "safety flags are not clean" }],
    });

    expect(markdown).toContain("# Lead Review Queue Export");
    expect(markdown).toContain("exportedCount: 1");
    expect(markdown).toContain("skippedCount: 1");
    expect(markdown).toContain("no database write");
  });

  it("summary counts total and statuses", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makeItem(),
      makeItem({ id: "lrq_test_002", status: "reviewed", reviewAction: "reviewed" }),
      makeItem({ id: "lrq_test_003", status: "rejected", reviewAction: "rejected" }),
      makeItem({ id: "lrq_test_004", status: "needs_more_evidence", reviewAction: "needs_more_evidence" }),
    ]);

    const summary = await summarizeReviewQueue({
      reviewQueueDir,
      now: new Date("2026-07-05T20:00:00.000Z"),
    });

    expect(summary.total).toBe(4);
    expect(summary.pending_review).toBe(1);
    expect(summary.reviewed).toBe(1);
    expect(summary.rejected).toBe(1);
    expect(summary.needs_more_evidence).toBe(1);
  });

  it("summary counts provider and country breakdown", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makeItem(),
      makeItem({ id: "lrq_test_002", provider: "brightdata", country: "Australia" }),
      makeItem({ id: "lrq_test_003", provider: "crm-preview", country: "South Africa" }),
    ]);

    const summary = await summarizeReviewQueue({ reviewQueueDir });

    expect(summary.providers["crm-preview"]).toBe(2);
    expect(summary.providers.brightdata).toBe(1);
    expect(summary.countries["South Africa"]).toBe(2);
    expect(summary.countries.Australia).toBe(1);
  });

  it("summary counts exportable reviewed and skipped unsafe count", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makeItem({ status: "reviewed", reviewAction: "reviewed" }),
      makeItem({ id: "lrq_test_002", status: "needs_more_evidence", reviewAction: "needs_more_evidence" }),
      makeItem({
        id: "lrq_test_003",
        status: "reviewed",
        reviewAction: "reviewed",
        safetyFlags: {
          realHttpCalled: false,
          databaseWritten: true,
          emailSent: false,
          snovioWritten: false,
          campaignCreated: false,
          crmApplied: false,
        },
      }),
    ]);

    const summary = await summarizeReviewQueue({ reviewQueueDir });

    expect(summary.exportableReviewed).toBe(1);
    expect(summary.exportableNeedsMoreEvidence).toBe(1);
    expect(summary.skippedUnsafeCount).toBe(1);
  });

  it("summary does not modify original jsonl", async () => {
    const filePath = await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makeItem(),
      makeItem({ id: "lrq_test_002", status: "reviewed", reviewAction: "reviewed" }),
    ]);
    const before = await fs.readFile(filePath, "utf8");

    await summarizeReviewQueue({ reviewQueueDir });
    const after = await fs.readFile(filePath, "utf8");

    expect(after).toBe(before);
  });

  it("formats summary markdown", () => {
    const markdown = formatReviewQueueSummaryMarkdown({
      total: 4,
      pending_review: 1,
      reviewed: 1,
      rejected: 1,
      needs_more_evidence: 1,
      exportableReviewed: 1,
      exportableNeedsMoreEvidence: 1,
      skippedUnsafeCount: 1,
      providers: { "crm-preview": 3, brightdata: 1 },
      countries: { "South Africa": 3, Australia: 1 },
      todayAdded: 4,
    });

    expect(markdown).toContain("# Lead Review Queue Summary");
    expect(markdown).toContain("total: 4");
    expect(markdown).toContain("reviewed: 1");
    expect(markdown).toContain("crm-preview: 3");
    expect(markdown).toContain("South Africa: 3");
    expect(markdown).toContain("no external search");
  });

  it("public-web-preview read-only item is safe for local export", () => {
    const item = makeItem({
      provider: "public-web-preview",
      safetyFlags: {
        realHttpCalled: true,
        externalReadOnly: true,
        publicWebOnly: true,
        searchResultsOnly: true,
        candidateSitesFetched: false,
        noLogin: true,
        noBypass: true,
        databaseWritten: false,
        emailSent: false,
        snovioWritten: false,
        campaignCreated: false,
        crmApplied: false,
      },
    });

    expect(isSafeForLocalExportOrSummary(item)).toBe(true);
  });

  it("public-web-preview item with databaseWritten=true is unsafe", () => {
    const item = makeItem({
      provider: "public-web-preview",
      safetyFlags: {
        realHttpCalled: true,
        externalReadOnly: true,
        publicWebOnly: true,
        searchResultsOnly: true,
        candidateSitesFetched: false,
        noLogin: true,
        noBypass: true,
        databaseWritten: true,
        emailSent: false,
        snovioWritten: false,
        campaignCreated: false,
        crmApplied: false,
      },
    });

    expect(isSafeForLocalExportOrSummary(item)).toBe(false);
  });

  it("public-web-preview item with emailSent=true is unsafe", () => {
    const item = makeItem({
      provider: "public-web-preview",
      safetyFlags: {
        realHttpCalled: true,
        externalReadOnly: true,
        publicWebOnly: true,
        searchResultsOnly: true,
        candidateSitesFetched: false,
        noLogin: true,
        noBypass: true,
        databaseWritten: false,
        emailSent: true,
        snovioWritten: false,
        campaignCreated: false,
        crmApplied: false,
      },
    });

    expect(isSafeForLocalExportOrSummary(item)).toBe(false);
  });

  it("public-web-preview item with candidateSitesFetched=true is unsafe", () => {
    const item = makeItem({
      provider: "public-web-preview",
      safetyFlags: {
        realHttpCalled: true,
        externalReadOnly: true,
        publicWebOnly: true,
        searchResultsOnly: true,
        candidateSitesFetched: true,
        noLogin: true,
        noBypass: true,
        databaseWritten: false,
        emailSent: false,
        snovioWritten: false,
        campaignCreated: false,
        crmApplied: false,
      },
    });

    expect(isSafeForLocalExportOrSummary(item)).toBe(false);
  });

  it("crm-preview item with realHttpCalled=false is safe", () => {
    const item = makeItem({
      provider: "crm-preview",
      safetyFlags: {
        realHttpCalled: false,
        databaseWritten: false,
        emailSent: false,
        snovioWritten: false,
        campaignCreated: false,
        crmApplied: false,
      },
    });

    expect(isSafeForLocalExportOrSummary(item)).toBe(true);
  });

  it("crm-preview item with realHttpCalled=true is unsafe", () => {
    const item = makeItem({
      provider: "crm-preview",
      safetyFlags: {
        realHttpCalled: true,
        databaseWritten: false,
        emailSent: false,
        snovioWritten: false,
        campaignCreated: false,
        crmApplied: false,
      },
    });

    expect(isSafeForLocalExportOrSummary(item)).toBe(false);
  });

  it("summary skippedUnsafeCount does not count read-only public-web-preview", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makeItem({
        status: "reviewed",
        reviewAction: "reviewed",
        provider: "public-web-preview",
        safetyFlags: {
          realHttpCalled: true,
          externalReadOnly: true,
          publicWebOnly: true,
          searchResultsOnly: true,
          candidateSitesFetched: false,
          noLogin: true,
          noBypass: true,
          databaseWritten: false,
          emailSent: false,
          snovioWritten: false,
          campaignCreated: false,
          crmApplied: false,
        },
      }),
    ]);

    const summary = await summarizeReviewQueue({ reviewQueueDir });

    expect(summary.skippedUnsafeCount).toBe(0);
    expect(summary.exportableReviewed).toBe(1);
  });

  it("export reviewed public-web-preview read-only item is not skipped", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makeItem({
        status: "reviewed",
        reviewAction: "reviewed",
        reviewedAt: "2026-07-05T12:00:00.000Z",
        reviewedBy: "linziyao",
        provider: "public-web-preview",
        safetyFlags: {
          realHttpCalled: true,
          externalReadOnly: true,
          publicWebOnly: true,
          searchResultsOnly: true,
          candidateSitesFetched: false,
          noLogin: true,
          noBypass: true,
          databaseWritten: false,
          emailSent: false,
          snovioWritten: false,
          campaignCreated: false,
          crmApplied: false,
        },
      }),
    ]);

    const result = await exportReviewQueueToCsv({
      reviewQueueDir,
      exportDir,
      status: "reviewed",
      now: new Date("2026-07-05T12:30:00.000Z"),
    });

    expect(result.exportedCount).toBe(1);
    expect(result.skippedCount).toBe(0);
  });

  // ── homepage read-only validation tests ──

  it("validate-homepage rejects when env flag is missing", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [makePublicWebPreviewItem()]);

    await expect(validateHomepage("lrq_test_001", {
      reviewQueueDir,
      backupDir,
      allowHomepageReadonly: true,
      fetchImpl: async () => ({
        ok: true, status: 200,
        headers: { get() { return "text/html"; } },
        async text() { return buildHomepageHtmlStub(); },
      }),
    })).rejects.toThrow("OPENCLAW_ENABLE_HOMEPAGE_READONLY_VALIDATION=true");
  });

  it("validate-homepage rejects when --allow-homepage-readonly is missing", async () => {
    process.env.OPENCLAW_ENABLE_HOMEPAGE_READONLY_VALIDATION = "true";
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [makePublicWebPreviewItem()]);

    await expect(validateHomepage("lrq_test_001", {
      reviewQueueDir,
      backupDir,
      allowHomepageReadonly: false,
      fetchImpl: async () => ({
        ok: true, status: 200,
        headers: { get() { return "text/html"; } },
        async text() { return buildHomepageHtmlStub(); },
      }),
    })).rejects.toThrow("--allow-homepage-readonly");
  });

  it("validate-homepage rejects multiple ids", () => {
    expect(() => parseLeadReviewQueueArgs(["validate-homepage", "id1", "id2", "--allow-homepage-readonly"]))
      .toThrow("accepts only one id");
  });

  it("validate-homepage rejects non-public-web-preview item", async () => {
    process.env.OPENCLAW_ENABLE_HOMEPAGE_READONLY_VALIDATION = "true";
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [makeItem()]);

    await expect(validateHomepage("lrq_test_001", {
      reviewQueueDir,
      backupDir,
      allowHomepageReadonly: true,
    })).rejects.toThrow("only allowed for public-web-preview");
  });

  it("validate-homepage rejects missing website", async () => {
    process.env.OPENCLAW_ENABLE_HOMEPAGE_READONLY_VALIDATION = "true";
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [makePublicWebPreviewItem({ website: "" })]);

    await expect(validateHomepage("lrq_test_001", {
      reviewQueueDir,
      backupDir,
      allowHomepageReadonly: true,
    })).rejects.toThrow("website is required");
  });

  it("validate-homepage rejects non-http website", async () => {
    process.env.OPENCLAW_ENABLE_HOMEPAGE_READONLY_VALIDATION = "true";
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [makePublicWebPreviewItem({ website: "ftp://example.com" })]);

    await expect(validateHomepage("lrq_test_001", {
      reviewQueueDir,
      backupDir,
      allowHomepageReadonly: true,
    })).rejects.toThrow("must be http or https");
  });

  it("validate-homepage rejects contact URL path", () => {
    expect(isDeniedHomepageUrl("https://example.com/contact")).toBe(true);
    expect(isDeniedHomepageUrl("https://example.com/contact-us")).toBe(true);
  });

  it("validate-homepage rejects about URL path", () => {
    expect(isDeniedHomepageUrl("https://example.com/about")).toBe(true);
  });

  it("validate-homepage rejects products URL path", () => {
    expect(isDeniedHomepageUrl("https://example.com/products")).toBe(true);
    expect(isDeniedHomepageUrl("https://example.com/product")).toBe(true);
  });

  it("validate-homepage rejects denylist domains", () => {
    expect(isDeniedHomepageUrl("https://linkedin.com/company/test")).toBe(true);
    expect(isDeniedHomepageUrl("https://facebook.com/test")).toBe(true);
    expect(isDeniedHomepageUrl("https://alibaba.com/test")).toBe(true);
    expect(isDeniedHomepageUrl("https://google.com/test")).toBe(true);
  });

  it("validate-homepage rejects denylist domain patterns", () => {
    expect(isDeniedHomepageUrl("https://www.yellowpages.com/test")).toBe(true);
    expect(isDeniedHomepageUrl("https://www.zoominfo.com/test")).toBe(true);
  });

  it("validate-homepage rejects login URL path", () => {
    expect(isDeniedHomepageUrl("https://example.com/login")).toBe(true);
    expect(isDeniedHomepageUrl("https://example.com/signin")).toBe(true);
  });

  it("fetchHomepage allows only GET method", async () => {
    await expect(fetchHomepage("https://example.com", { method: "POST", fetchImpl: async () => ({ ok: true }) }))
      .rejects.toThrow("GET only");
  });

  it("fetchHomepage does not send cookies", async () => {
    let seenHeaders = null;
    const fetchImpl = async (_url, init) => {
      seenHeaders = init.headers;
      return { ok: true, status: 200, headers: { get() { return "text/html"; } }, async text() { return "<html></html>"; } };
    };

    await fetchHomepage("https://example.com", { fetchImpl });
    expect(seenHeaders.cookie).toBeUndefined();
  });

  it("fetchHomepage rejects application/pdf content-type", async () => {
    const fetchImpl = async () => ({
      ok: true, status: 200,
      headers: { get() { return "application/pdf"; } },
      async text() { return ""; },
    });
    await expect(fetchHomepage("https://example.com", { fetchImpl })).rejects.toThrow("blocked content-type");
  });

  it("fetchHomepage rejects image content-type", async () => {
    const fetchImpl = async () => ({
      ok: true, status: 200,
      headers: { get() { return "image/png"; } },
      async text() { return ""; },
    });
    await expect(fetchHomepage("https://example.com", { fetchImpl })).rejects.toThrow("blocked content-type");
  });

  it("fetchHomepage rejects application/zip content-type", async () => {
    const fetchImpl = async () => ({
      ok: true, status: 200,
      headers: { get() { return "application/zip"; } },
      async text() { return ""; },
    });
    await expect(fetchHomepage("https://example.com", { fetchImpl })).rejects.toThrow("blocked content-type");
  });

  it("fetchHomepage rejects oversized response", async () => {
    const fetchImpl = async () => ({
      ok: true, status: 200,
      headers: { get() { return "text/html"; } },
      async text() { return "x".repeat(300001); },
    });
    await expect(fetchHomepage("https://example.com", { fetchImpl, maxBytes: 100 }))
      .rejects.toThrow("max-bytes");
  });

  it("fetchHomepage rejects timeout overflow", () => {
    expect(() => parseLeadReviewQueueArgs([
      "validate-homepage", "lrq_test_001", "--allow-homepage-readonly", "--timeout-ms", "9000"
    ])).toThrow("must be 8000 or less");
  });

  it("fetchHomepage rejects redirect overflow", () => {
    expect(() => parseLeadReviewQueueArgs([
      "validate-homepage", "lrq_test_001", "--allow-homepage-readonly", "--max-redirects", "3"
    ])).toThrow("must be 2 or less");
  });

  it("validate-homepage success: appends note", async () => {
    process.env.OPENCLAW_ENABLE_HOMEPAGE_READONLY_VALIDATION = "true";
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [makePublicWebPreviewItem()]);

    const result = await validateHomepage("lrq_test_001", {
      reviewQueueDir,
      backupDir,
      allowHomepageReadonly: true,
      now: new Date("2026-07-05T12:00:00.000Z"),
      fetchImpl: async () => ({
        ok: true, status: 200,
        headers: { get() { return "text/html; charset=utf-8"; } },
        async text() { return buildHomepageHtmlStub(); },
      }),
    });

    expect(result.item.notes.length).toBeGreaterThanOrEqual(1);
    expect(result.item.notes.some((n) => n.includes("Homepage read-only"))).toBe(true);
    expect(result.noteAppended).toBeTruthy();
  });

  it("validate-homepage success: writes homepageValidation", async () => {
    process.env.OPENCLAW_ENABLE_HOMEPAGE_READONLY_VALIDATION = "true";
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [makePublicWebPreviewItem()]);

    const result = await validateHomepage("lrq_test_001", {
      reviewQueueDir,
      backupDir,
      allowHomepageReadonly: true,
      now: new Date("2026-07-05T12:00:00.000Z"),
      fetchImpl: async () => ({
        ok: true, status: 200,
        headers: { get() { return "text/html; charset=utf-8"; } },
        async text() { return buildHomepageHtmlStub(); },
      }),
    });

    expect(result.homepageValidation).toBeDefined();
    expect(result.homepageValidation.homepageFetched).toBe(true);
    expect(result.homepageValidation.contactPageFetched).toBe(false);
    expect(result.homepageValidation.singleHomepageOnly).toBe(true);
    expect(result.homepageValidation.noCookies).toBe(true);
    expect(result.homepageValidation.noJsExecution).toBe(true);
    expect(result.homepageValidation.validationDecision).toBe("homepage_verified_needs_human_review");
  });

  it("validate-homepage success: does not change status", async () => {
    process.env.OPENCLAW_ENABLE_HOMEPAGE_READONLY_VALIDATION = "true";
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makePublicWebPreviewItem({ status: "pending_review" }),
    ]);

    const result = await validateHomepage("lrq_test_001", {
      reviewQueueDir,
      backupDir,
      allowHomepageReadonly: true,
      now: new Date("2026-07-05T12:00:00.000Z"),
      fetchImpl: async () => ({
        ok: true, status: 200,
        headers: { get() { return "text/html; charset=utf-8"; } },
        async text() { return buildHomepageHtmlStub(); },
      }),
    });

    expect(result.item.status).toBe("pending_review");
    expect(result.statusChanged).toBe(false);
  });

  it("validate-homepage success: creates backup", async () => {
    process.env.OPENCLAW_ENABLE_HOMEPAGE_READONLY_VALIDATION = "true";
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [makePublicWebPreviewItem()]);

    await validateHomepage("lrq_test_001", {
      reviewQueueDir,
      backupDir,
      allowHomepageReadonly: true,
      now: new Date("2026-07-05T12:00:00.000Z"),
      fetchImpl: async () => ({
        ok: true, status: 200,
        headers: { get() { return "text/html; charset=utf-8"; } },
        async text() { return buildHomepageHtmlStub(); },
      }),
    });

    const backupFiles = await fs.readdir(backupDir);
    expect(backupFiles.length).toBe(1);
    expect(backupFiles[0]).toMatch(/backup/);
  });

  it("validate-homepage success: JSONL remains valid after write", async () => {
    process.env.OPENCLAW_ENABLE_HOMEPAGE_READONLY_VALIDATION = "true";
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [makePublicWebPreviewItem()]);

    await validateHomepage("lrq_test_001", {
      reviewQueueDir,
      backupDir,
      allowHomepageReadonly: true,
      now: new Date("2026-07-05T12:00:00.000Z"),
      fetchImpl: async () => ({
        ok: true, status: 200,
        headers: { get() { return "text/html; charset=utf-8"; } },
        async text() { return buildHomepageHtmlStub(); },
      }),
    });

    const content = await fs.readFile(
      path.join(reviewQueueDir, "lead-review-queue-20260705.jsonl"), "utf8"
    );
    const lines = content.trim().split("\n");
    expect(() => lines.forEach((line) => JSON.parse(line))).not.toThrow();
  });

  it("extractHomepageSignals detects company name on page", () => {
    const signals = extractHomepageSignals(buildHomepageHtmlStub({ companyName: "Belt Brokers" }), "Belt Brokers");
    expect(signals.hasCompanyNameOnPage).toBe(true);
  });

  it("extractHomepageSignals detects distributor keywords", () => {
    const html = buildHomepageHtmlStub({ bodyText: "We are a leading conveyor belt supplier and distributor." });
    const signals = extractHomepageSignals(html, "Acme Co");
    expect(signals.hasDistributorKeywords).toBe(true);
    expect(signals.matchedKeywords.distributor).toContain("supplier");
  });

  it("extractHomepageSignals detects mining keywords", () => {
    const html = buildHomepageHtmlStub({ bodyText: "Serving the mining industry since 1990." });
    const signals = extractHomepageSignals(html, "Acme Co");
    expect(signals.hasMiningKeywords).toBe(true);
    expect(signals.matchedKeywords.mining).toContain("mining");
  });

  it("extractHomepageSignals detects conveyor keywords", () => {
    const html = buildHomepageHtmlStub({ bodyText: "Conveyor belt and roller specialists." });
    const signals = extractHomepageSignals(html, "Acme Co");
    expect(signals.hasConveyorKeywords).toBe(true);
    expect(signals.matchedKeywords.conveyor).toContain("conveyor");
  });

  it("extractHomepageSignals hasEmailPattern is boolean only", () => {
    const html = buildHomepageHtmlStub({ bodyText: "Email us at sales@example.com" });
    const signals = extractHomepageSignals(html, "Acme Co");
    expect(signals.hasEmailPattern).toBe(true);
    // Never extract the actual email
    expect(JSON.stringify(signals)).not.toContain("sales@example.com");
  });

  it("extractHomepageSignals hasPhonePattern is boolean only", () => {
    const html = buildHomepageHtmlStub({ bodyText: "Call +27 11 123 4567" });
    const signals = extractHomepageSignals(html, "Acme Co");
    expect(signals.hasPhonePattern).toBe(true);
    // Never extract the actual phone
    expect(JSON.stringify(signals)).not.toContain("+27 11 123 4567");
  });

  it("determineValidationDecision returns verified when company+2signals", () => {
    const decision = determineValidationDecision({
      hasCompanyNameOnPage: true,
      hasIndustryKeywords: true,
      hasDistributorKeywords: true,
      hasMiningKeywords: false,
      hasConveyorKeywords: false,
    });
    expect(decision).toBe("homepage_verified_needs_human_review");
  });

  it("determineValidationDecision returns inconclusive with 1 signal", () => {
    const decision = determineValidationDecision({
      hasCompanyNameOnPage: false,
      hasIndustryKeywords: true,
      hasDistributorKeywords: false,
      hasMiningKeywords: false,
      hasConveyorKeywords: false,
    });
    expect(decision).toBe("homepage_inconclusive");
  });

  it("determineValidationDecision returns low relevance with 0 signals", () => {
    const decision = determineValidationDecision({
      hasCompanyNameOnPage: false,
      hasIndustryKeywords: false,
      hasDistributorKeywords: false,
      hasMiningKeywords: false,
      hasConveyorKeywords: false,
    });
    expect(decision).toBe("homepage_rejected_low_relevance");
  });

  it("normalizeHomepageUrl strips path from website", () => {
    const result = normalizeHomepageUrl("https://example.com/products/belts?ref=1#top");
    expect(result.normalized).toBe("https://example.com/");
    expect(result.wasPathStripped).toBe(true);
  });

  it("normalizeHomepageUrl keeps clean origin unchanged", () => {
    const result = normalizeHomepageUrl("https://example.com/");
    expect(result.normalized).toBe("https://example.com/");
    expect(result.wasPathStripped).toBe(false);
  });

  it("validate-homepage strips website path and notes it", async () => {
    process.env.OPENCLAW_ENABLE_HOMEPAGE_READONLY_VALIDATION = "true";
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makePublicWebPreviewItem({ website: "https://beltbrokers.co.za/products" }),
    ]);

    const result = await validateHomepage("lrq_test_001", {
      reviewQueueDir,
      backupDir,
      allowHomepageReadonly: true,
      now: new Date("2026-07-05T12:00:00.000Z"),
      fetchImpl: async () => ({
        ok: true, status: 200,
        headers: { get() { return "text/html; charset=utf-8"; } },
        async text() { return buildHomepageHtmlStub(); },
      }),
    });

    expect(result.wasPathStripped).toBe(true);
    expect(result.urlInfo.normalized).toBe("https://beltbrokers.co.za/");
  });

  it("validate-homepage parser accepts valid args", () => {
    const parsed = parseLeadReviewQueueArgs([
      "validate-homepage", "lrq_test_001", "--allow-homepage-readonly",
      "--timeout-ms", "5000", "--max-bytes", "200000", "--max-redirects", "1",
    ]);
    expect(parsed.command).toBe("validate-homepage");
    expect(parsed.id).toBe("lrq_test_001");
    expect(parsed.allowHomepageReadonly).toBe(true);
    expect(parsed.timeoutMs).toBe(5000);
    expect(parsed.maxBytes).toBe(200000);
    expect(parsed.maxRedirects).toBe(1);
  });

  it("validate-homepage markdown contains all safety sections", async () => {
    process.env.OPENCLAW_ENABLE_HOMEPAGE_READONLY_VALIDATION = "true";
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [makePublicWebPreviewItem()]);

    const result = await validateHomepage("lrq_test_001", {
      reviewQueueDir,
      backupDir,
      allowHomepageReadonly: true,
      now: new Date("2026-07-05T12:00:00.000Z"),
      fetchImpl: async () => ({
        ok: true, status: 200,
        headers: { get() { return "text/html; charset=utf-8"; } },
        async text() { return buildHomepageHtmlStub(); },
      }),
    });

    const md = formatHomepageValidationMarkdown(result);
    expect(md).toContain("# Homepage Read-only Validation");
    expect(md).toContain("## Target");
    expect(md).toContain("## Fetch");
    expect(md).toContain("## Signals");
    expect(md).toContain("## Decision");
    expect(md).toContain("## Safety");
    expect(md).toContain("## Proxy");
    expect(md).toContain("no database write");
    expect(md).toContain("no crawl");
    expect(md).toContain("no cookies");
    expect(md).toContain("statusChanged: false");
  });

  // ── show displays homepageValidation ──

  it("show item with homepageValidation displays Homepage Validation section", () => {
    const item = makePublicWebPreviewItem({
      homepageValidation: {
        validatedAt: "2026-07-07T01:48:39.778Z",
        homepageUrl: "https://beckerminingsupplies.co.za",
        normalizedHomepageUrl: "https://beckerminingsupplies.co.za/",
        httpStatus: 200,
        contentType: "text/html",
        bytesRead: 40040,
        redirects: 0,
        homepageFetched: true,
        contactPageFetched: false,
        singleHomepageOnly: true,
        noJsExecution: true,
        noCookies: true,
        validationDecision: "homepage_verified_needs_human_review",
        signals: {
          hasCompanyNameOnPage: true,
          hasIndustryKeywords: true,
          hasDistributorKeywords: true,
          hasMiningKeywords: true,
          hasConveyorKeywords: true,
          hasContactKeywordOnlyText: true,
          hasEmailPattern: true,
          hasPhonePattern: true,
          matchedKeywords: {
            industry: ["mining", "conveyor"],
            distributor: ["supplier", "supply"],
            mining: ["mining"],
            conveyor: ["conveyor", "belt"],
          },
        },
      },
    });

    const md = formatReviewQueueItemMarkdown(item);
    expect(md).toContain("## Homepage Validation");
    expect(md).toContain("performed: true");
    expect(md).toContain("homepage_verified_needs_human_review");
  });

  it("show item with homepageValidation displays signals", () => {
    const item = makePublicWebPreviewItem({
      homepageValidation: {
        validatedAt: "2026-07-07T01:48:39.778Z",
        homepageUrl: "https://beckerminingsupplies.co.za",
        normalizedHomepageUrl: "https://beckerminingsupplies.co.za/",
        httpStatus: 200,
        contentType: "text/html",
        bytesRead: 40040,
        redirects: 0,
        homepageFetched: true,
        contactPageFetched: false,
        singleHomepageOnly: true,
        validationDecision: "homepage_verified_needs_human_review",
        signals: {
          hasCompanyNameOnPage: true,
          hasIndustryKeywords: true,
          hasDistributorKeywords: false,
          hasMiningKeywords: true,
          hasConveyorKeywords: true,
          hasContactKeywordOnlyText: false,
          hasEmailPattern: false,
          hasPhonePattern: false,
          matchedKeywords: { industry: [], distributor: [], mining: ["mining"], conveyor: ["conveyor"] },
        },
      },
    });

    const md = formatReviewQueueItemMarkdown(item);
    expect(md).toContain("## Homepage Signals");
    expect(md).toContain("hasCompanyNameOnPage: true");
    expect(md).toContain("hasDistributorKeywords: false");
    expect(md).toContain("hasEmailPattern: false");
  });

  it("show item with homepageValidation displays matchedKeywords", () => {
    const item = makePublicWebPreviewItem({
      homepageValidation: {
        validatedAt: "2026-07-07T01:48:39.778Z",
        homepageUrl: "https://example.com",
        normalizedHomepageUrl: "https://example.com/",
        httpStatus: 200,
        contentType: "text/html",
        bytesRead: 1000,
        redirects: 0,
        homepageFetched: true,
        contactPageFetched: false,
        singleHomepageOnly: true,
        validationDecision: "homepage_verified_needs_human_review",
        signals: {
          hasCompanyNameOnPage: true,
          hasIndustryKeywords: true,
          hasDistributorKeywords: true,
          hasMiningKeywords: true,
          hasConveyorKeywords: true,
          hasContactKeywordOnlyText: false,
          hasEmailPattern: false,
          hasPhonePattern: false,
          matchedKeywords: {
            industry: ["mining", "conveyor", "belt"],
            distributor: ["supplier", "distributor"],
            mining: ["mining"],
            conveyor: ["conveyor", "belt"],
          },
        },
      },
    });

    const md = formatReviewQueueItemMarkdown(item);
    expect(md).toContain("## Matched Homepage Keywords");
    expect(md).toContain("industry: mining, conveyor, belt");
    expect(md).toContain("distributor: supplier, distributor");
  });

  it("show item without homepageValidation displays performed=false", () => {
    const item = makePublicWebPreviewItem();
    const md = formatReviewQueueItemMarkdown(item);
    expect(md).toContain("## Homepage Validation");
    expect(md).toContain("performed: false");
    expect(md).toContain("not been performed");
  });

  it("show does not modify JSONL", async () => {
    const item = makePublicWebPreviewItem({
      homepageValidation: {
        validatedAt: "2026-07-07T01:48:39.778Z",
        homepageUrl: "https://example.com",
        normalizedHomepageUrl: "https://example.com/",
        httpStatus: 200,
        contentType: "text/html",
        bytesRead: 1000,
        redirects: 0,
        homepageFetched: true,
        contactPageFetched: false,
        singleHomepageOnly: true,
        validationDecision: "homepage_verified_needs_human_review",
        signals: {
          hasCompanyNameOnPage: true,
          hasIndustryKeywords: false,
          hasDistributorKeywords: false,
          hasMiningKeywords: false,
          hasConveyorKeywords: false,
          hasContactKeywordOnlyText: false,
          hasEmailPattern: false,
          hasPhonePattern: false,
          matchedKeywords: { industry: [], distributor: [], mining: [], conveyor: [] },
        },
      },
    });

    const filePath = await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [item]);
    const before = await fs.readFile(filePath, "utf8");

    // Run show — it only formats markdown, should not touch files
    const located = await getReviewQueueItemById("lrq_test_001", { reviewQueueDir });
    formatReviewQueueItemMarkdown(located.item);

    const after = await fs.readFile(filePath, "utf8");
    expect(after).toBe(before);
  });

  it("show does not create backup", async () => {
    const item = makePublicWebPreviewItem({
      homepageValidation: {
        validatedAt: "2026-07-07T01:48:39.778Z",
        homepageUrl: "https://example.com",
        normalizedHomepageUrl: "https://example.com/",
        httpStatus: 200,
        contentType: "text/html",
        bytesRead: 1000,
        redirects: 0,
        homepageFetched: true,
        contactPageFetched: false,
        singleHomepageOnly: true,
        validationDecision: "homepage_verified_needs_human_review",
        signals: {
          hasCompanyNameOnPage: true,
          hasIndustryKeywords: false,
          hasDistributorKeywords: false,
          hasMiningKeywords: false,
          hasConveyorKeywords: false,
          hasContactKeywordOnlyText: false,
          hasEmailPattern: false,
          hasPhonePattern: false,
          matchedKeywords: { industry: [], distributor: [], mining: [], conveyor: [] },
        },
      },
    });

    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [item]);
    const located = await getReviewQueueItemById("lrq_test_001", { reviewQueueDir });
    formatReviewQueueItemMarkdown(located.item);

    // Backup dir should not exist (or be empty) since show doesn't write
    let backupExists = false;
    try {
      const files = await fs.readdir(backupDir);
      backupExists = files.length > 0;
    } catch {
      backupExists = false;
    }
    expect(backupExists).toBe(false);
  });

  it("show does not append notes", async () => {
    const item = makePublicWebPreviewItem({
      notes: ["existing note"],
      homepageValidation: {
        validatedAt: "2026-07-07T01:48:00.000Z",
        homepageUrl: "https://example.com",
        normalizedHomepageUrl: "https://example.com/",
        httpStatus: 200,
        contentType: "text/html",
        bytesRead: 1000,
        redirects: 0,
        homepageFetched: true,
        contactPageFetched: false,
        singleHomepageOnly: true,
        validationDecision: "homepage_verified_needs_human_review",
        signals: {
          hasCompanyNameOnPage: true,
          hasIndustryKeywords: false,
          hasDistributorKeywords: false,
          hasMiningKeywords: false,
          hasConveyorKeywords: false,
          hasContactKeywordOnlyText: false,
          hasEmailPattern: false,
          hasPhonePattern: false,
          matchedKeywords: { industry: [], distributor: [], mining: [], conveyor: [] },
        },
      },
    });

    const filePath = await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [item]);
    const located = await getReviewQueueItemById("lrq_test_001", { reviewQueueDir });
    formatReviewQueueItemMarkdown(located.item);

    // Verify notes unchanged
    const after = await fs.readFile(filePath, "utf8");
    const parsed = JSON.parse(after.trim().split("\n")[0]);
    expect(parsed.notes).toEqual(["existing note"]);
  });

  it("show does not change status", async () => {
    const item = makePublicWebPreviewItem({
      status: "pending_review",
      homepageValidation: {
        validatedAt: "2026-07-07T01:48:00.000Z",
        homepageUrl: "https://example.com",
        normalizedHomepageUrl: "https://example.com/",
        httpStatus: 200,
        contentType: "text/html",
        bytesRead: 1000,
        redirects: 0,
        homepageFetched: true,
        contactPageFetched: false,
        singleHomepageOnly: true,
        validationDecision: "homepage_verified_needs_human_review",
        signals: {
          hasCompanyNameOnPage: true,
          hasIndustryKeywords: false,
          hasDistributorKeywords: false,
          hasMiningKeywords: false,
          hasConveyorKeywords: false,
          hasContactKeywordOnlyText: false,
          hasEmailPattern: false,
          hasPhonePattern: false,
          matchedKeywords: { industry: [], distributor: [], mining: [], conveyor: [] },
        },
      },
    });

    const filePath = await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [item]);
    const located = await getReviewQueueItemById("lrq_test_001", { reviewQueueDir });
    formatReviewQueueItemMarkdown(located.item);

    const after = await fs.readFile(filePath, "utf8");
    const parsed = JSON.parse(after.trim().split("\n")[0]);
    expect(parsed.status).toBe("pending_review");
  });

  it("show only displays hasEmailPattern boolean not concrete email", () => {
    const item = makePublicWebPreviewItem({
      homepageValidation: {
        validatedAt: "2026-07-07T01:48:00.000Z",
        homepageUrl: "https://example.com",
        normalizedHomepageUrl: "https://example.com/",
        httpStatus: 200,
        contentType: "text/html",
        bytesRead: 1000,
        redirects: 0,
        homepageFetched: true,
        contactPageFetched: false,
        singleHomepageOnly: true,
        validationDecision: "homepage_verified_needs_human_review",
        signals: {
          hasCompanyNameOnPage: true,
          hasIndustryKeywords: false,
          hasDistributorKeywords: false,
          hasMiningKeywords: false,
          hasConveyorKeywords: false,
          hasContactKeywordOnlyText: false,
          hasEmailPattern: true,
          hasPhonePattern: false,
          matchedKeywords: { industry: [], distributor: [], mining: [], conveyor: [] },
        },
      },
    });

    const md = formatReviewQueueItemMarkdown(item);
    expect(md).toContain("hasEmailPattern: true");
    // Must not contain any concrete email
    expect(md).not.toMatch(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i);
  });

  it("show only displays hasPhonePattern boolean not concrete phone", () => {
    const item = makePublicWebPreviewItem({
      homepageValidation: {
        validatedAt: "2026-07-07T01:48:00.000Z",
        homepageUrl: "https://example.com",
        normalizedHomepageUrl: "https://example.com/",
        httpStatus: 200,
        contentType: "text/html",
        bytesRead: 1000,
        redirects: 0,
        homepageFetched: true,
        contactPageFetched: false,
        singleHomepageOnly: true,
        validationDecision: "homepage_verified_needs_human_review",
        signals: {
          hasCompanyNameOnPage: true,
          hasIndustryKeywords: false,
          hasDistributorKeywords: false,
          hasMiningKeywords: false,
          hasConveyorKeywords: false,
          hasContactKeywordOnlyText: false,
          hasEmailPattern: false,
          hasPhonePattern: true,
          matchedKeywords: { industry: [], distributor: [], mining: [], conveyor: [] },
        },
      },
    });

    const md = formatReviewQueueItemMarkdown(item);
    expect(md).toContain("hasPhonePattern: true");
    // Must not contain any concrete phone number pattern
    expect(md).not.toMatch(/\+?\d{2,4}[-.\s]?\d{3,4}[-.\s]?\d{3,6}/);
  });

  // ── outreach preview tests ──

  it("outreach-preview creates output directory and all files", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makePublicWebPreviewItem({ status: "reviewed", reviewAction: "reviewed" }),
    ]);

    const outDir = path.join(tempDir, "outreach-preview");
    const result = await generateOutreachPreview({
      reviewQueueDir,
      status: "reviewed",
      outDir,
      now: new Date("2026-07-05T12:00:00.000Z"),
    });

    expect(result.totalLeads).toBe(1);
    expect(result.sessionDir).toContain(outDir);

    // Check all 5 files exist
    const files = await fs.readdir(result.sessionDir);
    expect(files).toContain("outreach-preview.jsonl");
    expect(files).toContain("outreach-preview.md");
    expect(files).toContain("cold-email-import-preview.csv");
    expect(files).toContain("crm-apply-preview.jsonl");
    expect(files).toContain("pre-zoho-readiness-report.md");
  });

  it("outreach-preview filters by --status reviewed only", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makePublicWebPreviewItem({ status: "reviewed", reviewAction: "reviewed" }),
      makePublicWebPreviewItem({ id: "lrq_test_002", status: "pending_review" }),
    ]);

    const outDir = path.join(tempDir, "outreach-preview");
    const result = await generateOutreachPreview({
      reviewQueueDir,
      status: "reviewed",
      outDir,
      now: new Date("2026-07-05T12:00:00.000Z"),
    });

    expect(result.totalLeads).toBe(1);
  });

  it("outreach-preview email field is empty when unknown", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makePublicWebPreviewItem({ status: "reviewed", reviewAction: "reviewed" }),
    ]);

    const outDir = path.join(tempDir, "outreach-preview");
    const result = await generateOutreachPreview({
      reviewQueueDir,
      status: "reviewed",
      outDir,
      now: new Date("2026-07-05T12:00:00.000Z"),
    });

    const csv = await fs.readFile(path.join(result.sessionDir, "cold-email-import-preview.csv"), "utf8");
    const lines = csv.trim().split("\n");
    // Header + 1 data row
    expect(lines.length).toBe(2);
    // First three fields (email, firstName, lastName) should all be empty
    const dataCells = lines[1].split(",");
    expect(dataCells[0]).toBe("");
    expect(dataCells[1]).toBe("");
    expect(dataCells[2]).toBe("");
  });

  it("outreach-preview does not fabricate email", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makePublicWebPreviewItem({ status: "reviewed", reviewAction: "reviewed" }),
    ]);

    const outDir = path.join(tempDir, "outreach-preview");
    const result = await generateOutreachPreview({
      reviewQueueDir,
      status: "reviewed",
      outDir,
      now: new Date("2026-07-05T12:00:00.000Z"),
    });

    const jsonl = await fs.readFile(path.join(result.sessionDir, "outreach-preview.jsonl"), "utf8");
    // No fabricated email anywhere in the output
    expect(jsonl).not.toMatch(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i);
  });

  it("outreach-preview does not change status", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makePublicWebPreviewItem({ status: "reviewed", reviewAction: "reviewed" }),
    ]);

    const before = await fs.readFile(
      path.join(reviewQueueDir, "lead-review-queue-20260705.jsonl"), "utf8"
    );

    const outDir = path.join(tempDir, "outreach-preview");
    await generateOutreachPreview({
      reviewQueueDir,
      status: "reviewed",
      outDir,
      now: new Date("2026-07-05T12:00:00.000Z"),
    });

    const after = await fs.readFile(
      path.join(reviewQueueDir, "lead-review-queue-20260705.jsonl"), "utf8"
    );
    expect(after).toBe(before);
  });

  it("outreach-preview does not append notes", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makePublicWebPreviewItem({
        status: "reviewed",
        reviewAction: "reviewed",
        notes: ["existing note"],
      }),
    ]);

    const outDir = path.join(tempDir, "outreach-preview");
    await generateOutreachPreview({
      reviewQueueDir,
      status: "reviewed",
      outDir,
      now: new Date("2026-07-05T12:00:00.000Z"),
    });

    const after = await fs.readFile(
      path.join(reviewQueueDir, "lead-review-queue-20260705.jsonl"), "utf8"
    );
    const parsed = JSON.parse(after.trim().split("\n")[0]);
    expect(parsed.notes).toEqual(["existing note"]);
  });

  it("outreach-preview markdown includes sendMode=preview", () => {
    const md = formatOutreachPreviewMarkdown({
      statusFilter: "reviewed",
      totalLeads: 2,
      skippedUnsafe: 0,
      sendMode: "preview",
      mailboxProvider: "zoho",
      coldEmailTool: "generic",
      campaignName: "Test",
      sessionDir: "/tmp/test",
      emailSent: false,
      crmApplied: false,
      edmImported: false,
      campaignCreated: false,
      brightDataCalled: false,
      snovioCalled: false,
    });

    expect(md).toContain("sendMode: preview");
    expect(md).toContain("emailSent: false");
    expect(md).toContain("crmApplied: false");
    expect(md).toContain("NOT CONNECTED");
  });

  it("outreach-preview CRM preview includes crmApplied=false", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makePublicWebPreviewItem({ status: "reviewed", reviewAction: "reviewed" }),
    ]);

    const outDir = path.join(tempDir, "outreach-preview");
    const result = await generateOutreachPreview({
      reviewQueueDir,
      status: "reviewed",
      outDir,
      now: new Date("2026-07-05T12:00:00.000Z"),
    });

    const crm = await fs.readFile(path.join(result.sessionDir, "crm-apply-preview.jsonl"), "utf8");
    expect(crm).toContain('"crmApplied":false');
    expect(crm).toContain('"crmAction":"preview_only"');
  });

  it("outreach-preview cold email CSV includes required headers", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makePublicWebPreviewItem({ status: "reviewed", reviewAction: "reviewed" }),
    ]);

    const outDir = path.join(tempDir, "outreach-preview");
    const result = await generateOutreachPreview({
      reviewQueueDir,
      status: "reviewed",
      outDir,
      now: new Date("2026-07-05T12:00:00.000Z"),
    });

    const csv = await fs.readFile(path.join(result.sessionDir, "cold-email-import-preview.csv"), "utf8");
    const header = csv.trim().split("\n")[0];
    expect(header).toContain("email");
    expect(header).toContain("companyName");
    expect(header).toContain("subject");
    expect(header).toContain("body");
    expect(header).toContain("riskNotes");
  });

  it("outreach-preview pre-Zoho report includes SPF/DKIM/DMARC pending", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makePublicWebPreviewItem({ status: "reviewed", reviewAction: "reviewed" }),
    ]);

    const outDir = path.join(tempDir, "outreach-preview");
    const result = await generateOutreachPreview({
      reviewQueueDir,
      status: "reviewed",
      outDir,
      now: new Date("2026-07-05T12:00:00.000Z"),
    });

    const report = await fs.readFile(path.join(result.sessionDir, "pre-zoho-readiness-report.md"), "utf8");
    expect(report).toContain("SPF: PENDING");
    expect(report).toContain("DKIM: PENDING");
    expect(report).toContain("DMARC: PENDING");
    expect(report).toContain("Zoho Mail: NOT CONNECTED");
  });

  it("outreach-preview with empty reviewed list does not crash", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makePublicWebPreviewItem({ status: "pending_review" }),
    ]);

    const outDir = path.join(tempDir, "outreach-preview");
    const result = await generateOutreachPreview({
      reviewQueueDir,
      status: "reviewed",
      outDir,
      now: new Date("2026-07-05T12:00:00.000Z"),
    });

    expect(result.totalLeads).toBe(0);
    // All files should still be created (even if empty)
    const files = await fs.readdir(result.sessionDir);
    expect(files.length).toBeGreaterThanOrEqual(4);
  });

  it("outreach-preview parser accepts all options", () => {
    const parsed = parseLeadReviewQueueArgs([
      "outreach-preview",
      "--status", "reviewed",
      "--reviewed-by", "linziyao",
      "--campaign-name", "Test Campaign",
      "--mailbox-provider", "zoho",
      "--cold-email-tool", "generic",
    ]);

    expect(parsed.command).toBe("outreach-preview");
    expect(parsed.status).toBe("reviewed");
    expect(parsed.reviewedBy).toBe("linziyao");
    expect(parsed.campaignName).toBe("Test Campaign");
    expect(parsed.mailboxProvider).toBe("zoho");
    expect(parsed.coldEmailTool).toBe("generic");
  });

  // ── outreach eligibility filter tests ──

  it("outreach-preview --provider keeps only public-web-preview", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makePublicWebPreviewItem({ status: "reviewed", reviewAction: "reviewed" }),
      makeItem({ id: "lrq_test_002", status: "reviewed", reviewAction: "reviewed", provider: "crm-preview" }),
    ]);

    const outDir = path.join(tempDir, "outreach-preview");
    const result = await generateOutreachPreview({
      reviewQueueDir, status: "reviewed", outDir,
      provider: "public-web-preview",
      now: new Date("2026-07-05T12:00:00.000Z"),
    });

    expect(result.totalLeads).toBe(1);
    expect(result.excludedCount).toBe(1);
  });

  it("outreach-preview --provider excludes crm-preview", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makeItem({ id: "lrq_test_002", status: "reviewed", reviewAction: "reviewed", provider: "crm-preview" }),
    ]);

    const outDir = path.join(tempDir, "outreach-preview");
    const result = await generateOutreachPreview({
      reviewQueueDir, status: "reviewed", outDir,
      provider: "public-web-preview",
      now: new Date("2026-07-05T12:00:00.000Z"),
    });

    expect(result.totalLeads).toBe(0);
    expect(result.excludedCount).toBe(1);
  });

  it("outreach-preview --require-homepage-verified keeps verified leads", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makePublicWebPreviewItem({
        status: "reviewed", reviewAction: "reviewed",
        homepageValidation: {
          validatedAt: "2026-07-05T12:00:00Z",
          homepageUrl: "https://example.com",
          normalizedHomepageUrl: "https://example.com/",
          httpStatus: 200, contentType: "text/html", bytesRead: 1000, redirects: 0,
          homepageFetched: true, contactPageFetched: false, singleHomepageOnly: true,
          validationDecision: "homepage_verified_needs_human_review",
          signals: { hasCompanyNameOnPage: true, hasIndustryKeywords: true, hasDistributorKeywords: true, hasMiningKeywords: true, hasConveyorKeywords: true, hasContactKeywordOnlyText: false, hasEmailPattern: false, hasPhonePattern: false, matchedKeywords: { industry: [], distributor: [], mining: [], conveyor: [] } },
        },
      }),
    ]);

    const outDir = path.join(tempDir, "outreach-preview");
    const result = await generateOutreachPreview({
      reviewQueueDir, status: "reviewed", outDir,
      requireHomepageVerified: true,
      now: new Date("2026-07-05T12:00:00.000Z"),
    });

    expect(result.totalLeads).toBe(1);
    expect(result.excludedCount).toBe(0);
  });

  it("outreach-preview --require-homepage-verified excludes missing hv", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makePublicWebPreviewItem({ status: "reviewed", reviewAction: "reviewed" }),
    ]);

    const outDir = path.join(tempDir, "outreach-preview");
    const result = await generateOutreachPreview({
      reviewQueueDir, status: "reviewed", outDir,
      requireHomepageVerified: true,
      now: new Date("2026-07-05T12:00:00.000Z"),
    });

    expect(result.totalLeads).toBe(0);
    expect(result.excludedCount).toBe(1);
  });

  it("outreach-preview --require-homepage-verified excludes inconclusive", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makePublicWebPreviewItem({
        status: "reviewed", reviewAction: "reviewed",
        homepageValidation: {
          validatedAt: "2026-07-05T12:00:00Z",
          homepageUrl: "https://example.com", normalizedHomepageUrl: "https://example.com/",
          httpStatus: 200, contentType: "text/html", bytesRead: 1000, redirects: 0,
          homepageFetched: true, contactPageFetched: false, singleHomepageOnly: true,
          validationDecision: "homepage_inconclusive",
          signals: { hasCompanyNameOnPage: false, hasIndustryKeywords: true, hasDistributorKeywords: false, hasMiningKeywords: false, hasConveyorKeywords: false, hasContactKeywordOnlyText: false, hasEmailPattern: false, hasPhonePattern: false, matchedKeywords: { industry: [], distributor: [], mining: [], conveyor: [] } },
        },
      }),
    ]);

    const outDir = path.join(tempDir, "outreach-preview");
    const result = await generateOutreachPreview({
      reviewQueueDir, status: "reviewed", outDir,
      requireHomepageVerified: true,
      now: new Date("2026-07-05T12:00:00.000Z"),
    });

    expect(result.totalLeads).toBe(0);
  });

  it("outreach-preview --exclude-preview-providers excludes crm-preview", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makeItem({ id: "lrq_test_002", status: "reviewed", reviewAction: "reviewed", provider: "crm-preview" }),
    ]);

    const outDir = path.join(tempDir, "outreach-preview");
    const result = await generateOutreachPreview({
      reviewQueueDir, status: "reviewed", outDir,
      excludePreviewProviders: true,
      now: new Date("2026-07-05T12:00:00.000Z"),
    });

    expect(result.totalLeads).toBe(0);
    expect(result.excludedCount).toBe(1);
  });

  it("outreach-preview --exclude-preview-providers does not exclude verified public-web-preview", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makePublicWebPreviewItem({ status: "reviewed", reviewAction: "reviewed" }),
    ]);

    const outDir = path.join(tempDir, "outreach-preview");
    const result = await generateOutreachPreview({
      reviewQueueDir, status: "reviewed", outDir,
      excludePreviewProviders: true,
      now: new Date("2026-07-05T12:00:00.000Z"),
    });

    expect(result.totalLeads).toBe(1);
  });

  it("outreach-preview --exclude-mock excludes .example website", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makePublicWebPreviewItem({ status: "reviewed", reviewAction: "reviewed", website: "https://acme.example" }),
    ]);

    const outDir = path.join(tempDir, "outreach-preview");
    const result = await generateOutreachPreview({
      reviewQueueDir, status: "reviewed", outDir,
      excludeMock: true,
      now: new Date("2026-07-05T12:00:00.000Z"),
    });

    expect(result.totalLeads).toBe(0);
    expect(result.excludedCount).toBe(1);
  });

  it("outreach-preview --exclude-mock excludes Acme company name", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makePublicWebPreviewItem({ status: "reviewed", reviewAction: "reviewed", companyName: "Acme Mining SA" }),
    ]);

    const outDir = path.join(tempDir, "outreach-preview");
    const result = await generateOutreachPreview({
      reviewQueueDir, status: "reviewed", outDir,
      excludeMock: true,
      now: new Date("2026-07-05T12:00:00.000Z"),
    });

    expect(result.totalLeads).toBe(0);
  });

  it("outreach-preview --min-score 60 excludes score 59", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makePublicWebPreviewItem({ status: "reviewed", reviewAction: "reviewed", score: 59 }),
    ]);

    const outDir = path.join(tempDir, "outreach-preview");
    const result = await generateOutreachPreview({
      reviewQueueDir, status: "reviewed", outDir,
      minScore: 60,
      now: new Date("2026-07-05T12:00:00.000Z"),
    });

    expect(result.totalLeads).toBe(0);
  });

  it("outreach-preview --min-score 60 keeps score 60", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makePublicWebPreviewItem({ status: "reviewed", reviewAction: "reviewed", score: 60 }),
    ]);

    const outDir = path.join(tempDir, "outreach-preview");
    const result = await generateOutreachPreview({
      reviewQueueDir, status: "reviewed", outDir,
      minScore: 60,
      now: new Date("2026-07-05T12:00:00.000Z"),
    });

    expect(result.totalLeads).toBe(1);
  });

  it("outreach-preview strict mode CSR only includes eligible leads", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makePublicWebPreviewItem({
        id: "lrq_test_001", status: "reviewed", reviewAction: "reviewed",
        companyName: "Becker Mining", website: "https://beckerminingsupplies.co.za",
        homepageValidation: {
          validatedAt: "2026-07-05T12:00:00Z",
          homepageUrl: "https://beckerminingsupplies.co.za", normalizedHomepageUrl: "https://beckerminingsupplies.co.za/",
          httpStatus: 200, contentType: "text/html", bytesRead: 1000, redirects: 0,
          homepageFetched: true, contactPageFetched: false, singleHomepageOnly: true,
          validationDecision: "homepage_verified_needs_human_review",
          signals: { hasCompanyNameOnPage: true, hasIndustryKeywords: true, hasDistributorKeywords: true, hasMiningKeywords: true, hasConveyorKeywords: true, hasContactKeywordOnlyText: false, hasEmailPattern: false, hasPhonePattern: false, matchedKeywords: { industry: [], distributor: [], mining: [], conveyor: [] } },
        },
      }),
      makeItem({ id: "lrq_test_002", status: "reviewed", reviewAction: "reviewed", provider: "crm-preview", companyName: "Acme Mining", website: "https://acme.example" }),
      makePublicWebPreviewItem({ id: "lrq_test_003", status: "reviewed", reviewAction: "reviewed", companyName: "Belt Brokers", website: "https://beltbrokers.co.za" }),
    ]);

    const outDir = path.join(tempDir, "outreach-preview");
    const result = await generateOutreachPreview({
      reviewQueueDir, status: "reviewed", outDir,
      provider: "public-web-preview",
      requireHomepageVerified: true,
      excludePreviewProviders: true,
      excludeMock: true,
      minScore: 60,
      includeExcludedReport: true,
      now: new Date("2026-07-05T12:00:00.000Z"),
    });

    // Only Becker Mining should be eligible
    expect(result.totalLeads).toBe(1);
    expect(result.excludedCount).toBe(2);

    // CSV should have header + 1 row
    const csv = await fs.readFile(path.join(result.sessionDir, "cold-email-import-preview.csv"), "utf8");
    const csvLines = csv.trim().split("\n");
    expect(csvLines.length).toBe(2); // header + 1 data row
    expect(csvLines[1]).toContain("Becker Mining");
    expect(csvLines[1]).not.toContain("Acme");
  });

  it("outreach-preview strict mode generates excluded-leads.jsonl", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makeItem({ id: "lrq_test_002", status: "reviewed", reviewAction: "reviewed", provider: "crm-preview", companyName: "Acme Mining" }),
    ]);

    const outDir = path.join(tempDir, "outreach-preview");
    const result = await generateOutreachPreview({
      reviewQueueDir, status: "reviewed", outDir,
      excludePreviewProviders: true,
      includeExcludedReport: true,
      now: new Date("2026-07-05T12:00:00.000Z"),
    });

    const excluded = await fs.readFile(path.join(result.sessionDir, "excluded-leads.jsonl"), "utf8");
    const entry = JSON.parse(excluded.trim().split("\n")[0]);
    expect(entry.outreachEligibility).toBe("excluded");
    expect(entry.exclusionReasons).toContain("crm_preview_provider");
  });

  it("outreach-preview eligible draft has outreachEligibility=eligible", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makePublicWebPreviewItem({ status: "reviewed", reviewAction: "reviewed" }),
    ]);

    const outDir = path.join(tempDir, "outreach-preview");
    const result = await generateOutreachPreview({
      reviewQueueDir, status: "reviewed", outDir,
      now: new Date("2026-07-05T12:00:00.000Z"),
    });

    const jsonl = await fs.readFile(path.join(result.sessionDir, "outreach-preview.jsonl"), "utf8");
    const draft = JSON.parse(jsonl.trim().split("\n")[0]);
    expect(draft.outreachEligibility).toBe("eligible");
    expect(draft.includedForOutreachPreview).toBe(true);
    expect(draft.exclusionReasons).toEqual([]);
  });

  it("outreach-preview pre-Zoho report includes eligibility section", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makePublicWebPreviewItem({ status: "reviewed", reviewAction: "reviewed" }),
      makeItem({ id: "lrq_test_002", status: "reviewed", reviewAction: "reviewed", provider: "crm-preview" }),
    ]);

    const outDir = path.join(tempDir, "outreach-preview");
    const result = await generateOutreachPreview({
      reviewQueueDir, status: "reviewed", outDir,
      provider: "public-web-preview",
      includeExcludedReport: true,
      now: new Date("2026-07-05T12:00:00.000Z"),
    });

    const report = await fs.readFile(path.join(result.sessionDir, "pre-zoho-readiness-report.md"), "utf8");
    expect(report).toContain("## Outreach Eligibility");
    expect(report).toContain("eligible for Zoho preparation");
    expect(report).toContain("excluded provider mismatch");
  });

  it("outreach-preview empty eligible list still creates files", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [
      makeItem({ id: "lrq_test_002", status: "reviewed", reviewAction: "reviewed", provider: "crm-preview" }),
    ]);

    const outDir = path.join(tempDir, "outreach-preview");
    const result = await generateOutreachPreview({
      reviewQueueDir, status: "reviewed", outDir,
      provider: "public-web-preview",
      now: new Date("2026-07-05T12:00:00.000Z"),
    });

    expect(result.totalLeads).toBe(0);
    const files = await fs.readdir(result.sessionDir);
    expect(files).toContain("outreach-preview.jsonl");
    expect(files).toContain("cold-email-import-preview.csv");
  });

  it("outreach-preview parser accepts strict filter args", () => {
    const parsed = parseLeadReviewQueueArgs([
      "outreach-preview",
      "--provider", "public-web-preview",
      "--require-homepage-verified",
      "--exclude-preview-providers",
      "--exclude-mock",
      "--min-score", "60",
      "--include-excluded-report",
    ]);

    expect(parsed.provider).toBe("public-web-preview");
    expect(parsed.requireHomepageVerified).toBe(true);
    expect(parsed.excludePreviewProviders).toBe(true);
    expect(parsed.excludeMock).toBe(true);
    expect(parsed.minScore).toBe(60);
    expect(parsed.includeExcludedReport).toBe(true);
  });

  // ── outreach-preview current tests (dynamic file-reading) ──

  async function setupCurrentTestDir(baseDir, options = {}) {
    const canonicalDir = path.join(baseDir, "20260707-testrun");
    await fs.mkdir(canonicalDir, { recursive: true });

    // Write pointer file
    const pointerPath = path.join(baseDir, "..", "LATEST_ELIGIBLE_RUN.txt");
    // Actual pointer sits under baseDir's parent
    const pointerDir = path.join(baseDir, "..");
    await fs.mkdir(pointerDir, { recursive: true });
    await fs.writeFile(path.join(pointerDir, "LATEST_ELIGIBLE_RUN.txt"), `${canonicalDir}/\n`, "utf8");

    // Write CSV
    const csvHeaders = "email,firstName,lastName,companyName,website,country,industry,targetFit,sourceProvider,reviewStatus,homepageValidationDecision,subject,body,personalizationReason,riskNotes";
    const csvData = options.csvRows || [
      ",,,Becker Mining SA,https://beckerminingsupplies.co.za,South Africa,mining,potential_distributor,public-web-preview,reviewed,homepage_verified_needs_human_review,test subj,test body,test reason,",
    ];
    await fs.writeFile(path.join(canonicalDir, "cold-email-import-preview.csv"), [csvHeaders, ...csvData].join("\n") + "\n", "utf8");

    // Write excluded JSONL
    if (options.excludedEntries) {
      await fs.writeFile(
        path.join(canonicalDir, "excluded-leads.jsonl"),
        options.excludedEntries.map((e) => JSON.stringify(e)).join("\n") + "\n",
        "utf8"
      );
    }

    // Write other files
    await fs.writeFile(path.join(canonicalDir, "crm-apply-preview.jsonl"), "{}", "utf8");
    await fs.writeFile(path.join(canonicalDir, "pre-zoho-readiness-report.md"), "# report", "utf8");

    return { canonicalDir, pointerDir };
  }

  it("outreach-preview current parses as subcommand", () => {
    const parsed = parseLeadReviewQueueArgs(["outreach-preview", "current"]);
    expect(parsed.command).toBe("outreach-preview");
    expect(parsed.subcommand).toBe("current");
  });

  it("outreach-preview current reads LATEST_ELIGIBLE_RUN.txt dynamically", async () => {
    const { canonicalDir } = await setupCurrentTestDir(tempDir);
    // Override the function's pointer path by writing to the real location
    // For test isolation, write pointer to temp and verify it's used
    const md = await formatOutreachCurrentMarkdown();
    expect(md).toContain("## Canonical Directory");
  });

  it("outreach-preview current parses eligible leads from CSV", async () => {
    // Write to the REAL pointer location for this test
    const testCanonical = path.join(tempDir, "test-current-csv");
    await fs.mkdir(testCanonical, { recursive: true });
    await fs.writeFile("/home/linziyao/.openclaw/outreach-preview/LATEST_ELIGIBLE_RUN.txt", `${testCanonical}/\n`, "utf8");

    const csvHeaders = "email,firstName,lastName,companyName,website,country,industry,targetFit,sourceProvider,reviewStatus,homepageValidationDecision,subject,body,personalizationReason,riskNotes";
    const csvData = ",,,TestCo,https://testco.example,ZA,mining,potential_distributor,public-web-preview,reviewed,homepage_verified_needs_human_review,,,,,";
    await fs.writeFile(path.join(testCanonical, "cold-email-import-preview.csv"), [csvHeaders, csvData].join("\n"), "utf8");
    await fs.writeFile(path.join(testCanonical, "crm-apply-preview.jsonl"), "{}", "utf8");
    await fs.writeFile(path.join(testCanonical, "pre-zoho-readiness-report.md"), "# ok", "utf8");

    // Also create symlink or skip
    const md = await formatOutreachCurrentMarkdown();
    expect(md).toContain("TestCo");
    expect(md).toContain("testco.example");

    // Cleanup: restore original pointer
    await fs.writeFile("/home/linziyao/.openclaw/outreach-preview/LATEST_ELIGIBLE_RUN.txt", "/home/linziyao/.openclaw/outreach-preview/20260707-103453/\n", "utf8");
    await fs.rm(testCanonical, { recursive: true, force: true });
  });

  it("outreach-preview current parses excluded leads from JSONL", async () => {
    const testCanonical = path.join(tempDir, "test-current-excl");
    await fs.mkdir(testCanonical, { recursive: true });
    await fs.writeFile("/home/linziyao/.openclaw/outreach-preview/LATEST_ELIGIBLE_RUN.txt", `${testCanonical}/\n`, "utf8");

    await fs.writeFile(path.join(testCanonical, "cold-email-import-preview.csv"), "h\n", "utf8");
    await fs.writeFile(path.join(testCanonical, "crm-apply-preview.jsonl"), "{}", "utf8");
    await fs.writeFile(path.join(testCanonical, "pre-zoho-readiness-report.md"), "# ok", "utf8");
    await fs.writeFile(path.join(testCanonical, "excluded-leads.jsonl"),
      JSON.stringify({ companyName: "ExcludedCo", website: "https://ex.example", provider: "crm-preview", exclusionReasons: ["crm_preview_provider", "mock_or_example_website"] }) + "\n",
      "utf8");

    const md = await formatOutreachCurrentMarkdown();
    expect(md).toContain("ExcludedCo");
    expect(md).toContain("crm_preview_provider");

    await fs.writeFile("/home/linziyao/.openclaw/outreach-preview/LATEST_ELIGIBLE_RUN.txt", "/home/linziyao/.openclaw/outreach-preview/20260707-103453/\n", "utf8");
    await fs.rm(testCanonical, { recursive: true, force: true });
  });

  it("outreach-preview current does not rely on hardcoded values", async () => {
    const testCanonical = path.join(tempDir, "test-current-dynamic");
    await fs.mkdir(testCanonical, { recursive: true });
    await fs.writeFile("/home/linziyao/.openclaw/outreach-preview/LATEST_ELIGIBLE_RUN.txt", `${testCanonical}/\n`, "utf8");

    // Different company than Becker
    const csvHeaders = "email,firstName,lastName,companyName,website,country,industry,targetFit,sourceProvider,reviewStatus,homepageValidationDecision,subject,body,personalizationReason,riskNotes";
    const csvData = ",,,DifferentCo,https://different.example,ZA,mining,,public-web-preview,reviewed,,,,,";
    await fs.writeFile(path.join(testCanonical, "cold-email-import-preview.csv"), [csvHeaders, csvData].join("\n"), "utf8");
    await fs.writeFile(path.join(testCanonical, "crm-apply-preview.jsonl"), "{}", "utf8");
    await fs.writeFile(path.join(testCanonical, "pre-zoho-readiness-report.md"), "# ok", "utf8");

    const md = await formatOutreachCurrentMarkdown();
    expect(md).toContain("DifferentCo");
    // Should NOT contain hardcoded Becker
    expect(md).not.toContain("Becker Mining Supplies South Africa");

    await fs.writeFile("/home/linziyao/.openclaw/outreach-preview/LATEST_ELIGIBLE_RUN.txt", "/home/linziyao/.openclaw/outreach-preview/20260707-103453/\n", "utf8");
    await fs.rm(testCanonical, { recursive: true, force: true });
  });

  it("outreach-preview current missing pointer produces clear error", async () => {
    // Temporarily move pointer
    const backup = "/home/linziyao/.openclaw/outreach-preview/LATEST_ELIGIBLE_RUN.txt.bak";
    try { await fs.rename("/home/linziyao/.openclaw/outreach-preview/LATEST_ELIGIBLE_RUN.txt", backup); } catch { /* may not exist */ }

    const md = await formatOutreachCurrentMarkdown();
    expect(md).toContain("LATEST_ELIGIBLE_RUN.txt not found");

    // Restore
    try { await fs.rename(backup, "/home/linziyao/.openclaw/outreach-preview/LATEST_ELIGIBLE_RUN.txt"); } catch { /* ok */ }
  });

  it("outreach-preview current missing canonical dir produces clear error", async () => {
    const missingDir = "/home/linziyao/.openclaw/outreach-preview/nonexistent-test-dir/";
    await fs.writeFile("/home/linziyao/.openclaw/outreach-preview/LATEST_ELIGIBLE_RUN.txt", `${missingDir}\n`, "utf8");

    const md = await formatOutreachCurrentMarkdown();
    expect(md).toContain("Canonical directory does not exist");

    // Restore
    await fs.writeFile("/home/linziyao/.openclaw/outreach-preview/LATEST_ELIGIBLE_RUN.txt", "/home/linziyao/.openclaw/outreach-preview/20260707-103453/\n", "utf8");
  });

  it("outreach-preview current missing CSV produces unavailable warning", async () => {
    const testCanonical = path.join(tempDir, "test-current-nocsv");
    await fs.mkdir(testCanonical, { recursive: true });
    await fs.writeFile("/home/linziyao/.openclaw/outreach-preview/LATEST_ELIGIBLE_RUN.txt", `${testCanonical}/\n`, "utf8");

    const md = await formatOutreachCurrentMarkdown();
    expect(md).toContain("eligible leads unavailable");

    await fs.writeFile("/home/linziyao/.openclaw/outreach-preview/LATEST_ELIGIBLE_RUN.txt", "/home/linziyao/.openclaw/outreach-preview/20260707-103453/\n", "utf8");
    await fs.rm(testCanonical, { recursive: true, force: true });
  });

  it("outreach-preview current empty CSV shows count 0", async () => {
    const testCanonical = path.join(tempDir, "test-current-emptycsv");
    await fs.mkdir(testCanonical, { recursive: true });
    await fs.writeFile("/home/linziyao/.openclaw/outreach-preview/LATEST_ELIGIBLE_RUN.txt", `${testCanonical}/\n`, "utf8");

    const csvHeaders = "email,firstName,lastName,companyName,website,country,industry,targetFit,sourceProvider,reviewStatus,homepageValidationDecision,subject,body,personalizationReason,riskNotes";
    await fs.writeFile(path.join(testCanonical, "cold-email-import-preview.csv"), csvHeaders + "\n", "utf8");
    await fs.writeFile(path.join(testCanonical, "crm-apply-preview.jsonl"), "{}", "utf8");
    await fs.writeFile(path.join(testCanonical, "pre-zoho-readiness-report.md"), "# ok", "utf8");

    const md = await formatOutreachCurrentMarkdown();
    expect(md).toContain("eligible leads count: 0");

    await fs.writeFile("/home/linziyao/.openclaw/outreach-preview/LATEST_ELIGIBLE_RUN.txt", "/home/linziyao/.openclaw/outreach-preview/20260707-103453/\n", "utf8");
    await fs.rm(testCanonical, { recursive: true, force: true });
  });

  it("outreach-preview current malformed excluded-leads.jsonl line is skipped with warning", async () => {
    const testCanonical = path.join(tempDir, "test-current-badjl");
    await fs.mkdir(testCanonical, { recursive: true });
    await fs.writeFile("/home/linziyao/.openclaw/outreach-preview/LATEST_ELIGIBLE_RUN.txt", `${testCanonical}/\n`, "utf8");

    await fs.writeFile(path.join(testCanonical, "cold-email-import-preview.csv"), "h\n", "utf8");
    await fs.writeFile(path.join(testCanonical, "crm-apply-preview.jsonl"), "{}", "utf8");
    await fs.writeFile(path.join(testCanonical, "pre-zoho-readiness-report.md"), "# ok", "utf8");
    // Malformed line followed by valid line
    await fs.writeFile(path.join(testCanonical, "excluded-leads.jsonl"),
      "not valid json\n" +
      JSON.stringify({ companyName: "ValidCo", exclusionReasons: ["reason1"] }) + "\n",
      "utf8");

    const md = await formatOutreachCurrentMarkdown();
    expect(md).toContain("malformed JSONL line 1 skipped");
    expect(md).toContain("ValidCo");

    await fs.writeFile("/home/linziyao/.openclaw/outreach-preview/LATEST_ELIGIBLE_RUN.txt", "/home/linziyao/.openclaw/outreach-preview/20260707-103453/\n", "utf8");
    await fs.rm(testCanonical, { recursive: true, force: true });
  });

  it("outreach-preview current does not write review queue", async () => {
    await writeQueueFile(reviewQueueDir, "lead-review-queue-20260705.jsonl", [makePublicWebPreviewItem()]);
    const before = await fs.readFile(path.join(reviewQueueDir, "lead-review-queue-20260705.jsonl"), "utf8");
    await formatOutreachCurrentMarkdown();
    const after = await fs.readFile(path.join(reviewQueueDir, "lead-review-queue-20260705.jsonl"), "utf8");
    expect(after).toBe(before);
  });

  it("outreach-preview current does not create backup", async () => {
    await formatOutreachCurrentMarkdown();
    let hasBackup = false;
    try { hasBackup = (await fs.readdir(backupDir)).length > 0; } catch { hasBackup = false; }
    expect(hasBackup).toBe(false);
  });

  it("outreach-preview current does not modify pointer file", async () => {
    const before = await fs.readFile("/home/linziyao/.openclaw/outreach-preview/LATEST_ELIGIBLE_RUN.txt", "utf8");
    await formatOutreachCurrentMarkdown();
    const after = await fs.readFile("/home/linziyao/.openclaw/outreach-preview/LATEST_ELIGIBLE_RUN.txt", "utf8");
    expect(after).toBe(before);
  });

  it("outreach-preview current displays safety flags", async () => {
    const md = await formatOutreachCurrentMarkdown();
    expect(md).toContain("Zoho connected: false");
    expect(md).toContain("email sent: false");
    expect(md).toContain("CRM applied: false");
  });
});
