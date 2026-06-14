# DingTalk Studio After Config Restore Note

After removing unsupported enabled/disabled fields from ~/.openclaw/openclaw.json, the gateway starts again and DingTalk Studio successfully replies.

Current remaining risk:
- Multi-account DingTalk reconnect may still temporarily mutate global proxy env during another channel's openai-codex model_call.
- Previous evidence showed signal reconnect overlapping studio model_call caused rawError=fetch failed.
- Final recommended fix: replace global process.env proxy mutation with per-call direct network handling or a safe non-global DingTalk network path.

Do not add enabled/disabled under channels.dingtalk.accounts because OpenClaw schema rejects additional properties.
