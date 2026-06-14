# OpenAI Codex Provider Proxy Fix Report

## 1. 结论

已完成最小修复。

本次没有修改：

- DingTalk `appId/clientSecret/robotCode`
- 模型选择 `openai-codex/gpt-5.4`

本次只修 `openai-codex` provider 代理生效链路。

## 2. 实际请求路径判定

### 2.1 provider 代码路径

- provider 定义：`/home/linziyao/.nvm/versions/node/v22.22.2/lib/node_modules/openclaw/dist/openai-codex-provider-XmhNDY2Y.js`
- transport 实现：`/home/linziyao/.nvm/versions/node/v22.22.2/lib/node_modules/openclaw/dist/openai-transport-stream-BkI6rJ3U.js`
- OAuth/API-key 刷新入口：`/home/linziyao/.nvm/versions/node/v22.22.2/lib/node_modules/openclaw/dist/extensions/openai/openai-codex-provider.runtime.js`

### 2.2 判定结果

`openai-codex` 这条链路不是 `child_process` 调 `codex` CLI，也不是独立子进程 provider。

实际路径是：

1. OpenClaw embedded runner 进入 `openai-codex-responses`
2. `openai-transport-stream-BkI6rJ3U.js` 里创建 `new OpenAI(...)`
3. SDK 显式注入 `fetch: buildGuardedModelFetch(model)`
4. `buildGuardedModelFetch()` 内部再走 OpenClaw 自己的 `fetchWithSsrFGuard(...)`
5. `openai-codex` OAuth 令牌/ApiKey 刷新则走 `@mariozechner/pi-ai/oauth`

因此归类为：

- 模型请求主链路：`OpenAI SDK + custom undici/fetch`
- OAuth 令牌链路：依赖全局 undici dispatcher 的 fetch
- 不是 `child_process`

## 3. 根因

问题不在 DingTalk，也不在模型选择，而在 OpenClaw 对全局 undici dispatcher 的“代理识别”。

当 gateway 用 `node --use-env-proxy` 启动时，Node/undici 可能先安装一个全局 `ProxyAgent`。

但 OpenClaw 自己的 `ensureGlobalUndiciEnvProxyDispatcher()` 只把以下 dispatcher 识别为可管理类型：

- `EnvHttpProxyAgent`
- `Agent`

对 `ProxyAgent` 会当作 `unsupported`。

结果是：

- `openai-codex` OAuth/API-key 刷新链路没有被稳定切换到 OpenClaw 自己的 `EnvHttpProxyAgent`
- 这条链路里的 fetch 仍可能落在不一致的代理状态上
- 最终在真实消息触发时表现为：
  - `LLM request failed: network connection error`
  - `rawError=fetch failed`

## 4. 修复内容

### 4.1 dispatcher 规范化修复

修改文件：

- [/home/linziyao/.nvm/versions/node/v22.22.2/lib/node_modules/openclaw/dist/undici-global-dispatcher-Bb3wFVad.js](/home/linziyao/.nvm/versions/node/v22.22.2/lib/node_modules/openclaw/dist/undici-global-dispatcher-Bb3wFVad.js:36)

修复点：

- 当当前全局 dispatcher 被判断为 `unsupported`，但环境里存在 `HTTP_PROXY/HTTPS_PROXY/ALL_PROXY` 时：
  - 不再直接跳过
  - 改为主动重建为 `EnvHttpProxyAgent(resolveEnvHttpProxyAgentOptions())`

这一步会把 `node --use-env-proxy` 安装出来但 OpenClaw 不可控的 `ProxyAgent`，规范化成 OpenClaw 自己后续能稳定管理的 `EnvHttpProxyAgent`。

### 4.2 openai-codex OAuth 刷新入口修复

修改文件：

- [/home/linziyao/.nvm/versions/node/v22.22.2/lib/node_modules/openclaw/dist/extensions/openai/openai-codex-provider.runtime.js](/home/linziyao/.nvm/versions/node/v22.22.2/lib/node_modules/openclaw/dist/extensions/openai/openai-codex-provider.runtime.js:1)

