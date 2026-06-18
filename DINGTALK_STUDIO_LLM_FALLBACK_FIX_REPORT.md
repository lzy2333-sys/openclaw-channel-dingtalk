# DINGTALK STUDIO LLM FALLBACK FIX REPORT

**日期**: 2026-06-18 08:25 CST  
**范围**: AI 模型失败兜底回复 + 故障不再沉默

---

## 1. 是否完成

✅ **完成。** 两个任务：

| 任务 | 状态 |
|------|------|
| 上次已修：ping handler 绕过 AI | ✅ 已部署 |
| 本次新增：AI 失败 fallback 回复 | ✅ 已部署 |
| Gateway 已重启 | ✅ 08:22 重连成功 |

---

## 2. 修改文件列表

| 文件 | 改动类型 | 行数 |
|------|---------|------|
| `src/inbound-handler.ts` | 修改 | +54 / -13 |
| `src/command/inbound-command-dispatch-service.ts` | 修改（上次） | +46 |
| `src/targeting/agent-routing.ts` | 修改（配套） | +3 |
| `tests/unit/*.test.ts` | 测试（配套） | +43 |

---

## 3. 原因总结

**问题链路**：

```
普通消息 → handleDingTalkMessage()
  → handleInboundCommandDispatch() → 返回 false（不是 /studio/ping 命令）
  → 进入 AI agent 处理
  → rt.channel.reply.dispatchReplyWithBufferedBlockDispatcher()
    → 内部调用 LLM model (openai-codex/gpt-5.4)
    → ❌ FailoverError: LLM request failed: network connection error.
    → 抛出异常
  → catch (dispatchErr): 只调了 strategy.abort(error) 然后 throw dispatchErr
  → 错误向上传播，sendBySession 从未被调用
  → 钉钉用户看到的：机器人沉默
```

**旧代码**：
```typescript
} catch (dispatchErr: unknown) {
  const error = ...;
  await strategy.abort(error);
  throw dispatchErr;  // ← 重新抛出，没有任何 fallback
}
```

**新代码**：
```typescript
} catch (dispatchErr: unknown) {
  const error = ...;
  await strategy.abort(error);
  // ← 不再抛出，改为发送 fallback 消息
  await sendBySession(dingtalkConfig, sessionWebhook, fallbackText, {...});
  log.info("fallback reply sent", aiAttempt=true, aiOk=false, fallbackSent=true, ...);
}
```

---

## 4. 修复逻辑

### 当前消息处理流程（修复后）

```
钉钉消息进入
  ├─ 匹配 /^ping( studio)?$/ 或 /^test$/
  │   → ping handler 直接 sendBySession 回复 → 返回 ✅
  │
  ├─ 匹配 /^\/studio/
  │   → studioCommandHandler 处理 → 返回 ✅
  │
  ├─ 匹配 /whoami / /whereami / /learn 等
  │   → learning/session handler 处理 → 返回 ✅
  │
  └─ 其他（普通消息）
      → AI agent 处理（dispatchReplyWithBufferedBlockDispatcher）
        ├─ AI 成功 → strategy.deliver 正常回复 → strategy.finalize() ✅
        └─ AI 失败 → catch → strategy.abort()
                      → sendBySession(fallbackText) ← 🆕 兜底回复
                      → 不重新抛出
                      → strategy.finalize()
                      → cleanup
```

### Fallback 回复内容

```
[studio fallback]
我已收到你的消息，但 AI 模型连接暂时失败，已记录本次请求。
你可以先发送：

• ping studio：测试钉钉回复
• /studio status：查看 studio 状态
• /studio help：查看可用命令
```

---

## 5. 超时时间是否缩短

**未直接修改。** LLM 超时控制位于 OpenClaw Gateway 核心（`rt.channel.reply.dispatchReplyWithBufferedBlockDispatcher`），不在 dingtalk-src 插件代码中。

