# OPENCLAW_DINGTALK_STARTUP_RUNBOOK

## 当前稳定状态

OpenClaw DingTalk 多机器人已经完成修复和验收：

- studio ✅
- radar ✅
- archer ✅
- compass ✅
- signal ✅
- life ✅
- default ✅

关键能力：

- `OPENCLAW_DINGTALK_ACCOUNTS=<account>` 可以只启动指定钉钉机器人
- `OPENCLAW_DINGTALK_ACCOUNTS=studio,radar,...` 可以启动多个机器人
- 非目标账号只 skipped，不会进入 start/connect
- 非目标账号不会 auto-restart
- 非目标账号不会 channel exited
- studio / radar / archer / compass / signal / life / default 都已单账号验收通过
- memory ENOENT 噪音已经降级
- scrapling MCP 缺入口时只作为 optional warning，不阻塞 DingTalk

当前重要 commit：

- `7ac9bda docs(dingtalk): record memory and scrapling mcp non-blocking fixes`
- `2008f65 docs(dingtalk): record all account allowlist acceptance`
- `4a8b41c fix(dingtalk): port account allowlist to source`
- `d5c019d fix(dingtalk): add account allowlist supervisor support`

## 重要路径

DingTalk extension repo：

```bash
/home/linziyao/.openclaw/extensions/dingtalk-src
```

OpenClaw 全局 runtime：

```bash
/home/linziyao/.nvm/versions/node/v22.22.2/lib/node_modules/openclaw/dist/index.js
```

启动脚本 alias：

```bash
openclaw-dingtalk-gateway
```

启动脚本实际位置：

```bash
/home/linziyao/.openclaw/bin/start-dingtalk-gateway.sh
```

常用日志：

```bash
/tmp/openclaw-gateway.log
/tmp/openclaw-gateway-all.log
/tmp/openclaw-gateway-studio.log
```

runtime patch 备份：

```bash
/home/linziyao/.openclaw/runtime-patches/20260614-memory-scrapling
```

## 启动前必须先清理旧 gateway

每次启动前先执行：

```bash
pkill -f "node .*openclaw.*/dist/index.js gateway" 2>/dev/null || true
pkill -f "openclaw.*gateway" 2>/dev/null || true
pkill -f "tee /tmp/openclaw-gateway" 2>/dev/null || true

ps -eo pid,ppid,stat,etime,cmd | grep -Ei 'openclaw.*gateway|dist/index.js gateway|tee /tmp/openclaw-gateway' | grep -v grep || echo "CLEAN"
```

如果看到 `CLEAN`，说明旧 gateway 已经停干净。

如果端口被占用，检查：

```bash
lsof -i :18789 || true
```

必要时 kill 对应 PID。

## 只启动 Studio

日常最推荐只开 studio：

```bash
cd /home/linziyao/.openclaw/extensions/dingtalk-src

rm -f /tmp/openclaw-gateway-studio.log /tmp/openclaw-gateway.log

OPENCLAW_DINGTALK_ACCOUNTS=studio openclaw-dingtalk-gateway 2>&1 | tee /tmp/openclaw-gateway-studio.log
```

启动后应该看到：

```text
[studio] DingTalk Stream client connected successfully
```

然后去钉钉 studio 发测试消息。

验证：

```bash
cd /home/linziyao/.openclaw/extensions/dingtalk-src

node scripts/verify-dingtalk-account-allowlist.mjs \
  --log-file /tmp/openclaw-gateway-studio.log \
  --allowlist studio
```

## 同时启动全部 DingTalk 机器人

如果我要全部启动，用显式全量 allowlist：

```bash
cd /home/linziyao/.openclaw/extensions/dingtalk-src

pkill -f "node .*openclaw.*/dist/index.js gateway" 2>/dev/null || true
pkill -f "openclaw.*gateway" 2>/dev/null || true
pkill -f "tee /tmp/openclaw-gateway" 2>/dev/null || true

rm -f /tmp/openclaw-gateway-all.log /tmp/openclaw-gateway.log

OPENCLAW_DINGTALK_ACCOUNTS=studio,radar,archer,compass,signal,life,default \
openclaw-dingtalk-gateway 2>&1 | tee /tmp/openclaw-gateway-all.log
```

全量启动后，检查所有机器人连接状态：

```bash
grep -Ei '\[(studio|radar|archer|compass|signal|life|default)\].*(connected successfully|DingTalk Stream getEndpoint succeeded|DingTalk callback received)|rawError|LLM request|Reply failed|Send message failed|timeout|auto-restart|channel exited' \
/tmp/openclaw-gateway-all.log | tail -n 260
```

不要一启动就同时给 7 个机器人狂发消息。先空跑 3-5 分钟，再逐个机器人发一句测试。

## 单独启动其它机器人

把账号名换成下面之一：

```text
studio
radar
archer
compass
signal
life
default
```

模板：

```bash
OPENCLAW_DINGTALK_ACCOUNTS=<account> openclaw-dingtalk-gateway 2>&1 | tee /tmp/openclaw-gateway-<account>.log
```

验证模板：

```bash
cd /home/linziyao/.openclaw/extensions/dingtalk-src

node scripts/verify-dingtalk-account-allowlist.mjs \
  --log-file /tmp/openclaw-gateway-<account>.log \
  --allowlist <account>
```

## 成功标准

日志里应该有：

```text
DingTalk Stream client connected successfully
DingTalk callback received
Inbound: from=
Native ack reaction attach succeeded
Native ack reaction recall succeeded
```

不能出现：

```text
rawError=fetch failed
rawErrorPreview=fetch failed
LLM request failed: network connection error
Send message failed
Reply failed
timeout of 10000ms exceeded
auto-restart
channel exited
```

注意：`scrapling` 当前如果没有安装入口，出现下面这种日志是允许的，不阻塞 DingTalk：

```text
skipping optional server "scrapling": no runnable entrypoint found
```

## 安全退出

在运行 gateway 的窗口按：

```text
Ctrl + C
```

或者强制清理：

```bash
pkill -f "node .*openclaw.*/dist/index.js gateway" 2>/dev/null || true
pkill -f "openclaw.*gateway" 2>/dev/null || true
pkill -f "tee /tmp/openclaw-gateway" 2>/dev/null || true

ps -eo pid,ppid,stat,etime,cmd | grep -Ei 'openclaw.*gateway|dist/index.js gateway|tee /tmp/openclaw-gateway' | grep -v grep || echo "CLEAN"
```

## 不要做的事

- 不要修改 DingTalk appId/clientSecret/robotCode
- 不要修改模型，继续使用 `openai-codex/gpt-5.4`
- 不要打印 token、secret、cookie、OAuth token
- 不要往 `~/.openclaw/openclaw.json` 的 accounts 里加 `enabled/disabled` 字段，因为 schema 会拒绝 additional properties
- 不要直接改全局 runtime dist，除非明确是在做临时本机补丁，并且必须备份

## 你下次收到我的指令时怎么做

如果我说：

“帮我启动 OpenClaw 龙虾”

你应该先问我要启动模式：

1. 只启动 studio
2. 启动全部 DingTalk 机器人
3. 启动指定机器人

如果我没有特别说明，默认只启动 studio。

然后按本 runbook 执行命令，并在启动后检查日志。
