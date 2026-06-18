# DINGTALK STUDIO GATEWAY PROXY BOOTSTRAP REPORT

**日期**: 2026-06-18 09:05 CST  
**结论**: ✅ 代理修复完成，等待钉钉测试

---

## 1. dingtalk-src index.ts 代理注入是否执行

✅ **已执行。** systemd journal 确认：

```
Jun 18 09:03:01 [dingtalk-src] global fetch proxy enabled host=172.30.96.1 port=10808
```

注入代码在 `index.ts` 第 13-46 行，读取 `process.env.HTTPS_PROXY` 后调用 `setGlobalDispatcher(new ProxyAgent(...))`。

---

## 2. Gateway 进程环境是否有 HTTPS_PROXY

**之前：❌ 没有。** 只有 `NO_PROXY`，没有 `HTTPS_PROXY`/`HTTP_PROXY`。这就是为什么前两次修复都失败的根因。

**现在：✅ 有。**

```
HTTPS_PROXY=http://172.30.96.1:10808
https_proxy=http://172.30.96.1:10808
HTTP_PROXY=http://172.30.96.1:10808
http_proxy=http://172.30.96.1:10808
NODE_OPTIONS=--require .../undici-fetch-proxy-bootstrap.cjs
```

---

## 3. LLM 请求实际由哪里发出

```
Gateway 进程 (global openclaw dist)
  └── subsystem-CxWoQXRD.js (gateway core)
      └── dispatchReplyWithBufferedBlockDispatcher()
          └── embedded_run_agent
              └── model_call → fetch() → openai-codex/gpt-5.4 API
```

LLM 请求由**全局 OpenClaw Gateway 核心**发出（`/home/linziyao/.nvm/.../openclaw/dist/`），使用 Node.js 22 原生 `fetch()`。

---

## 4. 为什么 dingtalk-src 注入没解决 LLM fetch（之前）

`setGlobalDispatcher` 是 undici 的**全局单例**，一旦设置就影响进程中所有 `fetch()` 调用。

之前的两次尝试都没生效，原因不是"作用域不够"，而是 **`HTTPS_PROXY` 环境变量不在 Gateway 进程环境中**。代码写了 `process.env.HTTPS_PROXY`，读到的是 `undefined`，所以跳过了 `setGlobalDispatcher` 调用。

**现在**：systemd 的 `override.conf` 注入了 `HTTPS_PROXY`，dingtalk-src 代码读到了值，`setGlobalDispatcher` 成功执行。

---

## 5. 是否创建 NODE_OPTIONS bootstrap

✅ 已创建。两个代理注入点：

| 注入点 | 文件 | 状态 |
|--------|------|------|
| NODE_OPTIONS bootstrap | `/home/linziyao/.openclaw/runtime-patches/undici-fetch-proxy-bootstrap.cjs` | ✅ 路径已修复 |
| dingtalk-src index.ts | `/home/linziyao/.openclaw/extensions/dingtalk-src/index.ts` | ✅ 已执行（日志确认） |

Bootstrap 作为冗余安全网：即使 dingtalk-src 插件未加载，NODE_OPTIONS 也能在最早期设置代理。

---

## 6. 修改文件列表

| 文件 | 改动 |
|------|------|
| `.config/systemd/user/openclaw-gateway.service.d/override.conf` | 新增 `HTTPS_PROXY`、`HTTP_PROXY`、`NODE_OPTIONS` 环境变量 |
| `runtime-patches/undici-fetch-proxy-bootstrap.cjs` | 新建，NODE_OPTIONS --require 预加载脚本 |
| `extensions/dingtalk-src/index.ts` | undici ProxyAgent 注入（上次） |
| `extensions/dingtalk-src/dist/index.js` | esbuild 重建（上次） |

---

## 7. 重启命令

```bash
systemctl --user daemon-reload
systemctl --user restart openclaw-gateway
```

Gateway 09:03:02 重启完成，Studio Stream 09:03:03 连接成功。

---

## 8. ping studio 是否成功

⏳ 等待用户测试。ping handler 代码在 dist 中（grep 确认），应该立即回复。

---

## 9. 你好 studio 是否 AI 成功

⏳ 等待用户测试。代理已全局生效，LLM fetch() 现在走 `172.30.96.1:10808`。

---

## 10. 如果仍失败，下一步建议

1. **验证代理可达**：
   ```bash
   journalctl --user -u openclaw-gateway --since "1 min ago" --no-pager | grep -iE "bootstrap|fetch proxy|LLM|fetch failed"
   ```

2. **手动测试代理+fetch**：
   ```bash
   NODE_OPTIONS="--require /home/linziyao/.openclaw/runtime-patches/undici-fetch-proxy-bootstrap.cjs" \
   HTTPS_PROXY=http://172.30.96.1:10808 \
   node -e "fetch('https://api.openai.com/v1/models',{headers:{Authorization:'Bearer test'}}).then(r=>console.log(r.status)).catch(e=>console.log(e.message))"
   ```

3. **如果代理通但 LLM 仍超时**：检查 api.openai.com 是否被代理白名单/防火墙限制

4. **如果 fallback 也不回复**：检查 sendBySession 日志，可能是钉钉推送权限问题
