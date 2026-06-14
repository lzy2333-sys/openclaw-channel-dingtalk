# DingTalk OpenClaw Reply Entrypoint Audit Report

## 1. 是否找到正式回复入口

已找到。

正式入口不是 `scripts/dingtalk-stream-monitor.mjs`，也不是任何 smoke/test 脚本。  
正式入口是 OpenClaw 加载本插件后，由插件的 `gateway` 启动账户级 Stream client，并在收到机器人 callback 后进入统一 reply pipeline。

## 2. 正式链路

### 2.1 插件注册入口

- `index.ts`
  - `defineChannelPluginEntry(...)`
  - `plugin: dingtalkPlugin`
  - `setRuntime: setDingTalkRuntime`

这说明本仓库不是独立 AI 进程，而是被 OpenClaw host runtime 加载的 channel plugin。

### 2.2 钉钉 callback 接收入口

- `src/channel.ts`
  - `createStreamClient()`
  - `registerCallbackListener(TOPIC_ROBOT, ...)`
  - 收到 callback 后先 `socketCallBackResponse(messageId, { success: true })`
  - 然后调用 `handleDingTalkMessage(...)`

这是正式的“钉钉 Stream -> OpenClaw 插件”入口。

### 2.3 OpenClaw / AI / Codex / Runtime 调用入口

- `src/inbound-handler.ts`
  - `const rt = getDingTalkRuntime()`
  - `await rt.channel.reply.dispatchReplyWithBufferedBlockDispatcher(...)`

这一步就是把 DingTalk 入站消息交给 OpenClaw host runtime 的统一 reply dispatcher。  
插件本身不直接实现 Codex/OpenAI/Reasonix 登录和推理，而是调用宿主 runtime。

### 2.4 回复发回钉钉的正式出口

- `src/send-service.ts`
  - `sendBySession(...)`
  - `sendMessage(...)`

其中：

- 有 `sessionWebhook` 时，优先走 `sendBySession(...)`
- 没有 `sessionWebhook` 时，走主动发送接口

对“正常聊天回复”来说，正式主路径是 `sessionWebhook`。

## 3. 入口脚本或命令是什么

从这个仓库和文档看，正式运行入口不是 `node scripts/...`，而是：

```bash
openclaw gateway restart
```

前提是：

- DingTalk 插件已安装并启用
- `~/.openclaw/openclaw.json` 已配置该 channel
- OpenClaw host 本身已正常运行

这个命令会让 OpenClaw 重新加载插件并启动正式 gateway/account Stream 连接。

## 4. 是否需要环境变量

### 4.1 对这个插件的正式回复链路

不依赖本仓库额外脚本环境变量。  
正式链路主要读：

- `openclaw.json`
- OpenClaw host runtime 注入的 `PluginRuntime`

### 4.2 对 OpenClaw host / 模型提供方

可能需要，但那是 OpenClaw 宿主层的要求，不是这个插件直接要求的。

## 5. 是否依赖 Codex 登录态 / OpenAI API key / Reasonix

这个插件仓库里没有直接调用 Codex/OpenAI/Reasonix SDK 的正式代码。  
它依赖的是：

- OpenClaw host runtime
- OpenClaw 当前配置的 reply provider / model / 登录态

因此结论是：

- `dingtalk-src` 插件本身：不直接依赖 `OPENAI_API_KEY` 或 Reasonix SDK
- 正式自动回复能否工作：取决于 OpenClaw host 当前是否已经有可用的 provider

如果你的 OpenClaw 主环境当前就是用 Codex 登录态在回复别的 channel，那么 DingTalk 也会复用那套宿主能力。  
如果主环境是 OpenAI API key 或 Reasonix provider，也同理由宿主决定。

## 6. 是否使用 sessionWebhook 回复

是。

从代码看，正常入站消息的正式回复主路径是：

- `src/channel.ts` 收到 callback
- `src/inbound-handler.ts` 拿到 `data.sessionWebhook`
- `send-service.ts` 在有 `sessionWebhook` 时优先 `sendBySession(...)`

所以正式“聊天回复”主路径就是 `sessionWebhook`。

## 7. package.json / scripts 结论

`package.json` 里没有“正式 AI 回复入口脚本”。

现有 scripts 主要是：

- monitor
- smoke
- verify
- 审计/诊断

没有任何一个脚本是“收到消息后调用 OpenClaw runtime 并自动回复”的正式替代品。

## 8. 下一步你应该运行哪条命令让 studio 真正自动回复

如果插件已安装、配置已生效，并且 OpenClaw 宿主已有可用的模型/provider，那么下一步应运行：

```bash
openclaw gateway restart
```

然后直接在钉钉里给 `studio` 发消息。  
真正负责自动回复的是 OpenClaw gateway 里的正式插件链路，不是 monitor 脚本。

## 9. 如果没有现成入口，最小应该改哪个脚本

当前其实已经有现成正式入口，不需要把 `dingtalk-stream-monitor.mjs` 升级成自动回复脚本。

如果强行做“最小脚本改造”，理论上最接近的起点是：

- `scripts/dingtalk-test-one-channel-from-openclaw.mjs`

原因：

- 它已经按 OpenClaw 配置读取 channel
- 已经能稳定收 callback 并 ACK
- 比 monitor 更接近你当前联调目标

但这仍然不是推荐路线，因为真正的 OpenClaw runtime dispatcher 依赖宿主注入的 `PluginRuntime`，而不是脚本里简单 `import` 就能安全代替。

## 10. 最终判断

正式回复入口已经存在，而且就在正式插件链路里：

- `index.ts`
- `src/channel.ts`
- `src/inbound-handler.ts`
- `src/send-service.ts`

你现在不该继续跑 monitor 来验证“自动回复”。  
下一步应直接启动正式 OpenClaw gateway，让 `studio` 走正式插件链路。
