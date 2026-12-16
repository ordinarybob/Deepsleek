---
description: "为调用已配置的 DeepSeek 兼容端点的插件提供 API 密钥鉴权。"
kind: "package-reference"
---

# @deepseek-ai/dsh-deepseek-auth

[English](README.md) | 中文

## 概述

`ctx.deepseekAuth` 先核对请求目标与显式配置的 HTTP(S) 来源，再为 Host 插件解析 API 密钥。服务不发送网络请求，也不保存密钥。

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

调用 DeepSeek API 的插件向本服务索取一次请求的凭据。请求由插件自己发送，失败的措辞也由插件自己决定。

### 为请求鉴权

将本服务与 [API 密钥路由](../../llm/llm-deepseek-api-key/README.zh.md) 一起挂载。路由登记当前的 `baseURL` 和密钥引用。没有路由时，插件须提供连接，或在启动环境中设置 `DEEPSEEK_BASE_URL`。默认密钥引用为 `DEEPSEEK_API_KEY`。单独设置密钥不会选定目标。

```ts
import type { DeepSeekAuth } from '@deepseek-ai/dsh-deepseek-auth'

export async function sendMessage(service: DeepSeekAuth, body: string) {
  const auth = await service.authorize({
    consumer: 'example',
    accepts: ['api-key'],
    destination: { path: '/v1/messages' },
    apiKeyHeaders: ['x-api-key'],
  })
  if (!auth) return
  return fetch(auth.endpoint, { method: 'POST', headers: auth.headers, body, redirect: 'error' })
}
```

路径相对于部署的来源。若网关使用路径前缀，应通过 `destination.url` 传入完整 URL。服务核对协议、主机与端口，并排除内嵌凭据。按原样使用返回的端点，拒绝重定向，请求头只留在 Host 端。省略 `apiKeyHeaders` 时使用 Bearer 鉴权。

### 可能出错的地方

- 没有合适的端点或密钥时返回 `undefined`。限定使用其他凭据种类的请求无法使用 API 密钥。
- `UNRESOLVED_CONNECTION` 表示部署设置无效，`INVALID_CREDENTIAL` 表示密钥无法作为请求头使用。凭据存储错误会向上传递。
- 重复连接路由会抛出 `DUPLICATE_CONNECTION`。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

本节解释服务背后的设计决策；可观察的行为见[使用本包](#use-this-package)。

### 设计理念

`candidates()` 在查找凭据之前核对请求目标。请求级 `connections` 快照优先于已登记的路由，后者优先于启动环境。路由可为每次请求固定设置，避免热更新将新密钥与旧端点配对。

### 源码地图

| 文件 | 职责 |
|---|---|
| [`src/index.ts`](src/index.ts) | 连接生命周期、请求目标检查、凭据查找、`DeepSeekAuthError` |
| [`src/types.ts`](src/types.ts) | 请求、连接、候选与授权的类型 |

### 生命周期

`connect()` 返回的清理函数移除路由连接。每次 `resolve()` 都会读取当前凭据。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [DeepSeek API 密钥路由](../../llm/llm-deepseek-api-key/README.zh.md)——设置与模型发现。
- [凭据引用 seam](../../credentials/credentials/README.zh.md)——密钥引用如何读取与检查。

-----

<a id="model-experience"></a>
## 模型体验

无，因为本服务向 Host 插件释放请求头，不向模型请求的内容贡献任何东西。模型读到的失败文案由它的消费方措辞。

#### KV Cache 影响

不失效；没有凭据进入请求前缀。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

这些限制说明本包在何时不适用或需要特别注意。它们是当前的包约束，不是任务积压。

- **单一路由连接**——使用独立密钥与端点的插件须随请求传入自己的连接。
- **不校验凭据**——`configured()` 只报告是否存在，所以错误的密钥在目标拒绝它之前都算已配置。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>
