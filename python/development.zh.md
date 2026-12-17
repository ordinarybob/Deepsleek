# Python 贡献者工作流

[English](development.md) | 中文

根据所需的贡献者成果选择工作流：构建运行时产物、验证 SDK、从源码运行或构建分发包。包行为分别见 [SDK 参考](sdk/README.zh.md) 和[运行时载体参考](sdk-runtime/README.zh.md)。

## 构建运行时产物

在 Linux 上，请安装 C/C++ 工具链、执行构建的 Node.js 所附的开发头文件，以及 `musl-gcc`（在 Debian 和 Ubuntu 上由 `musl-tools` 提供）。SDK 构建脚本会编译完整的[原生系统包](../native/system/README.zh.md)，包括静态链接的 Landlock 启动器。

各平台可执行文件是构建产物，不检入 git。请在仓库根目录运行构建：

```sh
pnpm install
pnpm exec tsx scripts/build-exe-for-python-sdk.ts
```

使用 `--skip-build` 可复用已有的 `lib/` 文件。在 Linux 上，SDK 构建脚本仍会在部署前准备原生资源。仓库根目录的 `pnpm run build:native-system` 只构建当前主机的扩展。构建 SDK 无需单独执行原生构建步骤。

如需选择平台，请使用 `--targets=node24-linux-x64,node24-linux-arm64,node24-macos-arm64,node24-macos-x64,node24-win-x64`。每个目标都应在其原生架构上构建。产物写入 `dist-exe/`，脚本会将所选载体同步到 `python/sdk-runtime/`。Windows 会生成 `.exe` 与 `-rg.exe`。macOS 构建还会同步 `node-pty` 所需的配套 spawn 辅助程序。

通过 `--serial-build` 让工作区构建每次只执行一项检查或编译任务。CI 在 Linux 的完整构建中使用此选项来控制内存峰值。

## 验证 SDK

请将虚拟环境放在 `python/` 之外，安装测试组，然后运行 Python 测试套件：

```sh
export UV_PROJECT_ENVIRONMENT="$PWD/tmp/py-sdk-venv"
uv sync --project python/sdk --group test
uv run --project python/sdk pytest
```

`python/sdk/tests/test_bundled_runtime.py` 会运行可用的内置载体；某个载体的产物尚未构建时，会跳过该载体。仓库级测试政策见 [测试](../docs/testing.zh.md)。

匹配的 engine 包已发布时，LibreOffice Kit CI 负责在 macOS、Windows 和 Linux 上通过已安装的 Node API 与 CLI 检查可见的 Office 内容。Harness 则通过已安装 wheel 包的冒烟测试验证搬移后的 Office sidecar；Python 测试会拒绝全白、全透明、左右颠倒和缺少文字的输出。

将 `DSH_OFFICE_TEST_ARTIFACTS` 设为一个新目录，即可保留已安装 wheel 包冒烟测试的 Office 输入、PNG、清单与失败诊断信息。CI 在成功与失败时都会上传这些文件，不包含临时运行时文件。

该套件面向的是伪造的运行时对端。`scripts/smoke-python-runtime.py` 面向打包运行时。`python-runtime` CI 任务在拉取请求上构建 Linux x64 与 Windows x64，在 main 推送上构建 Linux arm64 与两种 macOS 架构。每个选定目标把匹配的 SDK wheel 包与运行时 wheel 包安装进新的 Python 3.10 虚拟环境，在 checkout 外清除 `PYTHONPATH` 与 `DSH_RUNTIME_MODE` 后运行，证明两个模块及可执行文件都来自这些 distribution，然后运行 `--scenario all` 测试套件。聚焦的本地源码 SDK 运行可以选择一个已构建可执行文件与场景：

```sh
uv run --project python/sdk python scripts/smoke-python-runtime.py \
  --scenario sdk-minimal --exe dist-exe/deepseek-harness-sdk-runtime-macos-arm64
```

使用 `--scenario sdk-skills` 可通过 `skill` 工具加载随附的 `personalized-pages`、`official-plugins` 和 `dsh-badge` Markdown 文件。此检查使用模拟模型，无需下载模型或 Office 资源。

SDK 场景会比对 `scripts/snapshots/python-sdk-single-exe/` 下已提交的期望输出。`minimal/model-visible.json` 固定 Linux／macOS `sdk-minimal` profile 所组装的系统提示词、对外公布的工具 schema 与模型可见消息；`minimal/win-x64/model-visible.json` 固定对应的 PowerShell 版本。`authoring/model-visible.json` 固定 Linux／macOS 的 Office 创作技能目录和依赖结果；`authoring/win-x64/model-visible.json` 固定 Windows 的技能目录，其中包含 ACL 诊断技能。因此，插件一旦贡献出计划外的系统分段或 user 消息，该任务即失败，且该 profile 发出的每条消息都会参与比对。`advanced/` 跨所有目标固定一个复杂进程的 SDK 结果及父／子会话日志。`restart/` 针对同一持久化根目录启动两个完整 SDK 运行时进程，并跨所有目标固定其彼此隔离的模型历史、高层结果与独立持久日志。恢复后的轮次初始化另一个模型，并固定持久模型选择、请求路由与 SDK 事件顺序。`sdk-minimal-in-history` 复用持久 shell 与编辑器场景，并在首次 shell 调用成功后更改一个分段。`minimal-in-history/prompt-history.json` 固定两个提示词版本、后续请求中不变的首条提示词、追加的 SDK system-message 事件及 `request/context.systemPromptUpdate`；工具 schema 保持不变，并独立检查编辑器创建的文件。`sdk-dynamic-tools` 在 `dynamic-tools/tool-history.json` 中固定原生工具的新增与移除，包括历史 header 引用，以及 Python SDK 结果、通知与持久事件的一致性。重新运行对应场景时加上 `--update-snapshots`，并在提交前审阅该差异。

