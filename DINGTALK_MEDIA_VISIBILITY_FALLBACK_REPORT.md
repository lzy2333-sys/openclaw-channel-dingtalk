# DingTalk Media Visibility Fallback Report

## 修改文件

本次兜底机制核心改动集中在这些文件：

- `src/media-utils.ts`
  - 新增发送前校验与 outbound 复制。
  - 新增 `prepareOutboundMediaAttachment()`。
- `src/send-service.ts`
  - 新增媒体发送日志。
  - 新增最新媒体记录持久化。
  - 新增 `sendStrictMediaOnlyFallback()`。
  - 新增 `resendLatestMediaAsAttachmentOnly()`。
- `src/inbound-handler.ts`
  - 在最终回复包含 `MEDIA:` 且解析为视频时，正常发送后再触发一次 strict media-only fallback。
- `src/channel.ts`
  - 增加人工复发入口 `resendLatestMediaAsAttachmentOnly`。
- `src/types.ts`
  - 给发送选项增加 `sendMode` 和 `visibleVerified`。

本次补充的测试文件：

- `tests/unit/media-utils.test.ts`
- `tests/unit/send-service-media.test.ts`
- `tests/unit/inbound-handler.test.ts`
- `tests/unit/message-actions.test.ts`

说明：

- `src/reply-media-directives.ts`
- `src/reply-strategy-markdown.ts`
- `src/reply-strategy-card.ts`

这三处承担 `MEDIA:` 解析与剥离，当前 worktree 里已经存在对应改动，本轮发送层兜底直接复用了这条链路，没有再去改 studio prompt 或视频生成逻辑。

## 发送链路

当前发送链路是：

1. `reply-strategy-markdown.ts` / `reply-strategy-card.ts`
   - 通过 `extractMediaDirectives()` 识别最终回复中的 `MEDIA:/abs/path.mp4`。
   - 把 `MEDIA:` 行从文本正文里剥离。
2. `inbound-handler.ts`
   - `deliverMediaAttachments()` 负责把媒体 URL/路径准备成可发附件。
   - 普通文本继续走 `sendMessage()`。
   - 视频附件先走正常媒体发送，再补一条 strict media-only fallback。
3. `send-service.ts`
   - `sendProactiveMedia()` / `sendBySession()` 负责真正调用钉钉 API。
   - `sendStrictMediaOnlyFallback()` 负责单独发纯附件。
   - `resendLatestMediaAsAttachmentOnly()` 负责人工重发最近一次媒体附件。
4. `media-utils.ts`
   - `prepareOutboundMediaAttachment()` 负责源文件校验、复制到 outbound、size 对比、sha256 计算。
   - `uploadMedia()` 负责上传钉钉媒体。

## MEDIA 如何解析

`MEDIA:` 的解析在 `src/reply-media-directives.ts`：

- 正则：`^\s*MEDIA:(.+?)\s*$`
- 规则：`MEDIA:` 必须单独占一行。
- 结果：
  - 解析出的媒体路径进入 `mediaUrls`
  - 其余正文保留为 `text`
  - 最终发送时不再把附件路径混进 markdown 文本

## normal send 和 strict media-only fallback 的区别

`normal_media`：

- 仍按原回复流程发送。
- 文本回复和媒体附件分开发。
- 对视频附件，发送前会先做：
  - 源文件存在
  - 文件大小大于 0
  - 扩展名必须是 `.mp4`
  - MIME 识别为 `video/mp4`
  - 复制到 `~/.openclaw/media/outbound/`
  - outbound 文件仍存在且大小与源文件一致
  - 记录 sha256

`strict_media_only_fallback`：

- 在 `normal_media` 成功后，如果 `visibleVerified !== true`，额外再发一次纯附件消息。
- 这次不混 markdown，不混富文本，不把附件塞进正文。
- 当前实现优先发附件本体：
  - 有 `sessionWebhook` 时走 session attachment-only
  - 没有 `sessionWebhook` 时走 proactive attachment-only

## 发送日志

每次媒体发送现在都会写一条 `DingTalk][MediaDelivery]` 日志，字段包含：

- `sourcePath`
- `outboundPath`
- `sizeBytes`
- `sha256`
- `deliverySucceeded`
- `messageId`
- `processQueryKey`
- `outTrackId`
- `cardInstanceId`
- `sendMode`

同时会把最近一次媒体附件记录到：

- `dingtalk-latest-media-attachment.json`

供 `resendLatestMediaAsAttachmentOnly` 直接复发。

## 人工复发入口

已增加明确入口：

- channel action: `resendLatestMediaAsAttachmentOnly`
- outbound method: `resendLatestMediaAsAttachmentOnly`

用途：

- 当用户反馈“钉钉里看不到附件”时，直接重发最近一次媒体文件
- 重发模式固定为 `strict_media_only_fallback`

## 测试命令

已执行：

```bash
pnpm test tests/unit/media-utils.test.ts tests/unit/send-service-media.test.ts tests/unit/inbound-handler.test.ts tests/unit/message-actions.test.ts
```

额外尝试过：

```bash
pnpm type-check
```

## 测试结果

单测结果：

- 4 个测试文件通过
- 201 个测试通过

覆盖点对应需求如下：

- Case A：普通 `MEDIA` 回复
  - `tests/unit/inbound-handler.test.ts`
  - 验证正常视频发送后，会再补一次 strict attachment-only fallback
- Case B：`deliverySucceeded=true` 且 `visibleVerified=false`
  - `tests/unit/send-service-media.test.ts`
  - 验证 fallback 触发条件
- Case C：文件不存在
  - `tests/unit/media-utils.test.ts`
  - 明确报错，不假装成功
- Case D：文件 size=0
  - `tests/unit/media-utils.test.ts`
  - 阻止发送
- Case E：成功复制 outbound，校验 sha256 和 size
  - `tests/unit/media-utils.test.ts`

`pnpm type-check` 未作为通过门禁：

- 当前环境缺少 `openclaw/plugin-sdk/*` peer dependency 解析
- 报错属于仓库环境依赖问题，不是本次改动引入的发送逻辑错误

## 下一步人工验证

请在真实钉钉里做一次视频回复验证，重点看两条内容：

1. 正常文本回复是否先到达。
2. 随后是否出现一条独立的纯附件消息。

人工确认目标：

- 用户最终能在钉钉里看到那条用于兜底的“视频文件见附件”语义上的独立附件消息。
- 即使第一次正常出站 `deliverySucceeded=true`，第二次 strict attachment-only resend 也能稳定可见。
