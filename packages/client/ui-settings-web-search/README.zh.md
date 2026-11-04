---
description: "dsh Web 客户端插件页上的网页搜索设置页：搜索与抓取提供方列表，以及 DeepSeek API Key、接口地址与每次搜索的上限。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-settings-web-search

[English](README.md) | 中文

## 概述

在侧栏打开**插件**，在官方分组里选择**网页搜索**，即可从 Host 已注册的提供方中选择搜索提供方和抓取提供方，并设置所选 DeepSeek API 的密钥、接口地址和每次搜索的上限。页面暂存输入、只在保存时写入；密钥通过凭据域写入而不进设置文件，其明文从不出现在任何响应里。页面只在 Host 服务 `web-search-deepseek` 命名空间期间存在。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

官方分组里的**网页搜索**卡片打开这一页。**API Key** 每次加载都是空的，只报告是否已配置密钥；未配置时提示仅使用 DeepSeek 账号模型的对话可以通过默认接口地址搜索，因为这类搜索使用账号登录鉴权；留空保存等于保留现有密钥，而当凭据不能从这里写入时（例如由进程环境变量提供的密钥）该控件会被禁用。API 基础地址和当前模式的上限（Messages 的**单次请求最多搜索次数**或 Search API 的**每次搜索结果数**）显示生效值，一旦被覆盖就带**已覆盖**标签和**恢复默认**，清空后保存等于重置。点击**保存**之前不会写入任何内容；离开页面即丢弃草稿。

**搜索提供方**和**抓取提供方**列出 Host 已注册的提供方，例如 `deepseek-official`（DeepSeek Messages 搜索）、`deepseek-search-api` 与 `deepseek-fetch-api`（新版 Web 搜索 API）、`exa` 以及 `http`（本地抓取）。已注册但当前无法运行的提供方（例如缺少 `EXA_API_KEY` 的 Exa）标记为**当前无法运行，例如缺少密钥**；Host 未加载但已配置的提供方仍留在列表中，标记为**未加载**，因此保存不会在看不见的情况下替换它。提示中链接到 DeepSeek 网页搜索与抓取指南，说明新版 API 的功能与计费。选择部署默认值即清除覆盖。只有 Host 同时提供 `web` 命名空间时才显示这两个列表。下方字段随选择变化：选择 Search API（或在其他搜索提供方下选择 Fetch API）且 Host 同时提供 `web-deepseek-api` 时，显示其接口地址、密钥和**每次搜索结果数**（1–50 的整数，默认 10）；选择 Messages 搜索时显示其接口地址、密钥和**单次请求最多搜索次数**；选择其他提供方时不显示 DeepSeek 字段。无效的结果条数会阻止保存。暂存了无效编辑或保存失败时列表不可用，以免它们隐藏的字段不再可见。更换选择时分别保留各 API 的基础地址。**Messages API 基础地址**与 **Search / Fetch API 基础地址**标签标明当前协议，提示说明应包含的前缀和程序追加的操作路径。一次保存先写入提供方设置再写入选择，因此某一节被拒绝时选择不会保存。API 行为见 [web-search-deepseek](../../web/web-search-deepseek/README.zh.md#use-this-package) 和 [web-deepseek-api](../../web/web-deepseek-api/README.zh.md#use-this-package)。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

宿主半侧是一个空的 `apply`，只为让本包占一条 Loader 行，客户端模块系统据此送出浏览器半侧。浏览器半侧通过 `ctx.configForms.get` 绑定 `web`、`web-search-deepseek` 和 `web-deepseek-api` 命名空间，在 `WebSearchCardController` 里为每个命名空间维护一个 `ui-primitives` 共享的 `SettingsFormModel`。两个提供方列表在 `web` 中暂存 `searchProvider` 和 `fetchProvider`。可选项是 `remote.web.providers()` 报告的提供方，外加 Host 未注册但已配置的提供方（带标记），因此保存不会在看不见的情况下替换它；页面挂载时、打开时以及 `web` 设置节变化时都会重读列表。目标值等于组合值时改为暂存重置。密钥是选择表单里唯一的密文控件：写入走 `remote.credentials.set`，引用名取自当前所选 API 设置节的 `apiKeyEnv`（未指定时为 `DEEPSEEK_API_KEY`），是否成功由 `remote.credentials.describe` 回读判定。某个 scope 变化时、所选提供方换到命名了另一个引用的设置节时、以及 Host 对所监视引用发出 `credentials/reference-updated` 时，控制器都会重读凭据，因为在模型页写入的密钥不会改变任何设置节。页面通过 `ctx.configForms.whileServed` 把 `WebSearchCard` 注册进插件页的 `plugins.item` slot。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [ui-plugin-manager](../ui-plugin-manager/README.zh.md)——插件页以及本页注册进去的 `plugins.item` slot。
- [ui-settings](../ui-settings/README.zh.md)——本页依赖的设置 scope 与"命名空间被服务期间"的监视。
- [ui-primitives](../ui-primitives/README.zh.md)——本页渲染的设置表单模型与字段。
- [credentials](../../credentials/README.zh.md)——密钥写入所经的凭据引用 seam。
- [web-search-deepseek](../../web/web-search-deepseek/README.zh.md)——其命名空间决定页面是否出现的 Messages 搜索提供方。
- [web-deepseek-api](../../web/web-deepseek-api/README.zh.md)——列表提供的 Search 与 Fetch API 提供方。
- [web](../../web/web/README.zh.md)——列表写入的提供方选择，以及列出已注册提供方的 `web` Remote 命名空间。

-----

<a id="model-experience"></a>
## 模型体验

无，本包是浏览器侧的设置界面，不注册任何模型面。

#### KV 缓存影响

无；本包既不组装也不发送提供方请求。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- **只编辑命名空间的三个字段**——提供方的模型、API 版本和 token 预算保持组合值不变；本页只编辑密钥、接口地址和搜索次数。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>
