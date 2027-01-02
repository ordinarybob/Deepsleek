---
description: "Choose registered web search and fetch providers independently in Plugins."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-settings-web-search

English | [中文](README.zh.md)

## Summary

Open **Plugins → Web search and fetch** to choose which registered providers handle searches and page retrieval.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Each menu lists the providers the Host has registered for that capability, in registration order. A provider can supply a title and a localized description. The default composition names **Direct fetch** for retrieving pages and leaves search automatic.

**Automatic** appears when the deployment leaves the selection unset. The Host can select the only available provider automatically. If several are available, choose one explicitly. With no registered provider, the page explains why the feature is unavailable.

A saved provider that disappears stays visible as **not loaded**. Changing the menu selection is a local edit until **Save**. Returning to the deployment selection clears the override.

Provider plugins own their connection settings and credentials. Opening this page only reads the registry and settings.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

While the Host serves `web`, the browser registers `WebSearchCard` in `plugins.item`. One revision-checked settings form stages `searchProvider` and `fetchProvider`. The controller reads `ctx.remote.web.listProviders()` on startup and refreshes on `web/providers-changed` and `connection/reset`. Only the latest response can replace the options. A failed refresh preserves the last list and offers **Retry** at the bottom of each provider menu, showing a spinner for at least 800 ms on retry.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [ui-plugin-manager](../ui-plugin-manager/README.md) — the Plugins page and the `plugins.item` slot the page registers into.
- [ui-settings](../ui-settings/README.md) — the settings scope and the served-namespace watch the page rides.
- [ui-primitives](../ui-primitives/README.md) — the settings form model and fields the page renders.
- [web](../../web/web/README.md) — the provider selection and provider list the menus use.

-----

<a id="model-experience"></a>
## Model Experience

None, as the package is a browser-side settings surface that registers no model surface.

#### KV Cache effect

None; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- The Host can also select a provider through `DSH_WEB_SEARCH_PROVIDER` or `DSH_WEB_FETCH_PROVIDER`. The menus show the saved configuration, which can differ from these environment overrides.

- Registration alone does not establish availability or validate credentials. Each provider checks whether it can handle a request.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
