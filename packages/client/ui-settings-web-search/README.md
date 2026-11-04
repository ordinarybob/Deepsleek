---
description: "The web-search settings page on the dsh web client's Plugins page: the search and fetch provider lists over the `web` namespace."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-settings-web-search

English | [中文](README.zh.md)

## Summary

Open **Plugins** in the sidebar and select **Web search** in the Official group to choose the search provider and the fetch provider from the providers the Host has registered. The page stages the choice and writes it only on save. The page exists while the Host serves the `web` namespace.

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

The **Web search** card in the Official group opens the page. **Search provider** and **Fetch provider** list the providers the Host has registered, for example `http` (local fetch). A provider that is registered but cannot run now, usually because it lacks its key, is marked **cannot run now, for example no key**; this page does not manage that key. A configured provider the Host has not loaded stays in the list, marked **not loaded**, so saving never replaces it unseen. When the deployment names no provider, as the shipped base does for search, the list offers **Automatic: the one provider that can run**; choosing it clears the override. Choosing the deployment's own provider clears the override too. Nothing is written until **Save**; leaving the page drops the drafts.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The Host half is an empty `apply`, present only so the package holds a Loader row the client module system serves the browser half for. The browser half binds the `web` namespace through `ctx.configForms.get` and keeps one shared `SettingsFormModel` of `ui-primitives` in `WebSearchCardController`. The two provider lists stage `searchProvider` and `fetchProvider` in `web`. Their choices are the providers `remote.web.providers()` reports, plus a configured provider the Host has not registered, marked, so a save never replaces it unseen. The lists are read when the page mounts, when it opens, and when the `web` section changes; a read that settles after a later one is dropped. A target equal to the composed value stages a reset instead. The page registers `WebSearchCard` into the Plugins page's `plugins.item` slot through `ctx.configForms.whileServed`.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [ui-plugin-manager](../ui-plugin-manager/README.md) — the Plugins page and the `plugins.item` slot the page registers into.
- [ui-settings](../ui-settings/README.md) — the settings scope and the served-namespace watch the page rides.
- [ui-primitives](../ui-primitives/README.md) — the settings form model and fields the page renders.
- [web](../../web/web/README.md) — the provider selection the lists write, the `web` Remote namespace that lists the registered providers, and the namespace that keeps the page served.

-----

<a id="model-experience"></a>
## Model Experience

None, as the package is a browser-side settings surface that registers no model surface.

#### KV Cache effect

None; this package neither assembles nor sends a provider request.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Provider keys are set elsewhere** — the page chooses providers only; a provider's own key comes from the launch environment.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
