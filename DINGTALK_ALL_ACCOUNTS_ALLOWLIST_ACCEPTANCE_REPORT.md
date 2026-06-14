# DingTalk All Accounts Allowlist Acceptance Report

## Result

All DingTalk accounts passed single-account allowlist live verification.

Passed accounts:

- studio
- radar
- archer
- compass
- signal
- life
- default

## Acceptance Criteria

For each account:

- The selected account started and connected successfully.
- Non-selected DingTalk accounts were skipped by `OPENCLAW_DINGTALK_ACCOUNTS`.
- Non-selected accounts did not start/connect.
- Non-selected accounts did not log `channel exited`.
- Non-selected accounts did not log `auto-restart`.
- No `rawError=fetch failed`.
- No `rawErrorPreview=fetch failed`.
- No `LLM request failed: network connection error`.
- No `Send message failed`.
- No `Reply failed`.
- No `timeout of 10000ms exceeded`.

## Notes

Known non-blocking logs observed during testing:

- `scrapling` MCP server failed to start.
- Some account memory files were missing, such as `memory/YYYY-MM-DD.md`.

These are not DingTalk transport or reply-chain failures and should be handled separately.
