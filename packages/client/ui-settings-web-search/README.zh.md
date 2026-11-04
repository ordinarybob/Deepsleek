---
description: "dsh Web 客户端插件页上的网页搜索设置页：基于 `web` 命名空间的搜索与抓取提供方列表。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-settings-web-search

[English](README.md) | 中文

## 概述

在侧栏打开**插件**，在官方分组里选择**网页搜索**，即可从 Host 已注册的提供方中选择搜索提供方和抓取提供方。页面暂存所选内容、只在保存时写入。页面只在 Host 服务 `web` 命名空间期间存在。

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

官方分组里的**网页搜索**卡片打开这一页。**搜索提供方**和**抓取提供方**列出 Host 已注册的提供方，例如 `http`（本地抓取）。已注册但当前无法运行的提供方（通常缺少密钥）标记为**当前无法运行，例如缺少密钥**；本页不管理该密钥。Host 未加载但已配置的提供方仍留在列表中，标记为**未加载**，因此保存不会在看不见的情况下替换它。部署未指定提供方时（随附的 base 对搜索即如此），列表提供**自动：唯一可运行的提供方**；选择它即清除覆盖。选择部署自己指定的提供方同样清除覆盖。点击**保存**之前不会写入任何内容；离开页面即丢弃草稿。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

宿主半侧是一个空的 `apply`，只为让本包占一条 Loader 行，客户端模块系统据此送出浏览器半侧。浏览器半侧通过 `ctx.configForms.get` 绑定 `web` 命名空间，在 `WebSearchCardController` 里维护一个 `ui-primitives` 共享的 `SettingsFormModel`。两个提供方列表在 `web` 中暂存 `searchProvider` 和 `fetchProvider`。可选项是 `remote.web.providers()` 报告的提供方，外加 Host 未注册但已配置的提供方（带标记），因此保存不会在看不见的情况下替换它。页面挂载时、打开时以及 `web` 设置节变化时都会重读列表；晚于后一次读取才返回的读取结果会被丢弃。目标值等于组合值时改为暂存重置。页面通过 `ctx.configForms.whileServed` 把 `WebSearchCard` 注册进插件页的 `plugins.item` slot。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [ui-plugin-manager](../ui-plugin-manager/README.zh.md)——插件页以及本页注册进去的 `plugins.item` slot。
- [ui-settings](../ui-settings/README.zh.md)——本页依赖的设置 scope 与"命名空间被服务期间"的监视。
- [ui-primitives](../ui-primitives/README.zh.md)——本页渲染的设置表单模型与字段。
- [web](../../web/web/README.zh.md)——列表写入的提供方选择、列出已注册提供方的 `web` Remote 命名空间，以及决定页面是否出现的命名空间。

-----

<a id="model-experience"></a>
## 模型体验

无，本包是浏览器侧的设置界面，不注册任何模型面。

#### KV 缓存影响

无；本包既不组装也不发送提供方请求。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- **提供方密钥在别处设置**——本页只选择提供方；提供方自己的密钥来自启动环境。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>
