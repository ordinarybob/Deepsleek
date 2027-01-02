# 2. Lifecycle and effects

English | [中文](02-lifecycle-and-effects.zh.md)

A Cordis plugin can be unloaded by a config edit, hot reload, explicit disposal, or loss of a required service. Registrations made through Cordis APIs are effects and are undone when their owning plugin unloads; resources managed outside those APIs must be wrapped in `ctx.effect()`.

## Effects

For a resource Cordis does not already manage — a timer, a connection, a watcher — wrap it in `ctx.effect()` and return a disposer:

Create `lifecycle.ts` in `tmp/cordis-tutorial`:

```ts
import type { Context } from '@deepseek-ai/cordis'

export const name = 'lifecycle-demo'

function heartbeat(ctx: Context) {
  console.log('heartbeat plugin loading')
  ctx.effect(() => {
    const timer = setInterval(() => console.log('tick'), 200)
    return () => {
      clearInterval(timer)
      console.log('heartbeat cleaned up')
    }
  })
}

export function apply(ctx: Context) {
  // Mount a child plugin and keep its fiber to dispose it later.
  const fiber = ctx.use(heartbeat)
  // The demo timer is itself an effect: if THIS plugin is unloaded first,
  // the pending callback is cancelled instead of firing on a dead app.
  ctx.effect(() => {
    const timer = setTimeout(async () => {
      await fiber.dispose()
      console.log('disposed')
      process.exit(0)
    }, 700)
    return () => clearTimeout(timer)
  })
}
```

Point `cordis.yml` at it:

```yaml
- name: './lifecycle.ts'
```

Run `node --import tsx ../../vendor/cordis/bin.js` and you get:

```
heartbeat plugin loading
tick
tick
tick
heartbeat cleaned up
disposed
```

Key behaviors:

- `ctx.use(heartbeat)` mounts a function **from code** as a plugin — the same operation the YAML loader performs for each config entry. A function plugin needs no `apply` method: Cordis calls the function directly and uses its name only for diagnostics. An `apply` method is required only for the object form, `ctx.use({ apply(ctx) { /* ... */ } })`. The call returns a **fiber**, the runtime handle for one loaded plugin instance.
- The effect body runs during load; the disposer it returns runs during unload. You never call the disposer yourself for a plugin-lifetime resource.
- `fiber.dispose()` resolves after all of the plugin's cleanup — including async disposers — has finished, and recursively unloads any child plugins it mounted.

## The fiber state machine

Every loaded plugin instance owns a fiber that moves through these states:

```
PENDING → LOADING → ACTIVE → UNLOADING → DISPOSED
                 ↘ FAILED
```

- **PENDING** — declared, but a required service (chapter 3) is not available yet.
- **LOADING / ACTIVE** — `apply` is running / has completed.
- **FAILED** — `apply` or config validation threw.
- **UNLOADING / DISPOSED** — the fiber is waiting for tasks and running disposers / cleanup is complete.

After an `await`, check `fiber.isLive` before registering a new effect or task. Only LOADING and ACTIVE accept new work. `fiber.isReady` tells you whether the plugin provides its services (ACTIVE only).

`fiber.isDisposed` tells you whether disposal has started, not whether cleanup has finished. It can be true while `apply` is still running and the fiber is live. Conversely, a restart unloads the plugin without disposing the fiber. Its `fiber.id` stays the same across restarts and after disposal.

A plugin that prints nothing is usually stuck in `PENDING`. [Chapter 6](06-composition-and-hmr.md) shows how to diagnose that state.

## What is already an effect

You rarely call `ctx.effect()` yourself. These built-in registration APIs are already effects:

- `ctx.on(event, listener)` — the listener is removed on unload ([chapter 4](04-events.md)).
- `ctx.use(child)` — the child is disposed with its parent.
- Service registrations are effects. Harness registries such as `ctx.tools.register(...)` also attach their returned disposers to the calling plugin, so they unwind automatically ([chapter 7](07-into-the-harness.md)).

For a resource Cordis does not manage, acquire it inside `ctx.effect()` and return a disposer that releases it. Cordis then invokes that release during unloading, including hot reload.

Disposers start in reverse registration order, but several **async** disposers run at the same time. If teardown steps must run in sequence, put them in one disposer and `await` each step there.

Next: [Services](03-services.md) — how plugins share capabilities.