修复点：

- 在 `getOAuthApiKey(...)` 和 `refreshOpenAICodexToken(...)` 之前先执行：
  - `forceResetGlobalDispatcher()`
  - 然后再执行 `ensureGlobalUndiciEnvProxyDispatcher()`

这样每次进入 `openai-codex` OAuth/API-key 刷新链路之前，都会按当前 `HTTP_PROXY/HTTPS_PROXY/ALL_PROXY/NO_PROXY` 重新装配全局 undici dispatcher。

## 5. 为什么这是最小修复

- 没改 DingTalk stream 逻辑
- 没改 DingTalk 凭据
- 没改模型路由
- 没改 OpenAI/Codex provider 选择
- 没引入新的自定义代理配置项
- 只修 `openai-codex` 真实请求前的 dispatcher/代理识别问题

## 6. 验证

### 6.1 已完成的活体验证

新增脚本：

- [scripts/verify-openai-codex-provider-proxy.mjs](/home/linziyao/.openclaw/extensions/dingtalk-src/scripts/verify-openai-codex-provider-proxy.mjs:1)

该脚本验证：

1. 当前 Node 进程能看到代理环境变量
2. 把全局 dispatcher 人工设置成 `ProxyAgent` 后
3. 调用 OpenClaw 的 dispatcher bootstrap
4. 能被重建成 `EnvHttpProxyAgent`
5. 对 `https://chatgpt.com/backend-api/accounts/check/v4-2023-04-27` 的实际网络访问不再是 `fetch failed`

本次已实测运行：

```bash
node scripts/verify-openai-codex-provider-proxy.mjs
```

实测结果：

- 代理 env 可见
- dispatcher 从 `ProxyAgent` 变为 `EnvHttpProxyAgent`
- live fetch 成功返回 `status=403`

这里的 `403` 说明目标服务拒绝匿名访问，但网络链路和代理已经通了；关键点是“不再是 transport-level `fetch failed`”。

### 6.2 gateway 日志验收

脚本也支持对真实 gateway 日志做验收：

```bash
openclaw gateway 2>&1 | tee /tmp/openclaw-gateway.log
node scripts/verify-openai-codex-provider-proxy.mjs --log-file /tmp/openclaw-gateway.log
```

它会检查：

- 代理 env 在当前 Node 进程可见
- 日志里有 `DingTalk callback received`
- 日志里有 `Inbound: from=`
- 日志里有 `Native ack reaction attach succeeded`
- 日志里出现 `embedded run agent end ... isError=false`
- 日志里不再出现：
  - `LLM request failed: network connection error`
  - `rawError=fetch failed`
  - `rawErrorPreview=fetch failed`

如果你当前日志级别没有输出明确的 send-stage debug 行，脚本会给 `WARN`，但不会把它误判成 transport 失败。

## 7. 修改文件

- `/home/linziyao/.nvm/versions/node/v22.22.2/lib/node_modules/openclaw/dist/undici-global-dispatcher-Bb3wFVad.js`
- `/home/linziyao/.nvm/versions/node/v22.22.2/lib/node_modules/openclaw/dist/extensions/openai/openai-codex-provider.runtime.js`
- [scripts/verify-openai-codex-provider-proxy.mjs](/home/linziyao/.openclaw/extensions/dingtalk-src/scripts/verify-openai-codex-provider-proxy.mjs)

## 8. 风险说明

这次修复会把“已有 env proxy 且当前 dispatcher 是 OpenClaw 不识别的 `ProxyAgent`”的情况，统一改造成 `EnvHttpProxyAgent`。

这是有意的：

- `openai-codex` 这条链路本来就要求优先遵循 `HTTP_PROXY/HTTPS_PROXY/ALL_PROXY/NO_PROXY`
- `EnvHttpProxyAgent` 正是 OpenClaw 现有 infra 已支持和已测试的路径
- 不影响 DingTalk Stream 的“仅建连时绕过代理”修复，因为那部分逻辑在钉钉插件里，且与这里的 provider 请求阶段分离
