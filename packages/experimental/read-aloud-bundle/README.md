---
description: "Enable experimental read-aloud of assistant replies with a configured speech synthesis provider."
kind: "package-bundle"
---

# @deepseek-ai/dsh-read-aloud-bundle

English | [中文](README.zh.md)

## Summary

This optional bundle adds a Read aloud control under completed assistant replies. It mounts the [synthesis registry](../text-to-speech/README.md), [read-aloud Remote](../read-aloud/README.md) and [browser control](../client-ui-read-aloud/README.md). The operator selects the synthesis provider.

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

Enable **Read aloud** in **Plugins**. Install a provider that registers with `ctx.textToSpeech` and set `defaultProvider` on the `text-to-speech` entry to that provider’s id. The bundle details report an unavailable service while the provider is missing. Once it is ready, the speaker control appears under finished replies.

The provider receives reply text one segment at a time. Stopping playback prevents later segments from being submitted. `read-aloud` controls segment length (`segmentSeconds`, 30) and the threshold for requesting the next segment (`dispatchBelowSeconds`, 15). Choose a provider voice in bundle details to save it as `text-to-speech.voice`.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Maintainer details — click to expand</summary>

`cordis.patch.yml` inserts `text-to-speech`, `read-aloud` and `ui-read-aloud`. The package entry exports nothing at runtime.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

[Read-aloud subsystem](../../../docs/subsystems/read-aloud.md)

-----

<a id="model-experience"></a>
## Model Experience

None, as the composed plugins read stored replies and play transient audio outside model requests.

#### KV Cache effect

No effect; no model request, message, or Session event changes.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- The bundle does not ship a synthesizer. Supported languages, connectivity requirements and fees depend on the configured provider. Readings skip code blocks, tables and formulas.

-----

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Maintainer details — click to expand</summary>

`apps/web/tests/read-aloud.e2e.ts` enables the bundle on the shipped Web composition and reads a seeded reply against a loopback synthesis double.

</details>
