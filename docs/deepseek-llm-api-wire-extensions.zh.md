# DeepSeek 官方 LLM API 协议扩展

[English](deepseek-llm-api-wire-extensions.md) | 中文

本参考说明 [DeepSeek 适配器](../packages/llm/llm-deepseek/README.zh.md)为 `deepseek-official` Messages 请求添加的 HTTP 标头和可选 JSON 字段。`llm-pi-ai` 适配器不使用此扩展注册表。

请求发往 `baseURL` 或 `DEEPSEEK_BASE_URL` 指定的端点，包括自行配置的网关。只提供密钥不会选定端点。扩展位于 `messages`、系统提示词与工具 schema 之外，不改变模型可见的前缀。

## 协议命名空间与版本

| 位置 | 命名方式 | 示例 |
|---|---|---|
| HTTP 字段名 | 小写连字符形式，匹配时不区分大小写 | `user-agent`、`x-deepseek-harness-session-id` |
| 请求体扩展字段 | 蛇形命名，保留 `dsh_` 前缀 | 随附组合未注册任何字段 |

每个正文扩展独立持有自身的 `version`。版本仅适用于包含该字段的对象；不同字段的版本之间不存在兼容或排序关系。JSON 成员顺序不属于协议。

[扩展注册表](../packages/llm/deepseek-llm-api-extensions/README.zh.md)允许每个顶层字段由一个提供方注册，拒绝重复、空白或两端带空白的名称。与基础请求字段冲突时，请求会在派发前失败。插件标头以 `x-deepseek-harness-` 开头，后接以连字符分隔的小写 ASCII 字母与数字。注册表保留 `session-id`、`compact` 和 `user-id` 后缀。适配器不发送 `user-id` 标头。标头值必须含有可见 ASCII 字符，空格和制表符只允许出现在可见字符之间。请求会省略无效的值。

## 请求标头

| 标头 | 出现条件 | 值 |
|---|---|---|
| `user-agent` | 每个提供方 HTTP 请求，包括 Files API 操作 | 采用 `product/version (+url)` 形式的应用身份。默认产品为 `deepseek-harness`。显式设置 `DSH_USER_AGENT_SUFFIX` 时，在注释后追加一个产品标记。 |
| `x-deepseek-harness-session-id` | 携带会话 id 的模型请求 | 确切的请求 `sessionId` 字符串 |
| `x-deepseek-harness-compact` | 用途为 `compaction` 的模型请求 | 字面字符串 `1` |

缺少凭据或端点时不会派发请求。没有 Session 时省略 Session 标头。生成标题和自动审核时不额外添加用途标头。

## 正文扩展事务

适配器先序列化包括确切 `messages` 在内的完整基础正文，再让已注册提供方准备字段。提供方会收到该不可变正文、目标主机名、请求取消信号，以及可选的 `sessionId` 和辅助调用 `purpose`。提供方返回 `undefined` 时，本次请求会省略其字段。

系统将已准备的 JSON 值与提供方持有的状态分离，再将其作为基础字段的顶层同级成员合并，并序列化到同一个 HTTP 正文中。某个贡献方准备失败时，系统在该次请求中省略其字段，且只记录首次失败，其余字段照常发送；与基础字段冲突的字段会阻止请求。合并后的正文无法序列化时，适配器发送不含任何扩展字段的基础正文，跳过接受事务，让贡献方在之后的请求中重发自身状态，并记录被省略的字段名。组合未挂载注册表时，适配器发送未经扩展的基础正文。

已配置端点返回 HTTP 2xx 后，适配器会在读取 SSE 正文之前运行已准备的 `accept()` 事务。传输失败和非 2xx 响应不会接受任何贡献。接受失败会记录告警，但不会使模型请求失败；贡献方会在之后的请求中重发未被接受的状态。接受仅记录端点级 HTTP 成功，不表示 SSE 流已完整结束，也不表示端点已持久化扩展。

随附组合未注册请求体扩展，不发送 Session 日志或包清单。

## 暴露的数据及接收方要求

所选端点可以看到应用身份和显式设置的后缀。启动器默认省略 profile 名。携带 Session id 的请求会通过单独的 `x-deepseek-harness-session-id` 标头发送该值，以保持会话连续性。插件贡献字段时，接收方按每个字段的名称和版本处理。即使没有任何扩展，基础请求也能使用。缺少某字段表示该项扩展未应用于本次请求。
