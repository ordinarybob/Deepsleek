---
description: "为显式配置的 DeepSeek 兼容端点提供 Host 端 API 密钥鉴权。"
kind: "package-group"
---

# account/ — API 密钥鉴权

[English](README.md) | 中文

## 概述

`account/` 组提供 Host 服务，将 API 密钥绑定到已配置的请求目标。凭据存储由 [`credentials/`](../credentials/README.zh.md) 管理。

## 目录

- [包](#packages)
- [相关文档](#related-documentation)
- [开发备注](#dev-note)

-----

<a id="packages"></a>
## 包

| 包 | 角色 | ctx 键 |
|---|---|---|
| [`deepseek-auth/`](deepseek-auth/README.zh.md) | 为插件请求鉴权前核对来源 | `ctx.deepseekAuth` |

-----

<a id="related-documentation"></a>
## 相关文档

- [DeepSeek API 密钥路由](../llm/llm-deepseek-api-key/README.zh.md)——设置端点与密钥引用。
- [凭据](../../docs/subsystems/credentials.zh.md)——本地密钥存储与解析。
- [能力 seam](../../docs/capability-seams.zh.md)——本家族遵循的 Service Definition / Service Provider / Consumer 拆分。

<a id="dev-note"></a>
## 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>