[![](https://img.shields.io/badge/powered_by-Deepsleek-0a5fb6?style=flat-square&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjYgLTE0IDQ0NCA0NDQiIGZpbGw9Im5vbmUiPjxwYXRoIGQ9Ik0yMzEgMjZMNDA0IDgyTDM5OCAyMzZMMjQyIDM4OEw3OCAyMzZMNTYgODJaIiBmaWxsPSIjMDExYzQwIiBzdHJva2U9IiMyMGU2ZjMiIHN0cm9rZS13aWR0aD0iNDAiIHN0cm9rZS1saW5lam9pbj0icm91bmQiLz48cGF0aCBkPSJNOTIgMTA2Qzk4IDEwNiAxMTAgMTA1IDExOSAxMDdDMTI5IDEwOCAxNDMgMTEyIDE1NCAxMTVDMTY0IDExOSAxNzUgMTI0IDE4NCAxMjhDMTkyIDEzMiAyMDEgMTM4IDIwNiAxNDFDMjA5IDE0MyAyMTYgMTQ5IDIxNiAxNDlDMjE2IDE0OSAyMTIgMTUxIDIxMSAxNTBDMjA3IDE0OCAxOTMgMTM4IDE4OSAxMzVDMTg4IDEzNSAxODYgMTM0IDE4NSAxMzVDMTg0IDEzNSAxODAgMTQwIDE4MCAxNDBDMTgwIDE0MCAxOTQgMTUyIDE5NCAxNTJDMTk0IDE1MiAxOTIgMTU2IDE5MiAxNTZDMTkyIDE1NiAxODggMTU1IDE4NiAxNTZDMTgxIDE1OCAxNjcgMTY0IDE1OSAxNjlDMTQ4IDE3NiAxMTkgMTk5IDExOSAxOTlDMTE5IDE5OSAxMjMgMTg4IDEyNCAxODJDMTI0IDE3NiAxMjMgMTY4IDEyMSAxNjFDMTE4IDE1MyAxMTMgMTQzIDEwNyAxMzVDMTAwIDEyNyA4MiAxMTAgODIgMTEwQzgyIDExMCA4MiAxMDggODMgMTA4Qzg1IDEwNyA4OSAxMDYgOTIgMTA2Wk0yNjIgMTQxQzI3OCAxNDAgMzAwIDE0MCAzMTUgMTQxQzMyNyAxNDEgMzQwIDE0MyAzNTEgMTQ1QzM2MiAxNDYgMzc4IDE1MCAzODQgMTUxQzM4NiAxNTEgMzg4IDE1MSAzODkgMTUxQzM5MSAxNDkgMzk2IDE0NCAzOTYgMTQ0QzM5NiAxNDQgNDA0IDE0OSA0MDcgMTUwQzQwOSAxNTAgNDEzIDE0NyA0MTMgMTQ3QzQxMyAxNDcgNDExIDE1MSA0MTIgMTUzQzQxMyAxNTUgNDE1IDE1OCA0MTggMTYwQzQyMyAxNjIgNDM1IDE2NSA0MzkgMTY3QzQ0MSAxNjggNDQzIDE3MiA0NDMgMTcyQzQ0MyAxNzIgNDM3IDE4NSA0MzQgMTkxQzQzMSAxOTYgNDI3IDIwMSA0MjQgMjA2QzQxNiAyMTQgMzk5IDIzNCAzOTEgMjQyQzM4NyAyNDYgMzgyIDI1MCAzNzYgMjU0QzM2NyAyNjAgMzUxIDI3MSAzMzcgMjc4QzMyMyAyODQgMzAyIDI5MCAyOTQgMjk0QzI5MiAyOTUgMjg5IDMwMCAyODkgMzAwQzI4OSAzMDAgMjk4IDMxMyAzMDAgMzE2QzMwMCAzMTcgMzAxIDMxOCAzMDEgMzE5QzMwMCAzMjAgMjk4IDMyMiAyOTggMzIyQzI5OCAzMjIgMjgzIDMwMiAyNzQgMzAwQzI2NSAyOTggMjUwIDMwNiAyNDMgMzA4QzIzOSAzMDkgMjM0IDMxMCAyMzAgMzEyQzIyNiAzMTQgMjIyIDMxNiAyMTkgMzE5QzIxNiAzMjEgMjE0IDMyMyAyMTIgMzI2QzIxMCAzMjkgMjA4IDMzMiAyMDcgMzM1QzIwNyAzMzkgMjA3IDM0MyAyMDggMzQ3QzIwOSAzNTEgMjEyIDM1NyAyMTIgMzU3QzIxMiAzNTcgMjA2IDM2MyAyMDUgMzY1QzIwMyAzNjcgMjAyIDM3MCAyMDMgMzcyQzIwNyAzNzcgMjI3IDM5OCAyMjcgMzk4QzIyNyAzOTggMjEzIDM5MCAyMDYgMzg2QzE5OSAzODIgMTg2IDM3MSAxODYgMzcxQzE4NiAzNzEgMTg5IDM2NyAxODkgMzY2QzE4OSAzNjUgMTg3IDM2NCAxODcgMzYzQzE4NyAzNjIgMTkwIDM1OCAxOTAgMzU4QzE5MCAzNTggMTY0IDM0MCAxNTYgMzM0QzE1MSAzMjkgMTQ1IDMyMyAxNDIgMzE5QzEzOSAzMTYgMTM0IDMwOCAxMzQgMzA4QzEzNCAzMDggMTM2IDMwNSAxMzYgMzA1QzEzNiAzMDUgMTM5IDMwNSAxNDAgMzA1QzE0NSAzMDMgMTYwIDI5OSAxNjcgMjk2QzE3MyAyOTQgMTc5IDI5MSAxODMgMjg4QzE4NyAyODQgMTk0IDI3NiAxOTQgMjc2QzE5NCAyNzYgMTg4IDI3MCAxODggMjcwQzE4OCAyNzAgMTQ5IDI4OCAxNDAgMjkyQzEzOCAyOTMgMTM2IDI5NyAxMzQgMjk4QzEzMyAyOTggMTMxIDI5NyAxMzAgMjk3QzEyNSAzMDAgMTAzIDMxMyAxMDMgMzEzQzEwMyAzMTMgMTAyIDMxMiAxMDIgMzEyQzEwMiAzMTIgMTA3IDMwNiAxMDggMzAzQzExMCAyOTkgMTEyIDI5MiAxMTIgMjg4QzExMiAyODUgMTA2IDI4MiAxMDYgMjgyQzEwNiAyODIgMTA0IDI4NCAxMDMgMjg1QzEwMiAyODUgMTAwIDI4NCA5OSAyODVDOTcgMjg2IDkxIDI5MSA4OSAyOTVDODQgMzAxIDczIDMyMCA3MyAzMjBDNzMgMzIwIDc5IDMyOCA3OSAzMjhDNzkgMzI4IDcxIDMzNiA3MSAzMzZDNzEgMzM2IDc0IDM0MyA3NCAzNDNDNzQgMzQzIDU5IDMzNCA1OSAzMzRDNTkgMzM0IDczIDMxNCA3NiAzMDRDNzkgMjk1IDc2IDI4NCA3NyAyNzdDNzcgMjcyIDc5IDI2NiA4MSAyNjFDODIgMjU2IDg1IDI1MCA4NyAyNDRDOTAgMjM4IDk3IDIyNyA5NyAyMjdDOTcgMjI3IDEwNiAyMzIgMTA2IDIzMkMxMDYgMjMyIDExNSAyMjIgMTIwIDIxOEMxMjYgMjEyIDEzNSAyMDQgMTQ0IDE5OUMxNTQgMTkyIDE3MCAxODQgMTgxIDE3OEMxOTEgMTczIDIwNyAxNjYgMjEzIDE2NEMyMTQgMTYzIDIxNiAxNjUgMjE3IDE2NUMyMjIgMTY0IDIzOSAxNjAgMjQ0IDE1OEMyNDcgMTU3IDI1MCAxNTIgMjUwIDE1MkMyNTAgMTUyIDI0NyAxNDYgMjQ0IDE0NkMyMzkgMTQ1IDIxOCAxNDkgMjE4IDE0OUMyMTggMTQ5IDIxOCAxNDcgMjE5IDE0N0MyMjYgMTQ2IDI0NyAxNDIgMjYyIDE0MVoiIGZpbGw9IiMwYTVmYjYiIGZpbGwtcnVsZT0iZXZlbm9kZCIvPjwvc3ZnPg%3D%3D)](https://github.com/ordinarybob/Deepsleek)
