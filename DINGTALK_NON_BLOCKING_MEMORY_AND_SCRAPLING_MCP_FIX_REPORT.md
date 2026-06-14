# DINGTALK_NON_BLOCKING_MEMORY_AND_SCRAPLING_MCP_FIX_REPORT

## Summary

This change only addresses two non-blocking issues outside the DingTalk main request/reply chain:

- suppress noisy `read` errors when `memory/YYYY-MM-DD.md` does not exist
- make the optional `scrapling` MCP startup WSL/Linux and Windows venv aware, and skip it cleanly when the environment is missing

The DingTalk main chain, account allowlist behavior, and `openai-codex/gpt-5.4` model selection were not changed.

## Modified Files

- `/home/linziyao/.nvm/versions/node/v22.22.2/lib/node_modules/openclaw/dist/openclaw-tools-0ftkmYS3.js`
- `/home/linziyao/.nvm/versions/node/v22.22.2/lib/node_modules/openclaw/dist/pi-bundle-mcp-runtime-CIPs13HF.js`
- `/home/linziyao/.openclaw/openclaw.json`
- `DINGTALK_NON_BLOCKING_MEMORY_AND_SCRAPLING_MCP_FIX_REPORT.md`

## Memory ENOENT Handling

Source location of the noisy reads:

- the missing-file noise was not coming from `memory_get`
- `memory_get` already returns empty content for missing `memory/*.md`
- the noise came from the generic `read` tool path in OpenClaw, where the model directly called `read` on `workspace/memory/YYYY-MM-DD.md`

Applied fix:

- in `openclaw-tools-0ftkmYS3.js`, the `read` wrapper now catches only `ENOENT` for paths matching `memory/YYYY-MM-DD.md`
- those reads now return an empty successful tool result instead of surfacing `[tools] read failed`
- real errors are still preserved:
  - permission errors
  - non-memory file `ENOENT`
  - other read/runtime failures

Validation:

- a direct Node import test of the patched `read` wrapper returned `memory suppression ok`

## Scrapling MCP Path / Environment Handling

Configuration source:

- `~/.openclaw/openclaw.json`
- `mcp.servers.scrapling`

Observed environment:

- `/mnt/d/APP/scrapling/Scrapling-main/.venv/Scripts/scrapling.exe` was missing
- `/mnt/d/APP/scrapling/Scrapling-main/.venv/bin/scrapling` was missing
- `/mnt/d/APP/scrapling/Scrapling-main/.venv/bin/python` was missing

Applied fix:

- `~/.openclaw/openclaw.json` now uses a platform-aware launcher:
  - WSL/Linux first: `./.venv/bin/scrapling`
  - then WSL/Linux Python fallback: `./.venv/bin/python -m scrapling mcp`
  - then Windows fallback: `./.venv/Scripts/scrapling.exe`
- `pi-bundle-mcp-runtime-CIPs13HF.js` now preflights the optional `scrapling` server before connect
- if none of the expected entrypoints exist, OpenClaw logs a clear warning and skips `scrapling` instead of treating it as a hard MCP connection failure

Effect:

- `scrapling` remains optional
- startup failure does not block DingTalk receive/ack/model/reply flow

## DingTalk Scope

Changed:

- no DingTalk main-chain behavior
- no DingTalk credential fields
- no allowlist logic
- no model selection

Unchanged:

- DingTalk Stream connect / callback / ack / reply path
- `OPENCLAW_DINGTALK_ACCOUNTS`
- `openai-codex/gpt-5.4`

## Verification Commands And Results

Commands run:

```bash
cd /home/linziyao/.openclaw/extensions/dingtalk-src
git status --short
grep -R "memory/YYYY-MM-DD\\|read failed\\|scrapling\\|bundle-mcp" -n src scripts . --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=dist | head -n 120
node --check scripts/verify-dingtalk-account-allowlist.mjs
node --check /home/linziyao/.nvm/versions/node/v22.22.2/lib/node_modules/openclaw/dist/openclaw-tools-0ftkmYS3.js
node --check /home/linziyao/.nvm/versions/node/v22.22.2/lib/node_modules/openclaw/dist/pi-bundle-mcp-runtime-CIPs13HF.js
node -e "JSON.parse(require('fs').readFileSync('/home/linziyao/.openclaw/openclaw.json','utf8')); console.log('openclaw.json ok')"
OPENCLAW_DINGTALK_ACCOUNTS=studio openclaw-dingtalk-gateway 2>&1 | tee /tmp/openclaw-gateway-studio-post-memory-mcp.log
OPENCLAW_DINGTALK_ACCOUNTS=studio openclaw gateway 2>&1 | tee /tmp/openclaw-gateway-studio-post-memory-mcp.log
node scripts/verify-dingtalk-account-allowlist.mjs --log-file /tmp/openclaw-gateway-studio-post-memory-mcp.log --allowlist studio
grep -Ei 'memory|read failed|ENOENT|scrapling|bundle-mcp|rawError|LLM request|Reply failed|Send message failed|timeout|DingTalk callback received|Inbound: from|Native ack' /tmp/openclaw-gateway-studio-post-memory-mcp.log | tail -n 240
openclaw mcp show scrapling
```

Results:

- `git status --short`
  - repo workspace initially showed no tracked source changes because the runtime fixes are outside this repo
- `node --check` on the verification script passed
- `node --check` on both patched OpenClaw runtime files passed
- `openclaw.json` parsed successfully
- exact command `openclaw-dingtalk-gateway` is not installed on this machine: `command not found`
- fallback validation with `openclaw gateway` succeeded for startup
- allowlist verification still passed:
  - `PASS dingtalk account allowlist verification completed`
- startup log showed:
  - studio account started normally
  - non-allowlist DingTalk accounts were still skipped cleanly
  - no `rawError=fetch failed`
  - no `LLM request failed: network connection error`
  - no `Reply failed`
  - no `Send message failed`
  - no `timeout of 10000ms exceeded`
- startup log did not show any new memory `ENOENT` / `[tools] read failed` noise
- `openclaw mcp show scrapling` confirmed the updated WSL/Windows-compatible command

## Remaining Non-Blocking Items

- the exact `openclaw-dingtalk-gateway` executable is still absent on this machine, so validation used `openclaw gateway`
- the current live startup log did not include a real inbound DingTalk message during this run, so this pass validates startup/non-regression rather than a fresh full callback/ack/reply interaction
- `scrapling` is still not installed in `/mnt/d/APP/scrapling/Scrapling-main/.venv`, so the optional MCP will be skipped with warning until that venv is populated
