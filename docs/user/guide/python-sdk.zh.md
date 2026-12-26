# Python SDK 入门

[English](python-sdk.md) | 中文

从源码构建 Deepsleek Python SDK 和配套运行时，运行独立的最小 profile，并在自己的程序中自定义它。

## 前置条件

- Python 3.10 或更高版本
- Git
- 构建所需的 Node.js 24.22.3 或更高的 24.x 版本，或 Node.js 26.13.1 及以上版本，以及 pnpm 11.28.5
- x64 或 arm64 上使用 glibc 2.28 或更高版本的 Linux、x64 或 arm64 上的 macOS 14 或更高版本，或 Windows x64
- 在 Linux 上从源码构建还需要 C/C++ 工具链、执行构建的 Node.js 所附的开发头文件，以及 `musl-gcc`（在 Debian 和 Ubuntu 上由 `musl-tools` 提供）
- 提供所选模型且兼容 Anthropic Messages 的 API 端点及其密钥
- 隔离的 workspace 与隔离的 Harness home

## 安装 SDK

<div>
<a id="linux-与-macos"></a>
<a id="windows-powershell"></a>
</div>

::: code-group

```sh [Linux/macOS]
git clone https://github.com/ordinarybob/Deepsleek.git
cd Deepsleek
python -m venv .venv
. .venv/bin/activate
pnpm install
pnpm exec tsx scripts/build-exe-for-python-sdk.ts
python -m pip install -e python/sdk-runtime -e python/sdk
```

```powershell [Windows PowerShell]
git clone https://github.com/ordinarybob/Deepsleek.git
Set-Location Deepsleek
py -3.10 -m venv .venv
.venv\Scripts\Activate.ps1
pnpm install
pnpm exec tsx scripts/build-exe-for-python-sdk.ts
python -m pip install -e python/sdk-runtime -e python/sdk
```

:::

安装内容包括配套运行时和 `dsh` 命令。构建后，SDK 可以在没有系统 Node.js 的环境中运行。运行时构建目标见 [Python 贡献者工作流](../../../python/development.zh.md)。

## 运行检入示例

为要使用的 Messages 兼容服务设置以下两个变量。请将示例中的回环地址换成自己服务的基础 URL。

<div>
<a id="linux-与-macos-1"></a>
<a id="windows-powershell-1"></a>
</div>

::: code-group

```sh [Linux/macOS]
export DEEPSEEK_API_KEY=sk-your-key-here
export DEEPSEEK_BASE_URL=http://127.0.0.1:8000/v1
```

```powershell [Windows PowerShell]
$env:DEEPSEEK_API_KEY = "sk-your-key-here"
$env:DEEPSEEK_BASE_URL = "http://127.0.0.1:8000/v1"
```

:::

使用显式 workspace 与 home 路径运行一个任务：

<div>
<a id="linux-与-macos-2"></a>
<a id="windows-powershell-2"></a>
</div>

::: code-group

```sh [Linux/macOS]
python python/sdk/examples/minimal.py \
  --workspace /absolute/path/to/disposable-workspace \
  --dsh-home /absolute/path/to/example-dsh-home \
  --session-id example-001 \
  "Inspect the repository and fix the failing tests."
```

```powershell [Windows PowerShell]
python python/sdk/examples/minimal.py `
  --workspace C:\work\disposable-workspace `
  --dsh-home C:\work\example-dsh-home `
  --session-id example-001 `
  "Inspect the repository and fix the failing tests."
```

:::

脚本会打印最终 assistant 响应或所选 profile 提供的命令结果。所选 home 会保存生成的 `sdk-minimal` profile、已安装插件，以及 `sessions/` 下的未压缩 JSONL 会话日志。示例与 SDK 绝不会静默读取 `~/.dsh`。

## 在程序中使用 SDK

```python
from pathlib import Path

from deepseek_harness import DeepSeekHarness

workspace = Path("/absolute/path/to/disposable-workspace").resolve()
dsh_home = Path("/absolute/path/to/example-dsh-home").resolve()
with DeepSeekHarness(
    provider="deepseek-official",
    model="deepseek-v4-flash",
    max_tokens=49_152,
    cwd=str(workspace),
    dsh_home=str(dsh_home),
    profile="sdk-minimal",
) as harness:
    result = harness.run(
        "Inspect the repository and fix the failing tests.",
        session_id="example-001",
    )

print(result.final_response)
```

SDK 会延迟启动内置的 `dsh --profile sdk-minimal` 进程，并复用到上下文管理器退出。Profile、其持久 patch、home patch 与任何有序 `patches` tuple 共同组成应用配置。不存在独立 Python 运行时 bin 或完整配置选项。

## 安装或定义插件

需要在该 home 中持久保存依赖与 bundle 层时，使用 `dsh plugin`：

<div>
<a id="linux-与-macos-3"></a>
<a id="windows-powershell-3"></a>
</div>

::: code-group

```sh [Linux/macOS]
export DSH_HOME=/absolute/path/to/example-dsh-home
dsh --profile sdk-minimal --dump-default-config >/dev/null
dsh plugin --profile sdk-minimal add file:/absolute/path/to/my-plugin-bundle
```

