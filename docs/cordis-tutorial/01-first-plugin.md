# 1. Your first plugin

English | [中文](01-first-plugin.zh.md)

In the loader configuration used here, a Cordis plugin module named-exports an `apply` function. When Cordis loads it, it calls `apply` with a **context** — the `ctx` object through which the plugin registers everything it contributes.

## Write the plugin

In your `tmp/cordis-tutorial` directory (see [setup](index.md#setup)), create `hello.ts`:

```ts
import type { Context } from '@deepseek-ai/cordis'

export const name = 'hello'

export function apply(ctx: Context) {
  console.log('hello from my first plugin')
}
```

The `name` export is optional display metadata; it labels the plugin in diagnostics.

## Compose the app

This tutorial's launcher assembles the application from configuration. Create `cordis.yml`:

```yaml
- name: './hello.ts'
```

The file is a list of plugin entries. `name` is a module specifier — a relative path or an npm package name — and the loader mounts every entry. Entries start concurrently, so list position guarantees nothing about which plugin loads first; ordering comes from service dependencies (`inject`, [chapter 3](03-services.md)), not from position in the file.

## Run it

```sh
node --import tsx ../../vendor/cordis/bin.js
```

Expected output:

```
hello from my first plugin
```

The process exits on its own once nothing is left running. What happened:

1. The launcher created a root `Context` and mounted the **Loader** plugin.
2. The Loader read `cordis.yml`, resolved `./hello.ts`, and mounted it as a child plugin.
3. Cordis called your `apply(ctx)`.

There is no framework bootstrap code in your file: a plugin describes what it contributes, and `cordis.yml` composes the application. The [`dsh` base](../../packages/bundle/base/cordis.patch.yml), for example, is a longer plugin composition that deployment overlays patch.

## The two other plugin shapes

A function is the most common form, but Cordis accepts three:

```ts
import { Service, type Context } from '@deepseek-ai/cordis'

// 1. Function plugin (what you just wrote).
export function apply(ctx: Context) {}

// 2. Object plugin: an object with an `apply` method.
export const objectPlugin = {
  name: 'object-plugin',
  apply(ctx: Context) {},
}

// 3. Class plugin: a Service subclass (covered in chapter 3).
export class MyService extends Service {
  constructor(ctx: Context) {
    super(ctx, 'myTutorialService')
  }
}
```

Use the function form until your plugin needs to expose a service. [Chapter 3](03-services.md) covers the `Service` class form.

<a id="try-breaking-it"></a>

## Load and resolution failures

Throw an error from `apply`:

```ts ignore-check
export function apply(ctx: Context) {
  throw new Error('apply exploded')
}
```

Run it again. The process stops with your error. Cordis does not skip a plugin that fails to load.

A misspelled module does not stop the process. If a config entry names a path or package that Cordis cannot **resolve**, Cordis reports the problem through its logger service and keeps running. At startup that report can be lost, because no console exporter is running yet. If a new entry seems to do nothing, check its spelling first.

Next: [Lifecycle and effects](02-lifecycle-and-effects.md) — what happens when a plugin unloads.

[![](https://img.shields.io/badge/powered_by-Deepsleek-0a5fb6?style=flat-square&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjYgLTE0IDQ0NCA0NDQiIGZpbGw9Im5vbmUiPjxwYXRoIGQ9Ik0yMzEgMjZMNDA0IDgyTDM5OCAyMzZMMjQyIDM4OEw3OCAyMzZMNTYgODJaIiBmaWxsPSIjMDExYzQwIiBzdHJva2U9IiMyMGU2ZjMiIHN0cm9rZS13aWR0aD0iNDAiIHN0cm9rZS1saW5lam9pbj0icm91bmQiLz48cGF0aCBkPSJNOTIgMTA2Qzk4IDEwNiAxMTAgMTA1IDExOSAxMDdDMTI5IDEwOCAxNDMgMTEyIDE1NCAxMTVDMTY0IDExOSAxNzUgMTI0IDE4NCAxMjhDMTkyIDEzMiAyMDEgMTM4IDIwNiAxNDFDMjA5IDE0MyAyMTYgMTQ5IDIxNiAxNDlDMjE2IDE0OSAyMTIgMTUxIDIxMSAxNTBDMjA3IDE0OCAxOTMgMTM4IDE4OSAxMzVDMTg4IDEzNSAxODYgMTM0IDE4NSAxMzVDMTg0IDEzNSAxODAgMTQwIDE4MCAxNDBDMTgwIDE0MCAxOTQgMTUyIDE5NCAxNTJDMTk0IDE1MiAxOTIgMTU2IDE5MiAxNTZDMTkyIDE1NiAxODggMTU1IDE4NiAxNTZDMTgxIDE1OCAxNjcgMTY0IDE1OSAxNjlDMTQ4IDE3NiAxMTkgMTk5IDExOSAxOTlDMTE5IDE5OSAxMjMgMTg4IDEyNCAxODJDMTI0IDE3NiAxMjMgMTY4IDEyMSAxNjFDMTE4IDE1MyAxMTMgMTQzIDEwNyAxMzVDMTAwIDEyNyA4MiAxMTAgODIgMTEwQzgyIDExMCA4MiAxMDggODMgMTA4Qzg1IDEwNyA4OSAxMDYgOTIgMTA2Wk0yNjIgMTQxQzI3OCAxNDAgMzAwIDE0MCAzMTUgMTQxQzMyNyAxNDEgMzQwIDE0MyAzNTEgMTQ1QzM2MiAxNDYgMzc4IDE1MCAzODQgMTUxQzM4NiAxNTEgMzg4IDE1MSAzODkgMTUxQzM5MSAxNDkgMzk2IDE0NCAzOTYgMTQ0QzM5NiAxNDQgNDA0IDE0OSA0MDcgMTUwQzQwOSAxNTAgNDEzIDE0NyA0MTMgMTQ3QzQxMyAxNDcgNDExIDE1MSA0MTIgMTUzQzQxMyAxNTUgNDE1IDE1OCA0MTggMTYwQzQyMyAxNjIgNDM1IDE2NSA0MzkgMTY3QzQ0MSAxNjggNDQzIDE3MiA0NDMgMTcyQzQ0MyAxNzIgNDM3IDE4NSA0MzQgMTkxQzQzMSAxOTYgNDI3IDIwMSA0MjQgMjA2QzQxNiAyMTQgMzk5IDIzNCAzOTEgMjQyQzM4NyAyNDYgMzgyIDI1MCAzNzYgMjU0QzM2NyAyNjAgMzUxIDI3MSAzMzcgMjc4QzMyMyAyODQgMzAyIDI5MCAyOTQgMjk0QzI5MiAyOTUgMjg5IDMwMCAyODkgMzAwQzI4OSAzMDAgMjk4IDMxMyAzMDAgMzE2QzMwMCAzMTcgMzAxIDMxOCAzMDEgMzE5QzMwMCAzMjAgMjk4IDMyMiAyOTggMzIyQzI5OCAzMjIgMjgzIDMwMiAyNzQgMzAwQzI2NSAyOTggMjUwIDMwNiAyNDMgMzA4QzIzOSAzMDkgMjM0IDMxMCAyMzAgMzEyQzIyNiAzMTQgMjIyIDMxNiAyMTkgMzE5QzIxNiAzMjEgMjE0IDMyMyAyMTIgMzI2QzIxMCAzMjkgMjA4IDMzMiAyMDcgMzM1QzIwNyAzMzkgMjA3IDM0MyAyMDggMzQ3QzIwOSAzNTEgMjEyIDM1NyAyMTIgMzU3QzIxMiAzNTcgMjA2IDM2MyAyMDUgMzY1QzIwMyAzNjcgMjAyIDM3MCAyMDMgMzcyQzIwNyAzNzcgMjI3IDM5OCAyMjcgMzk4QzIyNyAzOTggMjEzIDM5MCAyMDYgMzg2QzE5OSAzODIgMTg2IDM3MSAxODYgMzcxQzE4NiAzNzEgMTg5IDM2NyAxODkgMzY2QzE4OSAzNjUgMTg3IDM2NCAxODcgMzYzQzE4NyAzNjIgMTkwIDM1OCAxOTAgMzU4QzE5MCAzNTggMTY0IDM0MCAxNTYgMzM0QzE1MSAzMjkgMTQ1IDMyMyAxNDIgMzE5QzEzOSAzMTYgMTM0IDMwOCAxMzQgMzA4QzEzNCAzMDggMTM2IDMwNSAxMzYgMzA1QzEzNiAzMDUgMTM5IDMwNSAxNDAgMzA1QzE0NSAzMDMgMTYwIDI5OSAxNjcgMjk2QzE3MyAyOTQgMTc5IDI5MSAxODMgMjg4QzE4NyAyODQgMTk0IDI3NiAxOTQgMjc2QzE5NCAyNzYgMTg4IDI3MCAxODggMjcwQzE4OCAyNzAgMTQ5IDI4OCAxNDAgMjkyQzEzOCAyOTMgMTM2IDI5NyAxMzQgMjk4QzEzMyAyOTggMTMxIDI5NyAxMzAgMjk3QzEyNSAzMDAgMTAzIDMxMyAxMDMgMzEzQzEwMyAzMTMgMTAyIDMxMiAxMDIgMzEyQzEwMiAzMTIgMTA3IDMwNiAxMDggMzAzQzExMCAyOTkgMTEyIDI5MiAxMTIgMjg4QzExMiAyODUgMTA2IDI4MiAxMDYgMjgyQzEwNiAyODIgMTA0IDI4NCAxMDMgMjg1QzEwMiAyODUgMTAwIDI4NCA5OSAyODVDOTcgMjg2IDkxIDI5MSA4OSAyOTVDODQgMzAxIDczIDMyMCA3MyAzMjBDNzMgMzIwIDc5IDMyOCA3OSAzMjhDNzkgMzI4IDcxIDMzNiA3MSAzMzZDNzEgMzM2IDc0IDM0MyA3NCAzNDNDNzQgMzQzIDU5IDMzNCA1OSAzMzRDNTkgMzM0IDczIDMxNCA3NiAzMDRDNzkgMjk1IDc2IDI4NCA3NyAyNzdDNzcgMjcyIDc5IDI2NiA4MSAyNjFDODIgMjU2IDg1IDI1MCA4NyAyNDRDOTAgMjM4IDk3IDIyNyA5NyAyMjdDOTcgMjI3IDEwNiAyMzIgMTA2IDIzMkMxMDYgMjMyIDExNSAyMjIgMTIwIDIxOEMxMjYgMjEyIDEzNSAyMDQgMTQ0IDE5OUMxNTQgMTkyIDE3MCAxODQgMTgxIDE3OEMxOTEgMTczIDIwNyAxNjYgMjEzIDE2NEMyMTQgMTYzIDIxNiAxNjUgMjE3IDE2NUMyMjIgMTY0IDIzOSAxNjAgMjQ0IDE1OEMyNDcgMTU3IDI1MCAxNTIgMjUwIDE1MkMyNTAgMTUyIDI0NyAxNDYgMjQ0IDE0NkMyMzkgMTQ1IDIxOCAxNDkgMjE4IDE0OUMyMTggMTQ5IDIxOCAxNDcgMjE5IDE0N0MyMjYgMTQ2IDI0NyAxNDIgMjYyIDE0MVoiIGZpbGw9IiMwYTVmYjYiIGZpbGwtcnVsZT0iZXZlbm9kZCIvPjwvc3ZnPg%3D%3D)](https://github.com/ordinarybob/Deepsleek)
