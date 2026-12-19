# 4. 事件

[English](04-events.md) | 中文

服务支持直接调用；**事件**让插件无需知道有哪些插件正在监听，就能发出通知。harness 使用事件处理工具结果、模型请求和审批决定等交互。

## 声明、发出与监听

在 `tmp/cordis-tutorial` 中创建 `stats.ts`，定义一个在每次更新时发出事件的计数服务：

```ts
import { Service, type Context } from '@deepseek-ai/cordis'

declare module '@deepseek-ai/cordis' {
  interface Context {
    stats: StatsService
  }
  interface Events {
    'stats/report'(name: string, count: number): void
  }
}

export class StatsService extends Service {
  private counts = new Map<string, number>()

  constructor(ctx: Context) {
    super(ctx, 'stats')
  }

  bump(name: string) {
    const next = (this.counts.get(name) ?? 0) + 1
    this.counts.set(name, next)
    this.ctx.emit('stats/report', name, next)
  }
}

export const name = 'stats'

export function apply(ctx: Context) {
  ctx.plugin(StatsService)
}
```

`interface Events` 合并与第 3 章的 `interface Context` 合并在事件系统中相互对应：它声明事件名称及其监听器签名，因此 `ctx.emit` 和 `ctx.on` 都具有完整类型。`namespace/action` 命名约定让扁平的事件命名空间保持易读。

创建 `reporter.ts`：

```ts ignore-check
import type { Context } from '@deepseek-ai/cordis'
import type {} from './stats.ts'

export const name = 'reporter'
export const inject = ['stats']

export function apply(ctx: Context) {
  ctx.on('stats/report', (name, count) => {
    console.log(`[stats] ${name} -> ${count}`)
  })
  ctx.stats.bump('tool_call')
  ctx.stats.bump('tool_call')
  ctx.stats.bump('prompt')
}
```

`import type {} from './stats.ts'` 行不会在运行时导入任何内容；它的作用是让 TypeScript 看到声明合并。组合并运行：

```yaml
- name: './stats.ts'
- name: './reporter.ts'
```

```
[stats] tool_call -> 1
[stats] tool_call -> 2
[stats] prompt -> 1
```

由于 `ctx.on()` 会注册 effect，卸载插件时会自动移除监听器，无需手动调用 `removeListener`。

## 分发模式

`emit` 是 5 种分发模式之一。事件采用哪种模式是其约定的一部分，决定了监听器能否返回值、能否并发运行，以及能否彼此短路：

| 模式 | 调用 | 语义 |
|---|---|---|
| emit | `ctx.emit(name, ...args)` | 同步广播；不会等待或收集返回的 promise 与值。 |
| parallel | `await ctx.parallel(name, ...args)` | 所有监听器并发运行，并一同等待。 |
| serial | `await ctx.serial(name, ...args)` | 监听器按顺序运行并等待；第一个非 `null`/`false`/`undefined` 返回值胜出，并停止后续监听器。 |
| bail | `ctx.bail(name, ...args)` | serial 的同步版本。 |
| waterfall（瀑布式事件） | `ctx.waterfall(name, ...args, next)` | 环绕中间件，见下文。 |

每个 harness 事件都会在其所属[子系统页面](../subsystems/core.zh.md)自动生成的参考文档中记录其模式。

## waterfall：转换或短路

waterfall 是用于拦截的分发模式。每个监听器都会收到事件参数和一个 `next()` continuation。监听器可以转换 `next()` 的返回值。它也可以不调用 `next()` 就直接返回，从而停止链条的其余部分。Cordis 文档把这种停止称为否决。创建 `waterfall-demo.ts`：

```ts
import type { Context } from '@deepseek-ai/cordis'

declare module '@deepseek-ai/cordis' {
  interface Events {
    'demo/transform'(input: string, next: () => Promise<string>): Promise<string>
  }
}

export const name = 'waterfall-demo'

export function apply(ctx: Context) {
  // Listener 1: wrap the downstream result.
  ctx.on('demo/transform', async (input, next) => {
    const downstream = await next()
    return downstream.toUpperCase()
  })

  // Listener 2: short-circuit when it owns the decision.
  ctx.on('demo/transform', async (input, next) => {
    if (input.includes('blocked')) return '** blocked **'
    return next()
  })

  void (async () => {
    console.log(await ctx.waterfall('demo/transform', 'hello', async () => 'hello'))
    console.log(await ctx.waterfall('demo/transform', 'blocked words', async () => 'blocked words'))
  })()
}
```

让 `cordis.yml` 只指向该文件并运行：

```
HELLO
** BLOCKED **
```

在第二次调用中，监听器 1 先运行。它调用 `next()`，`next()` 再运行监听器 2。监听器 2 看到 `blocked`，不调用 `next()` 就直接返回，因此传给 `ctx.waterfall` 的默认回调从未运行。随后监听器 1 把替换消息转换为大写。

