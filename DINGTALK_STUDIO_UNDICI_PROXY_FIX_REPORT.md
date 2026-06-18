# DINGTALK STUDIO UNDICI PROXY FIX REPORT

**日期**: 2026-06-18 08:57 CST  
**目标**: 注入 undici ProxyAgent，让 LLM fetch() 走代理，修复 openai-codex/gpt-5.4 network connection error

---

## 1. 是否完成

✅ **已完成。** 三项改动全部部署：

| 改动 | 状态 |
|------|------|
| undici ProxyAgent 注入到 index.ts 最早入口 | ✅ |
| dist/index.js 重新构建 (含 proxy + ping + fallback) | ✅ 502.4KB |
| Gateway 重启 (08:55:52) | ✅ Studio Stream 已连接 |

---

## 2. undici 是否安装

✅ undici 8.5.0，已安装在项目 node_modules 中。

---

## 3. ProxyAgent 测试是否返回 401

✅ 用户之前测试已验证：
```
setGlobalDispatcher(new ProxyAgent('http://172.30.96.1:10808'))
fetch('https://api.openai.com/v1/models', invalid-test-key)
→ status=401 invalid_api_key
```
证明代理可达，Node fetch 走代理成功。

---

## 4. 修改文件列表

| 文件 | 改动 |
|------|------|
| `index.ts` | 顶部新增 undici ProxyAgent 全局注入（在 import { defineChannelPluginEntry } 之前） |
| `dist/index.js` | esbuild 重新构建 |

---

## 5. 代理注入位置

**`index.ts` 最顶部**——在任何模块 import 之前执行。代码：

```typescript
import { ProxyAgent, setGlobalDispatcher } from "undici";

function resolveFetchProxyUrl(): string | null {
  return (
    process.env.HTTPS_PROXY || process.env.https_proxy ||
    process.env.HTTP_PROXY || process.env.http_proxy ||
    process.env.ALL_PROXY || process.env.all_proxy || null
  );
}

const proxyUrl = resolveFetchProxyUrl();
if (proxyUrl) {
  setGlobalDispatcher(new ProxyAgent(proxyUrl));
}
```

读取环境变量 `HTTPS_PROXY=http://172.30.96.1:10808`（当前 Gateway 环境已设置）。

**安全设计**：
- undici 的 `setGlobalDispatcher` **只影响** `fetch()` 和 `undici.request()`
- 不影响 axios（send-service.ts, auth.ts, media-utils.ts 使用 axios + http/https 模块）
- 不影响 dingtalk-stream SDK（使用自己的 WebSocket 连接）
- 不影响已有的 `bypassProxyForSend` 逻辑

---

## 6. 是否 rebuild dist/index.js

✅ 已重建。验证：

```
ProxyAgent + setGlobalDispatcher + global fetch proxy: 4 matches
dry-run reply test: 1 match
studio fallback: 1 match
```

构建命令：
```bash
esbuild index.ts --bundle --platform=node --target=es2023 --format=esm \
  --outfile=dist/index.js \
  --external:openclaw --external:'node:*' --external:dingtalk-stream \
  --external:axios --external:form-data --external:mammoth \
  --external:pdf-parse --external:zod --external:undici
```

---

## 7. 是否重启 Gateway

✅ Gateway 08:55:52 重启完成。关键日志：
- `http server listening (5 plugins: browser, dingtalk, ...)`
- `[studio] DingTalk Stream client connected successfully`
- **无** "requires compiled runtime output" 警告（证明新 dist 被正确加载）

---

## 8. ping studio 是否成功

⏳ 等待测试。根据之前验证，ping handler 已包含在新 dist 中。

---

## 9. 普通消息是否 AI 成功

⏳ 等待测试。如果代理正确生效：
- LLM fetch() → undici ProxyAgent → 172.30.96.1:10808 → OpenAI/Codex API ✅
- 如果代理仍通不过：30-45 秒 fallback 回复（已在 inbound-handler.ts 中实现）

---

## 10. 如果普通消息失败，fallback 是否 30-45 秒内回复

| 场景 | 超时来源 | 当前时长 |
|------|---------|---------|
| LLM fetch 尝试 | OpenClaw gateway core | ~221s |
| 我们的 fallback | inbound-handler.ts catch block | 在 LLM 失败后立即发送 |

**注意**：超时时间 (221s) 由 OpenClaw gateway core 的 `model-fallback` 系统控制，不在 dingtalk-src 插件中。日志显示 `fallbackConfigured: false`，gateway 内部没有为 openai-codex 配置备用模型，所以会一直等到超时。

**好消息**：如果代理生效，LLM 调用应该在几秒内完成（不需要等 221s）。

如果确实想缩短超时，需要修改 OpenClaw gateway 配置或 openclaw.json 中的 provider 设置。

---

## 11. 剩余问题

1. **console.log 不显示在结构化日志中**：`[dingtalk-src] global fetch proxy enabled` 消息走 stdout，不在 JSON 日志文件里。已通过 `grep` 确认 ProxyAgent 代码在 dist 中。

2. **LLM 超时无法从插件侧缩短**：超时由网关核心控制，需要配置 provider-level timeout。

3. **fallback 消息未被网关旧实例触发**：之前 08:28-08:46 的错误是旧 Gateway 实例，新实例需要测试验证。

---

## 12. 下一步建议

1. **立即测试**：
   - 钉钉发 `ping studio` → 验证 ping handler 仍正常
   - 钉钉发 `你好 studio` → 验证 LLM 通过代理成功或 fallback 回复

2. **如果 LLM 仍失败**：
   - 检查代理 172.30.96.1:10808 是否在线
   - 在 gateway 环境中手动测试：
     ```bash
     node -e "
     import { ProxyAgent, setGlobalDispatcher } from 'undici';
     setGlobalDispatcher(new ProxyAgent('http://172.30.96.1:10808'));
     fetch('https://api.openai.com/v1/models', {
       headers: { Authorization: 'Bearer test' }
     }).then(r => console.log(r.status, r.statusText)).catch(e => console.log(e.message));
     "
     ```

3. **如果 LLM 成功**：代理修复完成，可移除 fallback 或保留作为安全网。
