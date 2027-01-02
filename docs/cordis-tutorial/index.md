# Cordis tutorial

English | [中文](index.zh.md)

Cordis is the plugin framework underneath Deepsleek. It is a small runtime, and every capability in it is a plugin mounted into a shared context: tools, LLM adapters, file access, and the agent loop itself. This tutorial teaches Cordis through hands-on examples. Each chapter builds a runnable example in a scratch directory inside this repository. The last chapter connects a plugin to real harness services.

The audience is agent developers. You do not need deep TypeScript experience; the [TypeScript notes](#typescript-notes) below explain the syntax that may be unfamiliar, and every chapter shows the exact commands and expected output.

If you want the condensed concept reference instead of a walkthrough, read the [Cordis primer](../cordis-primer.md). The exhaustive API reference lives in the generated `cordis-surface` regions on the [subsystem pages](../subsystems/core.md) and the [Cordis core API](../cordis-api/context.md) pages.

To write plugins for the harness itself — loaded from a `cordis.yml` and driven from the Web UI rather than the launcher below — start from [your first Harness plugin](../user/develop/basic/index.md).

## Setup

You need a clone of this repository with dependencies installed; the [development guide](../development.md#setup-tutorial) lists the prerequisites. No API key is needed for this tutorial; every example runs keylessly.

```sh
git clone https://github.com/ordinarybob/Deepsleek.git
cd Deepsleek
pnpm install
```

Create the scratch directory the chapters work in. `tmp/` is gitignored, so nothing you write there touches version control:

```sh
mkdir -p tmp/cordis-tutorial
cd tmp/cordis-tutorial
```

Every chapter runs the same command from this directory:

```sh
node --import tsx ../../vendor/cordis/bin.js
```

That single-file launcher (see [vendor/cordis/bin.js](../../vendor/cordis/bin.js)) creates a root `Context`, mounts the Loader plugin, and tells it to load `./cordis.yml` from the current directory. `./cordis.yml` declares which plugins run and how they are configured. You will write that file in a moment. The `--import tsx` flag lets Node run the TypeScript files that the config names, without a build step.

## Chapters

1. [Your first plugin](01-first-plugin.md) — a plugin is a function; the loader mounts it.
2. [Lifecycle and effects](02-lifecycle-and-effects.md) — Cordis-managed registrations are undone when their plugin unloads.
3. [Services](03-services.md) — expose a capability on `ctx` and depend on it with `inject`.
4. [Events](04-events.md) — typed events, broadcast dispatch, and the waterfall short-circuit.
5. [Configuration](05-config.md) — read validated config from `cordis.yml`, and see bad config fail the load.
6. [Composition and HMR](06-composition-and-hmr.md) — the config file as a plugin tree, hot reload, and diagnosing a plugin that never loads.
7. [Into the harness](07-into-the-harness.md) — register a model-callable tool against real harness services.

<a id="typescript-notes"></a>

## TypeScript notes

The examples use three TypeScript features beyond ordinary modern JavaScript:

- **Type annotations** describe values without changing runtime behavior: `ctx: Context` says that `ctx` has the Cordis context API, `who: string` accepts text, and `string[]` means an array of strings.
- **`import type { Context } from '@deepseek-ai/cordis'`** imports only type information. It vanishes at runtime, so a plugin file that needs `Context` solely for annotations adds no runtime dependency.
- **Declaration merging** (`declare module '@deepseek-ai/cordis' { ... }`) adds your entries to interfaces that Cordis already declares — for example the type of a new `ctx.greeter` property or event name. It generates no runtime wiring; the plugin separately provides the service or emits the event. Chapter 3 shows the pattern in full.

Chapter 5 also uses an `interface` to describe a configuration object's fields and a generic type such as `Schema<Config>` to say which fields a schema validates. You can copy those declarations as shown. The text around them explains what each one connects.

[![](https://img.shields.io/badge/powered_by-Deepsleek-0a5fb6?style=flat-square&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjYgLTE0IDQ0NCA0NDQiIGZpbGw9Im5vbmUiPjxwYXRoIGQ9Ik0yMzEgMjZMNDA0IDgyTDM5OCAyMzZMMjQyIDM4OEw3OCAyMzZMNTYgODJaIiBmaWxsPSIjMDExYzQwIiBzdHJva2U9IiMyMGU2ZjMiIHN0cm9rZS13aWR0aD0iNDAiIHN0cm9rZS1saW5lam9pbj0icm91bmQiLz48cGF0aCBkPSJNOTIgMTA2Qzk4IDEwNiAxMTAgMTA1IDExOSAxMDdDMTI5IDEwOCAxNDMgMTEyIDE1NCAxMTVDMTY0IDExOSAxNzUgMTI0IDE4NCAxMjhDMTkyIDEzMiAyMDEgMTM4IDIwNiAxNDFDMjA5IDE0MyAyMTYgMTQ5IDIxNiAxNDlDMjE2IDE0OSAyMTIgMTUxIDIxMSAxNTBDMjA3IDE0OCAxOTMgMTM4IDE4OSAxMzVDMTg4IDEzNSAxODYgMTM0IDE4NSAxMzVDMTg0IDEzNSAxODAgMTQwIDE4MCAxNDBDMTgwIDE0MCAxOTQgMTUyIDE5NCAxNTJDMTk0IDE1MiAxOTIgMTU2IDE5MiAxNTZDMTkyIDE1NiAxODggMTU1IDE4NiAxNTZDMTgxIDE1OCAxNjcgMTY0IDE1OSAxNjlDMTQ4IDE3NiAxMTkgMTk5IDExOSAxOTlDMTE5IDE5OSAxMjMgMTg4IDEyNCAxODJDMTI0IDE3NiAxMjMgMTY4IDEyMSAxNjFDMTE4IDE1MyAxMTMgMTQzIDEwNyAxMzVDMTAwIDEyNyA4MiAxMTAgODIgMTEwQzgyIDExMCA4MiAxMDggODMgMTA4Qzg1IDEwNyA4OSAxMDYgOTIgMTA2Wk0yNjIgMTQxQzI3OCAxNDAgMzAwIDE0MCAzMTUgMTQxQzMyNyAxNDEgMzQwIDE0MyAzNTEgMTQ1QzM2MiAxNDYgMzc4IDE1MCAzODQgMTUxQzM4NiAxNTEgMzg4IDE1MSAzODkgMTUxQzM5MSAxNDkgMzk2IDE0NCAzOTYgMTQ0QzM5NiAxNDQgNDA0IDE0OSA0MDcgMTUwQzQwOSAxNTAgNDEzIDE0NyA0MTMgMTQ3QzQxMyAxNDcgNDExIDE1MSA0MTIgMTUzQzQxMyAxNTUgNDE1IDE1OCA0MTggMTYwQzQyMyAxNjIgNDM1IDE2NSA0MzkgMTY3QzQ0MSAxNjggNDQzIDE3MiA0NDMgMTcyQzQ0MyAxNzIgNDM3IDE4NSA0MzQgMTkxQzQzMSAxOTYgNDI3IDIwMSA0MjQgMjA2QzQxNiAyMTQgMzk5IDIzNCAzOTEgMjQyQzM4NyAyNDYgMzgyIDI1MCAzNzYgMjU0QzM2NyAyNjAgMzUxIDI3MSAzMzcgMjc4QzMyMyAyODQgMzAyIDI5MCAyOTQgMjk0QzI5MiAyOTUgMjg5IDMwMCAyODkgMzAwQzI4OSAzMDAgMjk4IDMxMyAzMDAgMzE2QzMwMCAzMTcgMzAxIDMxOCAzMDEgMzE5QzMwMCAzMjAgMjk4IDMyMiAyOTggMzIyQzI5OCAzMjIgMjgzIDMwMiAyNzQgMzAwQzI2NSAyOTggMjUwIDMwNiAyNDMgMzA4QzIzOSAzMDkgMjM0IDMxMCAyMzAgMzEyQzIyNiAzMTQgMjIyIDMxNiAyMTkgMzE5QzIxNiAzMjEgMjE0IDMyMyAyMTIgMzI2QzIxMCAzMjkgMjA4IDMzMiAyMDcgMzM1QzIwNyAzMzkgMjA3IDM0MyAyMDggMzQ3QzIwOSAzNTEgMjEyIDM1NyAyMTIgMzU3QzIxMiAzNTcgMjA2IDM2MyAyMDUgMzY1QzIwMyAzNjcgMjAyIDM3MCAyMDMgMzcyQzIwNyAzNzcgMjI3IDM5OCAyMjcgMzk4QzIyNyAzOTggMjEzIDM5MCAyMDYgMzg2QzE5OSAzODIgMTg2IDM3MSAxODYgMzcxQzE4NiAzNzEgMTg5IDM2NyAxODkgMzY2QzE4OSAzNjUgMTg3IDM2NCAxODcgMzYzQzE4NyAzNjIgMTkwIDM1OCAxOTAgMzU4QzE5MCAzNTggMTY0IDM0MCAxNTYgMzM0QzE1MSAzMjkgMTQ1IDMyMyAxNDIgMzE5QzEzOSAzMTYgMTM0IDMwOCAxMzQgMzA4QzEzNCAzMDggMTM2IDMwNSAxMzYgMzA1QzEzNiAzMDUgMTM5IDMwNSAxNDAgMzA1QzE0NSAzMDMgMTYwIDI5OSAxNjcgMjk2QzE3MyAyOTQgMTc5IDI5MSAxODMgMjg4QzE4NyAyODQgMTk0IDI3NiAxOTQgMjc2QzE5NCAyNzYgMTg4IDI3MCAxODggMjcwQzE4OCAyNzAgMTQ5IDI4OCAxNDAgMjkyQzEzOCAyOTMgMTM2IDI5NyAxMzQgMjk4QzEzMyAyOTggMTMxIDI5NyAxMzAgMjk3QzEyNSAzMDAgMTAzIDMxMyAxMDMgMzEzQzEwMyAzMTMgMTAyIDMxMiAxMDIgMzEyQzEwMiAzMTIgMTA3IDMwNiAxMDggMzAzQzExMCAyOTkgMTEyIDI5MiAxMTIgMjg4QzExMiAyODUgMTA2IDI4MiAxMDYgMjgyQzEwNiAyODIgMTA0IDI4NCAxMDMgMjg1QzEwMiAyODUgMTAwIDI4NCA5OSAyODVDOTcgMjg2IDkxIDI5MSA4OSAyOTVDODQgMzAxIDczIDMyMCA3MyAzMjBDNzMgMzIwIDc5IDMyOCA3OSAzMjhDNzkgMzI4IDcxIDMzNiA3MSAzMzZDNzEgMzM2IDc0IDM0MyA3NCAzNDNDNzQgMzQzIDU5IDMzNCA1OSAzMzRDNTkgMzM0IDczIDMxNCA3NiAzMDRDNzkgMjk1IDc2IDI4NCA3NyAyNzdDNzcgMjcyIDc5IDI2NiA4MSAyNjFDODIgMjU2IDg1IDI1MCA4NyAyNDRDOTAgMjM4IDk3IDIyNyA5NyAyMjdDOTcgMjI3IDEwNiAyMzIgMTA2IDIzMkMxMDYgMjMyIDExNSAyMjIgMTIwIDIxOEMxMjYgMjEyIDEzNSAyMDQgMTQ0IDE5OUMxNTQgMTkyIDE3MCAxODQgMTgxIDE3OEMxOTEgMTczIDIwNyAxNjYgMjEzIDE2NEMyMTQgMTYzIDIxNiAxNjUgMjE3IDE2NUMyMjIgMTY0IDIzOSAxNjAgMjQ0IDE1OEMyNDcgMTU3IDI1MCAxNTIgMjUwIDE1MkMyNTAgMTUyIDI0NyAxNDYgMjQ0IDE0NkMyMzkgMTQ1IDIxOCAxNDkgMjE4IDE0OUMyMTggMTQ5IDIxOCAxNDcgMjE5IDE0N0MyMjYgMTQ2IDI0NyAxNDIgMjYyIDE0MVoiIGZpbGw9IiMwYTVmYjYiIGZpbGwtcnVsZT0iZXZlbm9kZCIvPjwvc3ZnPg%3D%3D)](https://github.com/ordinarybob/Deepsleek)