`scheduler-recovery/` 记录一个失败的工具轮次及后续完成的轮次。它保留原始的 `UNKNOWN` 轮次错误、第一个工具已完成的结果，以及其余调用的 `TOOL_OUTCOME_UNKNOWN` / `TOOL_NOT_STARTED` 结果。`sdk-snapshot` 和 `all` 包含此场景；`--scenario sdk-recovery` 单独运行它。

`advanced` 与 `restart` 的比较按每份输入自身的 Session 代际匹配原生 delivery 限定值，包括 SDK 事件与通知。捕获的代际及其他 delivery 代际保留数值。每一侧的 Session 角色必须使用同一个代际，新日志必须标识当前写入器。比较绝不重写已提交的记录。

`--scenario sdk-live --installed-wheel` 是可选的真实模型检查。请将 `DEEPSEEK_BASE_URL` 设为可信的 Messages 兼容端点，并提供相应的 `DEEPSEEK_API_KEY`。检查要求两个变量都已设置。它会验证第一轮创建的文件，将其内容替换为仅宿主知道的随机挑战值，再让第二轮在不修改源文件的情况下将内容复制到新回执中。两轮都必须返回指定的精确答案并请求工具。脚本逐字节比较文件。

进行交互式冒烟测试前，请先在环境中设置 `DEEPSEEK_BASE_URL` 和 `DEEPSEEK_API_KEY`，然后启动 Python。

```python
from deepseek_harness import DeepSeekHarness

with DeepSeekHarness(dsh_home="/absolute/path/to/test-dsh-home") as harness:
    print(harness.run("say hi").final_response)
```

也可以导出非空 `DSH_HOME`。SDK 会拒绝可能静默使用 `~/.dsh` 的启动。

## 针对 Node 源码运行

仓库贡献者可以选择以下任一开发路径；两者都执行普通的 `dsh --profile sdk` 启动器：

- 设置 `DSH_RUNTIME_MODE=node`，在系统 Node `^24.22.3 || >=26.13.1` 上使用已构建的 Node 载体。构建脚本会刷新该载体，但分发物绝不会包含或自动选择它。
- 将 `dsh_bin` 设置为已构建 `apps/cli/lib/bin.js` 的绝对路径，直接验证当前 checkout 的 CLI。请显式提供 `dsh_home`，并按需提供 `profile` 与有序 `patches`。

`python/sdk/tests/manual_sdk_agent_smoke.py` 使用内部 `_launch_args` 测试适配器，通过 tsx 验证未构建的 TypeScript CLI。公开 SDK 刻意不提供任意 argv 替换。

手动[关闭示例](sdk/tests/manual_sdk_shutdown_smoke.py)运行一轮简短的真实模型对话，以默认的一秒时限立即关闭，再启动另一个运行时恢复同一会话。请安装 SDK 与运行时，在运行前设置 `DEEPSEEK_BASE_URL` 和 `DEEPSEEK_API_KEY`。

```sh
python python/sdk/tests/manual_sdk_shutdown_smoke.py
```

示例打印关闭耗时和历史文件列表，保留临时目录，并让恢复失败正常抛出异常。恢复进程使用独立的 30 秒关闭预算。能否复现取决于主机和首轮耗时，恢复成功不能确定关闭耗时上限。pytest 不收集此手动示例。

<a id="build-distributions"></a>

## 构建分发包

根目录 `package.json` 的版本是两个 Python 分发包的权威版本。暂存脚本会将该版本注入两个 wheel 包，并将 SDK 固定到同版本的 `deepseek-harness-runtime-bin`。

纯 SDK wheel 包只需构建一次；每个原生平台分别构建一个运行时 wheel 包：

```sh
version="$(python - <<'PY'
import runpy

release = runpy.run_path("scripts/build-python-release.py")
print(release["pep440_version"](release["repository_version"]()))
PY
)"
python scripts/build-python-release.py --package sdk --output-dir dist-python
python scripts/build-python-release.py --package runtime --platform macos-arm64 --runtime-exe dist-exe/deepseek-harness-sdk-runtime-macos-arm64 --output-dir dist-python
pip install \
  "dist-python/deepseek_harness_sdk-$version-py3-none-any.whl" \
  "dist-python/deepseek_harness_runtime_bin-$version-py3-none-macosx_14_0_arm64.whl"
```

运行时分发包仅提供 wheel 包。工作流会构建纯 SDK wheel 包和五个平台的运行时 wheel 包，覆盖 Linux x64、Linux arm64、macOS 14 或更高版本的 arm64 与 x64，以及 Windows x64（`win_amd64`）。`0.0.1-rc.1` 之类的仓库预发布版本在 wheel 包文件名和元数据中使用规范化的 PEP 440 写法，例如 `0.0.1rc1`。

## 验证候选发行版

选择要检查的代码版本，手动运行 [Release (Python)](../.github/workflows/python-release.yml)。工作流会构建全部六个 wheel 包，在 Linux 上用 Python 3.10 和 3.14 测试安装，检查文件名、元数据和[各项目的文件大小上限](../scripts/build-python-release.py)，并将 wheel 包与 `SHA256SUMS` 作为 `python-release-<wheel-version>` 产物保留七天。

[GitLab 流水线](../.gitlab-ci.yml)会在 `python-v<repository-version>` 标签与根目录的 `package.json` 版本匹配时构建并验证同一组 wheel 包。两个工作流都不会发布软件包。Deepsleek 通过本仓库提供 SDK 和运行时源码。
