---
description: "DeepSeek API-key authentication, model discovery, and the official model listing."
kind: "package-reference"
---

# @deepseek-ai/dsh-llm-deepseek-api-key

[English](README.md) | 中文

## 概述

为 `deepseek-official` 注册鉴权、模型发现和官方模型列表。通过 [llm-deepseek](../llm-deepseek/README.zh.md) 共用 Messages 请求实现；本包拥有凭据解析、目录可用性判断和模型准入。

[`ctx.deepseekAuth`](../../account/deepseek-auth/README.zh.md) 只会为配置地址同源的 Messages、Files 和模型列表请求提供 `x-api-key`。仅设置密钥不会选定目标。

## 目录

- [使用此包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

<a id="use-this-package"></a>
## 使用此包

将 `baseURL` 或 `$DEEPSEEK_BASE_URL` 设为兼容 Messages 的端点，显式配置优先。未提供端点时，提供方目录会报告缺少端点。此时设置 API 密钥可离线查看目录，请求在本地以 `INVALID_CONFIG` 失败。

`apiKeyEnv` 默认为 `DEEPSEEK_API_KEY`。[凭据辅助函数](../../credentials/credentials/README.zh.md) 优先使用挂载的凭据存储，否则读取启动环境。缺少密钥时会隐藏模型，已设置端点的路由在请求时报告 `MISSING_CREDENTIAL`。无效密钥会引发 `INVALID_CREDENTIAL`，并指出设置命名空间和凭据引用。密钥更改在下次查找时生效。

```yaml
- name: '@deepseek-ai/dsh-deepseek-auth'
- id: llm-deepseek
  name: '@deepseek-ai/dsh-llm-deepseek-api-key'
  config:
    baseURL: https://gateway.example/anthropic
    reasoningEffort: high
    apiKeyEnv: DEEPSEEK_API_KEY
```

每次请求同时固定端点和密钥引用，设置更改在后续请求中生效。如果目标来源不同或 URL 内嵌凭据，服务会跳过凭据查找，不返回密钥。

`models` 是该 provider 独立的可配置目录；默认值和协议能力来自共享传输包。当 `models` 等于内置目录、且 Messages 的 origin 是官方 API `https://api.deepseek.com` 时，路由改为提供官方 `GET https://api.deepseek.com/models` 列表。列表请求用 `x-api-key` 携带 API key，带上 harness 的 `User-Agent`，并拒绝重定向；没有 API key 时不发任何请求。来源检查忽略 Messages 路径，对 `baseURL` 和 `$DEEPSEEK_BASE_URL` 一视同仁。使用其他来源时，路由直接提供 `models`，不请求列表。目录判断不探测推理端点。

第一次访问会等待列表，最长 `modelsTimeoutMs`。经过 `modelsMaxAgeMs`（默认十分钟）后，下一次访问会直接返回缓存目录，并触发一次后台刷新。API 密钥路由不会在空闲时轮询。获取失败或得到空列表时保留上一份列表及其角标；还没有加载到任何列表时，路由提供当前版本内置的目录（`deepseek-flash` 与 `deepseek-v4-pro`）。列表请求返回 HTTP 401 只让这一次加载失败。每次改变缓存列表的加载、连续失败中的第一次失败及其退回的目录、每个因声明无法读取或不可用而被隐藏的列表条目，以及每个被丢弃的角标，都会以 `[llm-deepseek-api-key]` 标签写到 stderr；stdout 保留给协议消息，且不记录任何密钥。列表变化时发出 `llm/models-updated`，已打开的选择器会重新加载，无需刷新页面。省略角标元数据或将其设为 `null` 会清除旧角标，无需单独的清除操作。插件卸载会停止刷新并等待进行中的加载结束。

服务返回的列表会与内置目录合并。若列表中的模型与当前版本不兼容，会在推理前以 `CLIENT_UPGRADE_REQUIRED` 或 `MODEL_UNSUPPORTED` 失败。列表中未出现的模型 id 会直接传递。

与内置目录不同的 `models` 列表会替换整个目录，并停止请求列表；模型页把编辑后的目录存在这里。删除这个列表（即模型页上的**恢复默认**）后，路由重新使用列表，即使缓存的列表尚未过期，下一次访问也会重新加载。与内置目录完全相同的列表视为未自定义。

| 字段 | 默认值 | 含义 |
|---|---|---|
| `modelsTimeoutMs` | `5,000` | 单次列表请求以及首次访问等待的上限 |
| `modelsMaxAgeMs` | `600,000` | 自上次加载结束起至少等待这么久，下一次访问才会刷新列表或重试失败的加载。`0` 表示每次访问都刷新。 |

设置命名空间采用 Cordis 条目 id，无条目时采用插件名。产品配置使用 `llm-deepseek`。

<a id="understand-the-implementation"></a>
## 理解实现

API key 的读取经由 `ctx.deepseekAuth`：它按路由的 `apiKeyEnv` 引用读取密钥，并检查密钥能否放进 HTTP 请求头；本插件把不可用的密钥报告为 `INVALID_CREDENTIAL`，共享传输层不读取任何凭据。注册和监听随插件生命周期释放，释放时会中止进行中的列表请求。共享 Host 绑定提供附件访问、请求扩展和重试策略的原子更新；本包只注册自己的路由，并通过传输层的 `connect` 与 `admit` 钩子接入列表目录和门控。列表请求、缓存和目录解析来自共享传输包；缓存只在内存中，以端点和 API key 的 SHA-256 为键，因此换一个 key 会加载它自己的列表。一个 `loader/volatile-update` 监听器在路由开始或停止使用列表时丢弃缓存的列表。

<a id="further-exploration"></a>
## 进一步探索

[LLM streaming](../../../docs/subsystems/llm-streaming.zh.md) · [Messages](../llm-deepseek/README.zh.md)

<a id="model-experience"></a>
## 模型体验

### 已鉴权的模型请求

#### What the model sees

`deepseek-official` 请求不包含本插件添加的模型可见文本；请求由共享 Messages 传输序列化。

#### Token effect

鉴权、目录过滤和列表都不增加输入 token。所使用的列表决定每个模型的上下文窗口和默认输出上限，每次请求记录的上下文和请求头会写明这些值。

#### KV Cache effect

凭据与目录可用性不进入模型输入；协议传输拥有请求前缀的序列化。列表改变某个模型的 system prompt 模式或工具更新模式时，之后的 system prompt 更新或工具更新的序列化方式随之改变。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- 配置的目录是配置元数据，不验证远端是否接受模型；实际调用仍可能失败。
- 路由使用列表时，模型页显示的仍是内置目录，因此只有列表提供的模型只出现在模型选择器中。在模型页编辑目录会保存页面上显示的行，这类模型会消失，直到点**恢复默认**。
- 自定义的目录收不到列表之后新增的模型。
- 是否自定义按当前版本的内置目录判断：保存的 `models` 列表若等于旧版本的内置目录，内置目录变化后就算作自定义，不再跟随列表，直到点**恢复默认**。
- 列表缓存只在内存中；没有网络的启动会一直提供内置目录，直到加载到列表。
- Web 模型选择器在连接时加载目录。此后服务端列表若有变化，模型查询刷新缓存后，插件会发出 `llm/models-updated`，选择器随即更新。
- 当前版本不能用任何已列出的模型时，路由不提供模型。

<a id="dev-note"></a>
### 开发备注

注册与鉴权的测试也覆盖共享传输包中的 Loader 组合场景。
