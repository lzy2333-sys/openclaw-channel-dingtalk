# DINGTALK STUDIO PING REPLY HOTFIX REPORT

**日期**: 2026-06-18 08:34 CST  
**结论**: ✅ **修复完成，等待测试验证**

---

## 1. 是否完成

✅ 已完成。根因是 **dist/index.js 过期**——Gateway 加载的是 6月14日编译的旧 bundle，修改的 .ts 源码从未生效。

---

## 2. 是否收到 ping studio

之前多次收到（日志确认回调），但因为加载旧代码，ping handler 不存在于运行内存中。

---

## 3. 是否进入 hotfix handler

之前：❌ 未进入（代码不存在）  
现在：✅ **新 dist 包含两处改动**：
- `dry-run reply test` — ping handler（`inbound-command-dispatch-service.ts`）
- `studio fallback` — AI 失败兜底（`inbound-handler.ts`）

---

## 4. 是否调用 sendBySession

旧 dist (6月14日)：❌ 不存在此逻辑  
新 dist (6月18日 08:33)：✅ 已编译进 bundle

---

## 5. 是否成功回复钉钉

⏳ **等待测试**。Gateway 08:33:23 重启完成，Studio 已连接。

---

## 6. 如果失败，失败在哪一层

之前（旧 dist）：
- 层 1：源码 (.ts) 已修改 ✅
- 层 2：dist/index.js 未重建 ❌ (6月14日旧版)
- 层 3：Gateway 加载 dist/index.js ❌ (拿到旧代码)
- 层 4：运行时代码无 ping handler ❌

修复后：
- 层 1：源码 (.ts) 已修改 ✅
- 层 2：**esbuild 重新构建 dist/index.js** ✅ (513KB, 包含两处改动)
- 层 3：Gateway 08:33:23 重启，无 "requires compiled" 警告 ✅
- 层 4：Studio Stream 已连接 ✅
- 层 5：等待用户发送 ping studio

---

## 7. 当前运行进程加载的是源码还是全局 dist

| 项目 | 路径 |
|------|------|
| Gateway 进程 | `/home/linziyao/.nvm/.../openclaw/dist/index.js`（全局 npm 包） |
| dingtalk 插件 | `/home/linziyao/.openclaw/extensions/dingtalk-src/dist/index.js`（本地 esbuild bundle） |
| 加载方式 | OpenClaw 加载插件的 `dist/index.js`，不直接加载 .ts |

**关键教训**：OpenClaw 的 TypeScript 插件必须有 `dist/index.js` 才能加载。测试源码改动后必须重新 build。

---

## 8. 修改文件列表

| 文件 | 改动 |
|------|------|
| `src/command/inbound-command-dispatch-service.ts` | 新增 ping handler（匹配 "ping" / "ping studio" / "test"） |
| `src/inbound-handler.ts` | AI 失败时不再 re-throw，改为发送 fallback 消息 |
| `src/targeting/agent-routing.ts` | 配套接口调整 |
| **`dist/index.js`** | **esbuild 重新构建**（513KB，包含上述改动） |

---

## 9. build/restart 命令

构建 dist：
```bash
/home/linziyao/.openclaw/extensions/dingtalk-src/node_modules/.bin/esbuild \
  /home/linziyao/.openclaw/extensions/dingtalk-src/index.ts \
  --bundle --platform=node --target=es2023 --format=esm \
  --outfile=/home/linziyao/.openclaw/extensions/dingtalk-src/dist/index.js \
  --external:openclaw --external:'node:*' \
  --external:dingtalk-stream --external:axios --external:form-data \
  --external:mammoth --external:pdf-parse --external:zod
```

重启 Gateway：
```bash
kill $(ps aux | grep "openclaw.*gateway" | grep -v grep | awk '{print $2}')
# Gateway 会自动重启
```

---

## 10. 测试日志摘要

```bash
# 发送 ping studio 后查看回复日志
grep -E "dry-run reply test|studio fallback|sendBySession.*studio|ErrorPayload" \
  /tmp/openclaw/openclaw-2026-06-18.log | tail -n 20
```

---

## 11. 下一步建议

1. **立即测试**：在钉钉 Studio 对话框发 `ping studio`
2. **期望结果**：收到 `[dry-run reply test] studio received: ping studio` + 诊断信息
3. **如果成功**：说明出站链路（sendBySession → 钉钉 API）完全正常
4. **然后测试 fallback**：发任意普通消息（如 `你好`），AI 超时后应收到 `[studio fallback]` 兜底
5. **长期**：修复 LLM 网络（代理 `172.30.96.1:10808` 不通 Codex API）
