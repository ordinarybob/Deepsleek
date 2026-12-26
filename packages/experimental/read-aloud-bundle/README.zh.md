---
description: "借助已配置的语音合成提供方启用实验性助手回复朗读。"
kind: "package-bundle"
---

# @deepseek-ai/dsh-read-aloud-bundle

[English](README.md) | 中文

## 概述

此可选 Bundle 在已完成的助手回复下添加朗读控件，挂载[合成注册表](../text-to-speech/README.zh.md)、[朗读 Remote](../read-aloud/README.zh.md) 和[浏览器控件](../client-ui-read-aloud/README.zh.md)。语音合成提供方由部署方选择。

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

在**插件**中启用**朗读**。安装向 `ctx.textToSpeech` 注册的提供方，并将 `text-to-speech` 条目的 `defaultProvider` 设为该提供方的 id。未安装提供方时，Bundle 详情会提示服务不可用。服务就绪后，已完成的回复下方会显示扬声器控件。

提供方逐段接收回复文本。停止播放后不再发送后续段落。`read-aloud` 的 `segmentSeconds` 控制分段长度（默认 30 秒），`dispatchBelowSeconds` 控制请求下一段的阈值（默认 15 秒）。在 Bundle 详情中选择提供方的音色，该偏好会保存为 `text-to-speech.voice`。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>维护者细节 — 点击展开</summary>

`cordis.patch.yml` 插入 `text-to-speech`、`read-aloud` 和 `ui-read-aloud` 三个条目。包入口在运行时不导出内容。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

[朗读子系统](../../../docs/subsystems/read-aloud.zh.md)

-----

<a id="model-experience"></a>
## 模型体验

无，因为被组合的插件读取已存储的回复，播放的临时音频不进入模型请求。

#### KV 缓存影响

没有影响；模型请求、消息和 Session 事件都不变。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- 此 Bundle 不附带合成器。支持的语言、网络要求与费用由配置的提供方决定。朗读会跳过代码块、表格和公式。

-----

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者细节 — 点击展开</summary>

`apps/web/tests/read-aloud.e2e.ts` 在实际交付的 Web 组合上启用这个 Bundle，并以回环合成替身朗读一条预置的回复。

</details>