```powershell [Windows PowerShell]
$env:DSH_HOME = "C:\work\example-dsh-home"
dsh --profile sdk-minimal --dump-default-config | Out-Null
dsh plugin --profile sdk-minimal add file:C:/work/my-plugin-bundle
```

:::

第一个命令初始化随附的独立 profile。第二个命令把包管理转发给 `pnpm`，然后记录所有导出 `dsh.bundle` 层的已安装包。只有执行此管理命令时才需要安装 `pnpm`；启动已安装 SDK 不需要它。持久配置项变更应编辑 `$DSH_HOME/profiles/sdk-minimal/cordis.patch.yml`；单次启动变更则从 Python 传入 patch 文件。

另一个 `profile` 只有包含 `@deepseek-ai/dsh-sdk-app` 或另一个 JSON-RPC server 配置项时才有效。缺失 server 配置项、无法解析的插件和非法 patch 会在启动时失败，不会回退到其他组合。

<a id="opt-in-to-str_replace_editor"></a>
### 显式启用 `str_replace_editor`

随附运行时包含 `str_replace_editor`，但 `sdk-minimal` 的默认 Cordis tree 不挂载它。要使用该工具，请将以下配置保存为 `editor.patch.yml`；`insert` 会添加 editor，并使用已有的文件系统后端：

```yaml
- insert:
    - id: tool-str-replace-editor
      name: '@deepseek-ai/dsh-tool-str-replace-editor'
```

构造 `DeepSeekHarness(profile="sdk-minimal", ...)` 时传入 `patches=("/absolute/path/to/editor.patch.yml",)`，或将 patch 写入 `$DSH_HOME/profiles/sdk-minimal/cordis.patch.yml` 以持久保存配置。下次运行时启动后，模型请求会在默认工具之外包含 `str_replace_editor`。本地文件系统后端以运行时工作目录解析相对路径；与极简 shell 一样，它不会将访问限制在该目录内。该 patch 也适用于标准 `sdk` profile。

<a id="enable-team-mode"></a>
### 启用 Team 模式

使用 Agent Teams 时选择标准 `sdk` profile；`sdk-minimal` 不包含子代理或 Team 服务。将 [Team patch](../../../apps/cli/config/examples/team-mode.yml) 保存为 `team-mode.yml`：

```yaml
- id: agent-team
  config:
    defaultEnabled: true
```

选择 `profile="sdk"`，并在 SDK 的 `patches` 选项中传入其绝对路径。Python 使用 `patches=("/absolute/path/to/team-mode.yml",)`；TypeScript 使用 `patches: ["/absolute/path/to/team-mode.yml"]`。此 patch 替换 `agent-team` 配置项的整个配置，因此自定义 `maxTasks` 限制也应写在同一个映射中。

创建新根 Session，让它创建并列出共享任务。首次模型请求即包含 Team 工具和协作提示词。根会话保存其模式，子代理共享该模式。恢复已有 Session 时保留其模式，即使它被明确关闭或从未启用；修改或移除此 patch 不会覆盖已保存的选择。模式和任务语义参见 [Team 服务参考](../../../packages/team/agent-team/README.zh.md#use-this-package)。

## 理解极简 profile

| 属性 | 值 |
|---|---|
| 系统提示词 | `DSH_SYSTEM_PROMPT`，未设置时为 `You are a helpful software engineer assistant.` |
| `minimal.py` 的模型 | `--model`，然后是 `DSH_MODEL`，最后是 `deepseek-v4-flash` |
| 面向模型的工具 | Linux／macOS 上的持久 `bash` 或 Windows 上的 `pwsh`，以及 `read_image` |
| Shell 超时 | 300 秒 |
| 可选运行时上下文 | 不存在 |
| 上下文压缩 | 自动执行；通过额外模型请求生成较早历史的摘要 |
| 会话持久化 | `<dsh_home>/sessions` 下的未压缩 JSONL |

`sdk-minimal` profile 包含 SDK 协议、一个由环境配置的 DeepSeek 适配器、本地执行与持久化。独立组合包不包含 `dsh-base`、文本文件工具、设置、托管凭据、Web 工具、子 Agent 和本地指令发现。持久 shell 使用 `danger-full-access`，可修改运行时有权访问的任何路径。请使用一次性检出目录或容器。

图片读取需要支持图片输入的路由。自动压缩保留完整 Session 日志；模型与存储影响见[组合包参考](../../../packages/bundle/sdk-minimal/README.zh.md)。在这个 `sdk-minimal` 组合中，不支持的斜杠输入保持为普通提示词文本。

运行时还包含 `web` profile 与前端产物。要使用浏览器，请明确设置 `DSH_HOME` 后启动 `dsh web`。`web` CLI 应用不能为 Python SDK 客户端提供服务。

需要隔离 profile、插件、凭据、设置与会话时，应使用新的 home。独立工作应使用新的 session id；只有继续同一段持久对话和会话资源时，才同时复用 harness、home 与 id。

[组合包参考](../../../packages/bundle/sdk-minimal/README.zh.md)定义确切配置树，[示例参考](../../../python/sdk/examples/README.zh.md)定义可运行程序。[Python SDK 参考](../../../python/sdk/README.zh.md)介绍生命周期、结果、通知与底层行为；[dsh CLI 参考](../../../apps/cli/reference/README.zh.md)介绍 profile 分层。
