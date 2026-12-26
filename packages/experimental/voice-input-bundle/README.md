---
description: "Enable experimental speech input from the plugin manager."
kind: "package-bundle"
---

# @deepseek-ai/dsh-experimental-voice-input-bundle

English | [中文](README.zh.md)

## Summary

This optional bundle connects the speech recognition registry, local SenseVoice provider, authenticated Remote and browser microphone control. Shipped profiles leave it disabled.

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

Enable **Voice Input** in **Plugins**. On supported platforms (excluding Windows ARM64, where local SenseVoice is disabled), if the local model needs preparation, open the bundle details and choose **Download and prepare**. Review storage, memory and download source before starting. The progress view shows downloaded bytes and elapsed verification and loading time. Once ready, click the microphone and then **Stop** to insert an editable transcript. Disabling the bundle cancels active work and retains cached assets.

Automatic selection uses local SenseVoice by default where available. Additional providers can register with the same service. The bundle details show where each provider processes audio. Choose another provider and language there, or edit the automatic order in the profile.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Maintainer details — click to expand</summary>

`cordis.patch.yml` mounts four entries, sets `defaultProvider: auto` and `autoOrder: [sensevoice-local]`, disables `speech-to-text-sensevoice` on Windows ARM64, and provides the local model cache directory via `dshHomePath`. The browser contribution mounts its generated Remote. Stable API Remotes remain independent of experimental code.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

[Voice input subsystem](../../../docs/subsystems/voice-input.md)

-----

<a id="model-experience"></a>
## Model Experience

None, as recordings and preparation remain outside model requests; ordinary user submission owns any later text.

#### KV Cache effect

No direct effect; ordinary submission owns the message content.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- The bundle ships one local recognizer (disabled on Windows ARM64). Other providers need distinct ids. Voice input inserts a draft and never sends the message.
- Installing dsh also installs `sherpa-onnx-node` and its platform-specific native runtime, including ONNX Runtime, even when this bundle is disabled. Runtime installation adds disk and download costs separate from the models downloaded by Download and prepare; the native package size varies by platform and version.

-----

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Maintainer details — click to expand</summary>

None.

</details>