本仓库有一条常设规则：**只负责观察或标注的 waterfall 监听器必须调用 `next()`**（[waterfall 语义](../cordis-primer.zh.md#cordis-waterfall-semantics)）。不调用 `next()` 就返回总会停止链条，所以只应有意这样做。如果日志监听器忘记调用 `next()`，它后面的监听器和默认回调都不会运行，而且没有任何提示。

harness 使用 waterfall 处理协作插件可以包装或回答的决策：[`agent/pre-step`](../subsystems/core.zh.md#agentpre-step--waterfall) 允许插件拒绝拟议步骤或替换其输入，[`approval/request`](../subsystems/approval.zh.md#approvalrequest--waterfall) 允许策略代替用户作答。

下一章：[配置](05-config.zh.md)：来自 `cordis.yml` 的插件选项。

[![](https://img.shields.io/badge/powered_by-Deepsleek-0a5fb6?style=flat-square&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjYgLTE0IDQ0NCA0NDQiIGZpbGw9Im5vbmUiPjxwYXRoIGQ9Ik0yMzEgMjZMNDA0IDgyTDM5OCAyMzZMMjQyIDM4OEw3OCAyMzZMNTYgODJaIiBmaWxsPSIjMDExYzQwIiBzdHJva2U9IiMyMGU2ZjMiIHN0cm9rZS13aWR0aD0iNDAiIHN0cm9rZS1saW5lam9pbj0icm91bmQiLz48cGF0aCBkPSJNOTIgMTA2Qzk4IDEwNiAxMTAgMTA1IDExOSAxMDdDMTI5IDEwOCAxNDMgMTEyIDE1NCAxMTVDMTY0IDExOSAxNzUgMTI0IDE4NCAxMjhDMTkyIDEzMiAyMDEgMTM4IDIwNiAxNDFDMjA5IDE0MyAyMTYgMTQ5IDIxNiAxNDlDMjE2IDE0OSAyMTIgMTUxIDIxMSAxNTBDMjA3IDE0OCAxOTMgMTM4IDE4OSAxMzVDMTg4IDEzNSAxODYgMTM0IDE4NSAxMzVDMTg0IDEzNSAxODAgMTQwIDE4MCAxNDBDMTgwIDE0MCAxOTQgMTUyIDE5NCAxNTJDMTk0IDE1MiAxOTIgMTU2IDE5MiAxNTZDMTkyIDE1NiAxODggMTU1IDE4NiAxNTZDMTgxIDE1OCAxNjcgMTY0IDE1OSAxNjlDMTQ4IDE3NiAxMTkgMTk5IDExOSAxOTlDMTE5IDE5OSAxMjMgMTg4IDEyNCAxODJDMTI0IDE3NiAxMjMgMTY4IDEyMSAxNjFDMTE4IDE1MyAxMTMgMTQzIDEwNyAxMzVDMTAwIDEyNyA4MiAxMTAgODIgMTEwQzgyIDExMCA4MiAxMDggODMgMTA4Qzg1IDEwNyA4OSAxMDYgOTIgMTA2Wk0yNjIgMTQxQzI3OCAxNDAgMzAwIDE0MCAzMTUgMTQxQzMyNyAxNDEgMzQwIDE0MyAzNTEgMTQ1QzM2MiAxNDYgMzc4IDE1MCAzODQgMTUxQzM4NiAxNTEgMzg4IDE1MSAzODkgMTUxQzM5MSAxNDkgMzk2IDE0NCAzOTYgMTQ0QzM5NiAxNDQgNDA0IDE0OSA0MDcgMTUwQzQwOSAxNTAgNDEzIDE0NyA0MTMgMTQ3QzQxMyAxNDcgNDExIDE1MSA0MTIgMTUzQzQxMyAxNTUgNDE1IDE1OCA0MTggMTYwQzQyMyAxNjIgNDM1IDE2NSA0MzkgMTY3QzQ0MSAxNjggNDQzIDE3MiA0NDMgMTcyQzQ0MyAxNzIgNDM3IDE4NSA0MzQgMTkxQzQzMSAxOTYgNDI3IDIwMSA0MjQgMjA2QzQxNiAyMTQgMzk5IDIzNCAzOTEgMjQyQzM4NyAyNDYgMzgyIDI1MCAzNzYgMjU0QzM2NyAyNjAgMzUxIDI3MSAzMzcgMjc4QzMyMyAyODQgMzAyIDI5MCAyOTQgMjk0QzI5MiAyOTUgMjg5IDMwMCAyODkgMzAwQzI4OSAzMDAgMjk4IDMxMyAzMDAgMzE2QzMwMCAzMTcgMzAxIDMxOCAzMDEgMzE5QzMwMCAzMjAgMjk4IDMyMiAyOTggMzIyQzI5OCAzMjIgMjgzIDMwMiAyNzQgMzAwQzI2NSAyOTggMjUwIDMwNiAyNDMgMzA4QzIzOSAzMDkgMjM0IDMxMCAyMzAgMzEyQzIyNiAzMTQgMjIyIDMxNiAyMTkgMzE5QzIxNiAzMjEgMjE0IDMyMyAyMTIgMzI2QzIxMCAzMjkgMjA4IDMzMiAyMDcgMzM1QzIwNyAzMzkgMjA3IDM0MyAyMDggMzQ3QzIwOSAzNTEgMjEyIDM1NyAyMTIgMzU3QzIxMiAzNTcgMjA2IDM2MyAyMDUgMzY1QzIwMyAzNjcgMjAyIDM3MCAyMDMgMzcyQzIwNyAzNzcgMjI3IDM5OCAyMjcgMzk4QzIyNyAzOTggMjEzIDM5MCAyMDYgMzg2QzE5OSAzODIgMTg2IDM3MSAxODYgMzcxQzE4NiAzNzEgMTg5IDM2NyAxODkgMzY2QzE4OSAzNjUgMTg3IDM2NCAxODcgMzYzQzE4NyAzNjIgMTkwIDM1OCAxOTAgMzU4QzE5MCAzNTggMTY0IDM0MCAxNTYgMzM0QzE1MSAzMjkgMTQ1IDMyMyAxNDIgMzE5QzEzOSAzMTYgMTM0IDMwOCAxMzQgMzA4QzEzNCAzMDggMTM2IDMwNSAxMzYgMzA1QzEzNiAzMDUgMTM5IDMwNSAxNDAgMzA1QzE0NSAzMDMgMTYwIDI5OSAxNjcgMjk2QzE3MyAyOTQgMTc5IDI5MSAxODMgMjg4QzE4NyAyODQgMTk0IDI3NiAxOTQgMjc2QzE5NCAyNzYgMTg4IDI3MCAxODggMjcwQzE4OCAyNzAgMTQ5IDI4OCAxNDAgMjkyQzEzOCAyOTMgMTM2IDI5NyAxMzQgMjk4QzEzMyAyOTggMTMxIDI5NyAxMzAgMjk3QzEyNSAzMDAgMTAzIDMxMyAxMDMgMzEzQzEwMyAzMTMgMTAyIDMxMiAxMDIgMzEyQzEwMiAzMTIgMTA3IDMwNiAxMDggMzAzQzExMCAyOTkgMTEyIDI5MiAxMTIgMjg4QzExMiAyODUgMTA2IDI4MiAxMDYgMjgyQzEwNiAyODIgMTA0IDI4NCAxMDMgMjg1QzEwMiAyODUgMTAwIDI4NCA5OSAyODVDOTcgMjg2IDkxIDI5MSA4OSAyOTVDODQgMzAxIDczIDMyMCA3MyAzMjBDNzMgMzIwIDc5IDMyOCA3OSAzMjhDNzkgMzI4IDcxIDMzNiA3MSAzMzZDNzEgMzM2IDc0IDM0MyA3NCAzNDNDNzQgMzQzIDU5IDMzNCA1OSAzMzRDNTkgMzM0IDczIDMxNCA3NiAzMDRDNzkgMjk1IDc2IDI4NCA3NyAyNzdDNzcgMjcyIDc5IDI2NiA4MSAyNjFDODIgMjU2IDg1IDI1MCA4NyAyNDRDOTAgMjM4IDk3IDIyNyA5NyAyMjdDOTcgMjI3IDEwNiAyMzIgMTA2IDIzMkMxMDYgMjMyIDExNSAyMjIgMTIwIDIxOEMxMjYgMjEyIDEzNSAyMDQgMTQ0IDE5OUMxNTQgMTkyIDE3MCAxODQgMTgxIDE3OEMxOTEgMTczIDIwNyAxNjYgMjEzIDE2NEMyMTQgMTYzIDIxNiAxNjUgMjE3IDE2NUMyMjIgMTY0IDIzOSAxNjAgMjQ0IDE1OEMyNDcgMTU3IDI1MCAxNTIgMjUwIDE1MkMyNTAgMTUyIDI0NyAxNDYgMjQ0IDE0NkMyMzkgMTQ1IDIxOCAxNDkgMjE4IDE0OUMyMTggMTQ5IDIxOCAxNDcgMjE5IDE0N0MyMjYgMTQ2IDI0NyAxNDIgMjYyIDE0MVoiIGZpbGw9IiMwYTVmYjYiIGZpbGwtcnVsZT0iZXZlbm9kZCIvPjwvc3ZnPg%3D%3D)](https://github.com/ordinarybob/Deepsleek)
