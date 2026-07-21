export const OPENCLAW_OUTREACH_DRAFT_GENERATION_DISABLED =
  "OUTREACH_DRAFT_GENERATION_DISABLED_PENDING_OPENAI_SETUP";

const OUTREACH_DRAFT_COMMAND_PATTERNS = [
  /cold\s+email/i,
  /outreach\s+email/i,
  /development\s+email/i,
  /email\s+draft/i,
  /personalized\s+email/i,
  /campaign\s+email/i,
  /follow-?up\s+email/i,
  /subject\s+line/i,
  /generate\s+(?:a\s+)?email/i,
  /write\s+(?:a\s+)?email/i,
  /draft\s+(?:a\s+)?email/i,
  /开发信/,
  /开发邮件/,
  /邮件草稿/,
  /生成.*邮件/,
  /写.*邮件/,
];

export function isOutreachDraftGenerationRequest(text: string): boolean {
  const normalized = String(text || "").trim();
  if (!normalized) return false;
  return OUTREACH_DRAFT_COMMAND_PATTERNS.some((pattern) => pattern.test(normalized));
}
