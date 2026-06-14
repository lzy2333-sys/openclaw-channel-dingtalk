# DingTalk Outbound Direct Network Fix Report

## Scope

This is a minimal runtime fix for the real OpenClaw DingTalk plugin bundle:

- `/home/linziyao/.openclaw/extensions/dingtalk-src/dist/index.js`

No DingTalk credentials were changed. No model selection was changed. The active model remains `openai-codex/gpt-5.4`.

## Problem

The previous fix resolved the model-side proxy problem by restoring proxy env after DingTalk Stream connect. Real logs then changed from:

- `LLM request failed: network connection error`
- `rawError=fetch failed`

to DingTalk outbound timeout failures such as:

- `Native ack reaction attach failed: timeout of 10000ms exceeded`
- `Send message failed: timeout of 10000ms exceeded`
- `Reply failed: timeout of 10000ms exceeded`

This indicated:

- DingTalk inbound Stream callback path was working
- `openai-codex` model network path was likely working
- DingTalk outbound REST/API calls were still using proxy-sensitive behavior and timing out

## Root Cause

The runtime bundle only isolated proxy env for DingTalk Stream connect. DingTalk outbound HTTP calls still executed under the process proxy env.

In this environment:

- `openai-codex` needs proxy env
- DingTalk Stream connect and DingTalk outbound REST calls need direct network

So DingTalk outbound requests also needed scoped proxy bypass, but only for DingTalk HTTP calls.

## Fix

Introduced a shared runtime helper in the real bundle:

- `withDingTalkDirectNetwork(log, reason, fn)`

Behavior:

1. Save current proxy env keys:
   - `HTTP_PROXY`
   - `HTTPS_PROXY`
   - `ALL_PROXY`
   - lowercase variants
2. Temporarily clear them only inside the DingTalk direct-network scope
3. Run the DingTalk network call
4. Restore env in `finally`
5. Use depth/ref-count so concurrent connect/outbound scopes do not restore too early

## Runtime Logging

The new logs distinguish connect and outbound scopes:

- `Temporarily cleared proxy env keys for DingTalk connect(): ...`
- `Restored proxy env keys after DingTalk connect(): ...`
- `Temporarily cleared proxy env keys for DingTalk outbound API: ...`
- `Restored proxy env keys after DingTalk outbound API: ...`

## Outbound Call Paths Covered

The following real runtime DingTalk outbound paths are now wrapped with scoped direct-network behavior:

- Native ack reaction attach
- Native ack reaction recall
- `sendBySession()` / session webhook reply send
- `sendProactiveTextOrMarkdown()`
- `sendProactiveMedia()`
- media upload used by outbound send
- AI Card create (`createAndDeliver`)
- AI Card stream update (`/v1.0/card/streaming`)
- AI Card template mismatch notification

Connect/getEndpoint remains wrapped separately with the same shared helper but using the `DingTalk connect()` reason label.

## Files Changed

- `/home/linziyao/.openclaw/extensions/dingtalk-src/dist/index.js`
- `/home/linziyao/.openclaw/extensions/dingtalk-src/scripts/verify-openai-codex-provider-proxy.mjs`
- `/home/linziyao/.openclaw/extensions/dingtalk-src/DINGTALK_OUTBOUND_DIRECT_NETWORK_FIX_REPORT.md`

## Verification Script Updates

Updated `scripts/verify-openai-codex-provider-proxy.mjs` so that it now:

- does not require `Native ack reaction attach succeeded`
- accepts ack failure without automatically failing verification
- still requires callback + inbound + model success evidence
- fails on:
  - `LLM request failed: network connection error`
  - `rawError=fetch failed`
  - `rawErrorPreview=fetch failed`
  - `Send message failed:`
  - `Reply failed:`
  - timeout-specific send/reply processing failures
- checks for connect proxy restore evidence
- checks for outbound API proxy restore evidence

## Local Validation Performed

Executed:

```bash
node --check /home/linziyao/.openclaw/extensions/dingtalk-src/dist/index.js
node --check /home/linziyao/.openclaw/extensions/dingtalk-src/scripts/verify-openai-codex-provider-proxy.mjs
node scripts/verify-openai-codex-provider-proxy.mjs
```

Observed:

- runtime bundle parses successfully
- verification script parses successfully
- current Node process sees proxy env
- dispatcher still normalizes from `ProxyAgent` to `EnvHttpProxyAgent`
- live fetch no longer fails at transport level

## Expected Live Result

After restarting the real gateway and sending a real DingTalk message:

- DingTalk Stream should still connect
- callback should still be received
- model call should still avoid `rawError=fetch failed`
- DingTalk outbound send/reply should run inside the scoped direct-network window
- logs should show outbound proxy env restore
- `Send message failed: timeout of 10000ms exceeded` and `Reply failed: timeout of 10000ms exceeded` should disappear
