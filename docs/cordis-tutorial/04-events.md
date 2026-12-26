# 4. Events

English | [中文](04-events.zh.md)

Services support direct calls; **events** let a plugin announce something without knowing which plugins listen. The harness uses events for interactions such as tool results, model requests, and approval decisions.

## Declare, emit, listen

Create `stats.ts` in `tmp/cordis-tutorial` to define a counter service that emits an event on each update:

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

The `interface Events` merge is the event-system twin of the `interface Context` merge from chapter 3: it declares the event name and its listener signature, so `ctx.emit` and `ctx.on` are fully typed. The `namespace/action` naming convention keeps the flat event namespace readable.

Create `reporter.ts`:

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

The `import type {} from './stats.ts'` line imports nothing at runtime; it exists so TypeScript sees the declaration merges. Compose and run:

```yaml
- name: './stats.ts'
- name: './reporter.ts'
```

```
[stats] tool_call -> 1
[stats] tool_call -> 2
[stats] prompt -> 1
```

Because `ctx.on()` registers an effect, unloading the plugin removes the listener automatically without manual `removeListener` calls.

## Dispatch modes

`emit` is one of five dispatch modes. Which one an event uses is part of its contract — it decides whether listeners can return values, run concurrently, or short-circuit each other:

| Mode | Call | Semantics |
|---|---|---|
| emit | `ctx.emit(name, ...args)` | Synchronous broadcast; returned promises and values are not awaited or collected. |
| parallel | `await ctx.parallel(name, ...args)` | All listeners run concurrently; awaited together. |
| serial | `await ctx.serial(name, ...args)` | Listeners run in order, awaited; the first non-`null`/`false`/`undefined` return wins and stops the rest. |
| bail | `ctx.bail(name, ...args)` | Synchronous version of serial. |
| waterfall | `ctx.waterfall(name, ...args, next)` | Around-middleware; see below. |

Every harness event documents its mode in the generated reference on its owning [subsystem page](../subsystems/core.md).

## Waterfall: transform or short-circuit

Waterfall is the dispatch mode for interception. Each listener receives the event arguments and a `next()` continuation. A listener can change the value that `next()` returns. It can also return without calling `next()` to stop the rest of the chain. The Cordis docs call such a stop a veto. Create `waterfall-demo.ts`:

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

Point `cordis.yml` at just this file and run:

```
HELLO
** BLOCKED **
```

In the second call, listener 1 runs first. It calls `next()`, and `next()` runs listener 2. Listener 2 sees `blocked` and returns without calling `next()`, so the default callback passed to `ctx.waterfall` never runs. Listener 1 then uppercases the replacement message.

