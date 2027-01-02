---
description: "在插件页中分别选择已注册的网页搜索与网页获取提供方。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-settings-web-search

[English](README.md) | 中文

## 概述

打开**插件 → 网页搜索与获取**，分别选择处理搜索和网页获取的已注册提供方。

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

每个菜单按注册顺序列出 Host 为该能力注册的提供方。提供方可以提供标题和本地化说明。默认组合使用**本机直接获取**来读取网页，并让搜索保持自动选择。

部署未指定提供方时，菜单提供**自动选择**。只有一个提供方可用时，Host 可自动选用它。若有多个可用提供方，请明确选择其中一个。没有注册提供方时，页面会说明该能力不可用的原因。

已保存的提供方被移除后，仍会显示并标记为**未加载**。更改菜单选择后，点击**保存**才会写入设置。恢复到部署选择会清除覆盖值。

连接设置和凭据由各提供方插件管理。打开本页只会读取注册表和设置。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

Host 提供 `web` 时，浏览器将 `WebSearchCard` 注册到 `plugins.item`。一个带修订号检查的设置表单暂存 `searchProvider` 和 `fetchProvider`。控制器在启动时读取 `ctx.remote.web.listProviders()`，并在 `web/providers-changed` 和 `connection/reset` 时刷新。只有最新的响应可以替换选项。刷新失败会保留原列表，并在每个提供方菜单底部提供**重试**，点击后重试文字原位切换为至少显示 800 毫秒的加载动画。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [ui-plugin-manager](../ui-plugin-manager/README.zh.md)——插件页以及本页注册进去的 `plugins.item` slot。
- [ui-settings](../ui-settings/README.zh.md)——本页依赖的设置 scope 与"命名空间被服务期间"的监视。
- [ui-primitives](../ui-primitives/README.zh.md)——本页渲染的设置表单模型与字段。
- [web](../../web/web/README.zh.md)——下拉框使用的提供方选择与提供方列表。

-----

<a id="model-experience"></a>
## 模型体验

无，本包是浏览器侧的设置界面，不注册任何模型面。

#### KV 缓存影响

无；本包既不组装也不发送提供方请求。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- Host 还可以通过 `DSH_WEB_SEARCH_PROVIDER` 或 `DSH_WEB_FETCH_PROVIDER` 选择提供方。菜单显示已保存的配置，可能与环境变量的覆盖值不同。

- 注册只表示提供方已加载。能否处理请求以及凭据是否可用由提供方检查。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>
