---
description: "从插件管理页启用实验性语音输入。"
kind: "package-bundle"
---

# @deepseek-ai/dsh-experimental-voice-input-bundle

[English](README.md) | 中文

## 概述

此可选 Bundle 组合语音识别注册表、本地 SenseVoice 提供方、经过鉴权的 Remote 和浏览器麦克风控件。随附配置默认禁用它。

## 目录

- [使用此包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用此包

在**插件**中启用**语音输入**。在支持本地识别的平台上（Windows ARM64 除外，该平台默认禁用本地 SenseVoice），如果本地模型需要准备，请打开 Bundle 详情，查看存储空间、内存和下载源后选择**下载并准备**。进度视图会显示已下载字节数及校验和加载耗时。准备就绪后点击麦克风，再点击**停止**即可插入可编辑的转写文本。禁用 Bundle 会取消进行中的任务并保留已缓存的资源。

自动模式在可用平台上默认使用本地 SenseVoice。其他提供方可向同一服务注册。Bundle 详情会显示各提供方处理音频的位置。可在详情中选择其他提供方和语言，或在配置中编辑自动选择顺序。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>维护者信息 — 点击展开</summary>

`cordis.patch.yml` 挂载四个条目，设置 `defaultProvider: auto` 与 `autoOrder: [sensevoice-local]`，在 Windows ARM64 上禁用 `speech-to-text-sensevoice`，并通过 `dshHomePath` 提供本地模型缓存目录。浏览器插件挂载自身生成的 Remote，稳定的 API Remote 独立于实验性代码。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

[语音输入子系统](../../../docs/subsystems/voice-input.zh.md)

-----

<a id="model-experience"></a>
## 模型体验

无，因为录音与准备不进入模型请求；之后的文字由普通用户提交拥有。

#### KV 缓存影响

没有直接影响；普通提交拥有消息内容。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- 此 Bundle 随附一个本地识别器（在 Windows ARM64 上禁用）。其他提供方须使用不同的 id。语音输入只插入草稿，不会发送消息。
- 安装 dsh 时会一并安装 `sherpa-onnx-node` 及其平台原生运行时（含 ONNX Runtime），即使此 Bundle 处于禁用状态。运行时的磁盘占用和下载量独立于“下载并准备”所下载的模型；原生包体积随平台和版本变化。

-----

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者信息 — 点击展开</summary>

无。

</details>