This repository has a standing rule: **a waterfall listener that only observes or annotates must call `next()`** ([waterfall semantics](../cordis-primer.md#cordis-waterfall-semantics)). Returning without calling `next()` always stops the chain, so do it only on purpose. If a logging listener forgets to call `next()`, the listeners after it and the default callback never run, and nothing reports it.

The harness uses waterfalls for decisions that cooperating plugins may wrap or answer: [`agent/pre-step`](../subsystems/core.md#agentpre-step--waterfall) lets a plugin reject a proposed step or replace its input, and [`approval/request`](../subsystems/approval.md#approvalrequest--waterfall) lets a policy answer instead of the user.

Next: [Configuration](05-config.md) — plugin options from `cordis.yml`.

[![](https://img.shields.io/badge/powered_by-Deepsleek-0a5fb6?style=flat-square&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjYgLTE0IDQ0NCA0NDQiIGZpbGw9Im5vbmUiPjxwYXRoIGQ9Ik0yMzEgMjZMNDA0IDgyTDM5OCAyMzZMMjQyIDM4OEw3OCAyMzZMNTYgODJaIiBmaWxsPSIjMDExYzQwIiBzdHJva2U9IiMyMGU2ZjMiIHN0cm9rZS13aWR0aD0iNDAiIHN0cm9rZS1saW5lam9pbj0icm91bmQiLz48cGF0aCBkPSJNOTIgMTA2Qzk4IDEwNiAxMTAgMTA1IDExOSAxMDdDMTI5IDEwOCAxNDMgMTEyIDE1NCAxMTVDMTY0IDExOSAxNzUgMTI0IDE4NCAxMjhDMTkyIDEzMiAyMDEgMTM4IDIwNiAxNDFDMjA5IDE0MyAyMTYgMTQ5IDIxNiAxNDlDMjE2IDE0OSAyMTIgMTUxIDIxMSAxNTBDMjA3IDE0OCAxOTMgMTM4IDE4OSAxMzVDMTg4IDEzNSAxODYgMTM0IDE4NSAxMzVDMTg0IDEzNSAxODAgMTQwIDE4MCAxNDBDMTgwIDE0MCAxOTQgMTUyIDE5NCAxNTJDMTk0IDE1MiAxOTIgMTU2IDE5MiAxNTZDMTkyIDE1NiAxODggMTU1IDE4NiAxNTZDMTgxIDE1OCAxNjcgMTY0IDE1OSAxNjlDMTQ4IDE3NiAxMTkgMTk5IDExOSAxOTlDMTE5IDE5OSAxMjMgMTg4IDEyNCAxODJDMTI0IDE3NiAxMjMgMTY4IDEyMSAxNjFDMTE4IDE1MyAxMTMgMTQzIDEwNyAxMzVDMTAwIDEyNyA4MiAxMTAgODIgMTEwQzgyIDExMCA4MiAxMDggODMgMTA4Qzg1IDEwNyA4OSAxMDYgOTIgMTA2Wk0yNjIgMTQxQzI3OCAxNDAgMzAwIDE0MCAzMTUgMTQxQzMyNyAxNDEgMzQwIDE0MyAzNTEgMTQ1QzM2MiAxNDYgMzc4IDE1MCAzODQgMTUxQzM4NiAxNTEgMzg4IDE1MSAzODkgMTUxQzM5MSAxNDkgMzk2IDE0NCAzOTYgMTQ0QzM5NiAxNDQgNDA0IDE0OSA0MDcgMTUwQzQwOSAxNTAgNDEzIDE0NyA0MTMgMTQ3QzQxMyAxNDcgNDExIDE1MSA0MTIgMTUzQzQxMyAxNTUgNDE1IDE1OCA0MTggMTYwQzQyMyAxNjIgNDM1IDE2NSA0MzkgMTY3QzQ0MSAxNjggNDQzIDE3MiA0NDMgMTcyQzQ0MyAxNzIgNDM3IDE4NSA0MzQgMTkxQzQzMSAxOTYgNDI3IDIwMSA0MjQgMjA2QzQxNiAyMTQgMzk5IDIzNCAzOTEgMjQyQzM4NyAyNDYgMzgyIDI1MCAzNzYgMjU0QzM2NyAyNjAgMzUxIDI3MSAzMzcgMjc4QzMyMyAyODQgMzAyIDI5MCAyOTQgMjk0QzI5MiAyOTUgMjg5IDMwMCAyODkgMzAwQzI4OSAzMDAgMjk4IDMxMyAzMDAgMzE2QzMwMCAzMTcgMzAxIDMxOCAzMDEgMzE5QzMwMCAzMjAgMjk4IDMyMiAyOTggMzIyQzI5OCAzMjIgMjgzIDMwMiAyNzQgMzAwQzI2NSAyOTggMjUwIDMwNiAyNDMgMzA4QzIzOSAzMDkgMjM0IDMxMCAyMzAgMzEyQzIyNiAzMTQgMjIyIDMxNiAyMTkgMzE5QzIxNiAzMjEgMjE0IDMyMyAyMTIgMzI2QzIxMCAzMjkgMjA4IDMzMiAyMDcgMzM1QzIwNyAzMzkgMjA3IDM0MyAyMDggMzQ3QzIwOSAzNTEgMjEyIDM1NyAyMTIgMzU3QzIxMiAzNTcgMjA2IDM2MyAyMDUgMzY1QzIwMyAzNjcgMjAyIDM3MCAyMDMgMzcyQzIwNyAzNzcgMjI3IDM5OCAyMjcgMzk4QzIyNyAzOTggMjEzIDM5MCAyMDYgMzg2QzE5OSAzODIgMTg2IDM3MSAxODYgMzcxQzE4NiAzNzEgMTg5IDM2NyAxODkgMzY2QzE4OSAzNjUgMTg3IDM2NCAxODcgMzYzQzE4NyAzNjIgMTkwIDM1OCAxOTAgMzU4QzE5MCAzNTggMTY0IDM0MCAxNTYgMzM0QzE1MSAzMjkgMTQ1IDMyMyAxNDIgMzE5QzEzOSAzMTYgMTM0IDMwOCAxMzQgMzA4QzEzNCAzMDggMTM2IDMwNSAxMzYgMzA1QzEzNiAzMDUgMTM5IDMwNSAxNDAgMzA1QzE0NSAzMDMgMTYwIDI5OSAxNjcgMjk2QzE3MyAyOTQgMTc5IDI5MSAxODMgMjg4QzE4NyAyODQgMTk0IDI3NiAxOTQgMjc2QzE5NCAyNzYgMTg4IDI3MCAxODggMjcwQzE4OCAyNzAgMTQ5IDI4OCAxNDAgMjkyQzEzOCAyOTMgMTM2IDI5NyAxMzQgMjk4QzEzMyAyOTggMTMxIDI5NyAxMzAgMjk3QzEyNSAzMDAgMTAzIDMxMyAxMDMgMzEzQzEwMyAzMTMgMTAyIDMxMiAxMDIgMzEyQzEwMiAzMTIgMTA3IDMwNiAxMDggMzAzQzExMCAyOTkgMTEyIDI5MiAxMTIgMjg4QzExMiAyODUgMTA2IDI4MiAxMDYgMjgyQzEwNiAyODIgMTA0IDI4NCAxMDMgMjg1QzEwMiAyODUgMTAwIDI4NCA5OSAyODVDOTcgMjg2IDkxIDI5MSA4OSAyOTVDODQgMzAxIDczIDMyMCA3MyAzMjBDNzMgMzIwIDc5IDMyOCA3OSAzMjhDNzkgMzI4IDcxIDMzNiA3MSAzMzZDNzEgMzM2IDc0IDM0MyA3NCAzNDNDNzQgMzQzIDU5IDMzNCA1OSAzMzRDNTkgMzM0IDczIDMxNCA3NiAzMDRDNzkgMjk1IDc2IDI4NCA3NyAyNzdDNzcgMjcyIDc5IDI2NiA4MSAyNjFDODIgMjU2IDg1IDI1MCA4NyAyNDRDOTAgMjM4IDk3IDIyNyA5NyAyMjdDOTcgMjI3IDEwNiAyMzIgMTA2IDIzMkMxMDYgMjMyIDExNSAyMjIgMTIwIDIxOEMxMjYgMjEyIDEzNSAyMDQgMTQ0IDE5OUMxNTQgMTkyIDE3MCAxODQgMTgxIDE3OEMxOTEgMTczIDIwNyAxNjYgMjEzIDE2NEMyMTQgMTYzIDIxNiAxNjUgMjE3IDE2NUMyMjIgMTY0IDIzOSAxNjAgMjQ0IDE1OEMyNDcgMTU3IDI1MCAxNTIgMjUwIDE1MkMyNTAgMTUyIDI0NyAxNDYgMjQ0IDE0NkMyMzkgMTQ1IDIxOCAxNDkgMjE4IDE0OUMyMTggMTQ5IDIxOCAxNDcgMjE5IDE0N0MyMjYgMTQ2IDI0NyAxNDIgMjYyIDE0MVoiIGZpbGw9IiMwYTVmYjYiIGZpbGwtcnVsZT0iZXZlbm9kZCIvPjwvc3ZnPg%3D%3D)](https://github.com/ordinarybob/Deepsleek)