**当前效果**：
- 旧行为：等待 221 秒后超时 → 沉默
- 新行为：等待同样的时间后超时 → 立即发送 fallback 回复

超时缩短需要在 Gateway 配置或 LLM provider 配置中调整（如设置 `requestTimeout`），不在本次修改范围。

---

## 6. Fallback 是否会调用 sendBySession

**是。** Fallback 直接调用 `sendBySession(dingtalkConfig, sessionWebhook, fallbackText, ...)`。

- 如果 `sessionWebhook` 存在：使用 Stream 模式回复（POST 到 webhook URL）
- 如果 `sessionWebhook` 不存在：降级使用 `sendMessage()`（通过钉钉 API 主动发送）

两个路径都经过：
1. `getAccessToken()` — 获取有效的钉钉 access token
2. `axios().post()` — 发送 HTTPS 请求
3. 脱敏日志记录

---

## 7. 测试步骤

### 测试 A：ping（已验证可用）

钉钉发：`ping studio`  
期望：立刻回复 `[dry-run reply test] studio received: ping studio` + 诊断信息

### 测试 B：普通消息 fallback

钉钉发：`你好 studio`（或任意非命令文本）

- 如果 AI 模型正常 → 正常 AI 回复
- 如果 AI 模型失败 → 回复 `[studio fallback] 我已收到你的消息...`

### 测试 C：确认日志

```bash
# AI 失败 + fallback 成功
grep "fallback reply sent" /tmp/openclaw/openclaw-2026-06-18.log | tail -n 5

# AI 失败 + fallback 也失败
grep "Fallback reply also failed" /tmp/openclaw/openclaw-2026-06-18.log | tail -n 5
```

---

## 8. 预期结果

| 场景 | 预期 |
|------|------|
| 发 `ping studio` | 直接回复 dry-run ping（不经过 AI） |
| 发 `你好` + AI 正常 | AI 正常回复 |
| 发 `你好` + AI 超时 | 3-4 分钟后回复 `[studio fallback]` |
| Fallback 也失败 | 日志出现 "Fallback reply also failed" |

---

## 9. 如果 fallback 仍不回复，下一步检查什么

1. **日志搜索**：
   ```bash
   grep -E "fallback reply|Fallback reply also failed" /tmp/openclaw/openclaw-2026-06-18.log | tail -n 10
   ```

2. **如果是 "Fallback reply also failed"**：
   - 说明 `sendBySession` 本身也失败了
   - 检查 `getAccessToken` 是否成功
   - 检查钉钉 API 是否可达
   - 检查浏览器/消息推送权限

3. **如果没有 fallback 日志**：
   - 说明消息根本没走到 AI dispatch
   - 检查是否被 dedup 过滤
   - 检查是否被 access-control 拦截
   - 检查 `handleInboundCommandDispatch` 是否提前返回 true

4. **钉钉开放平台检查清单**：
   - 应用 → 权限管理 → "企业内机器人" → 消息推送权限 ✅
   - 应用 → 版本管理与发布 → 可见范围包含当前用户 ✅
   - 应用 → 凭证与基础信息 → ClientID/ClientSecret 正确 ✅

---

## 10. 下一阶段建议：代理/LLM API 连接修复

当前环境：
```
HTTPS_PROXY=http://172.30.96.1:10808
ALL_PROXY=socks5h://172.30.96.1:10808
```

LLM 调用走这个代理，可能代理不可达或被 OpenAI/Codex API 拒绝。

建议排查步骤：
```bash
# 测试代理是否可达
curl -x http://172.30.96.1:10808 --max-time 5 https://api.openai.com 2>&1

# 测试直连是否可达
curl --noproxy '*' --max-time 5 https://api.openai.com 2>&1
```

修复方向：
- 如果代理不可达：在 openclaw.json 中为 LLM provider 配置 `proxy: false` 或直连
- 如果代理拒绝 Codex：配置代理例外规则
- 如果网络环境不允许直连：修复代理服务
