<p align="center"><img src=".github/assets/banner.png" alt="Deepsleek: The de-deepseeked harness. No Telemetry; Pristine &amp; Lean; Harness Compatible." width="720"></p>

# Deepsleek

[English](README.md) | 中文

Deepsleek（`dsh`）是 DeepSeek Harness 的纯净开源分支。随附的 profile 不包含遥测、DeepSeek 账号登录、会话上传或远程配置。模型提供商和 API 地址由你选择。

它构建于**一切皆插件**的架构之上，由 [Cordis](https://github.com/cordiverse/cordis) 驱动，其设计参见论文 [_A Programming Paradigm for Spatiotemporal Composability_](https://arxiv.org/abs/2608.25512)。

文档：[https://github.com/ordinarybob/Deepsleek/tree/main/docs](https://github.com/ordinarybob/Deepsleek/tree/main/docs)

## 开发者预览

Deepsleek 处于 _开发者预览_ 阶段，正在快速迭代。**未来将出现破坏兼容性的变更。**

运行本项目前，请阅读[安全说明](SAFETY.zh.md)。

<a id="run"></a>

## 运行

<a id="run-from-source"></a>

### 从源码运行

Deepsleek 不发布 npm 包。请使用 Node.js 24.22.3 或更高的 24.x 版本，或 Node.js 26.13.1 及以上版本。仓库固定使用 pnpm 11.28.5。前置条件请参阅[开发指南](docs/development.zh.md)。

如果已经在使用 `dsh`，请在首次启动前[备份配置和会话](docs/upgrade-guide/v0.3.0-rc.3/pristine-profiles/guide.zh.md)。如需试用全新配置，请将 `DSH_HOME` 设为仓库外新建的私有目录。

```sh
git clone https://github.com/ordinarybob/Deepsleek.git
cd Deepsleek
pnpm install
pnpm run build
pnpm dsh web
```

`pnpm run build` 会准备仓库产物。`pnpm dsh web` 会直接使用这些已构建产物，不会重新构建。

`pnpm dsh web` 默认会在 `http://127.0.0.1:3080` 启动 Web UI，本机启动时还会用默认浏览器打开页面。通过 SSH 启动时只打印宿主机 URL，因为本地转发地址由 SSH 客户端或编辑器持有。传入 `--no-open` 可仅运行服务器而不打开浏览器。详见 [Web UI 指南](docs/user/guide/index.zh.md)。

### 选择模型

打开**设置 → 模型**，[配置提供商或自定义网关](docs/user/guide/providers.zh.md)。内置 DeepSeek 路由需要兼容 Anthropic Messages 的端点和 API 密钥。也可以在启动环境中设置 `DEEPSEEK_BASE_URL` 和 `DEEPSEEK_API_KEY`。请勿将密钥写入仓库。

## 社区与支持

- 通过 [GitHub Issues](https://github.com/ordinarybob/Deepsleek/issues) 提交反馈或 bug 报告。
- 为你的插件仓库添加 [`dsh-plugin`](https://github.com/topics/dsh-plugin) 话题，便于被发现。

## 参与贡献

参见 [CONTRIBUTING.md](CONTRIBUTING.zh.md)。

## 开发

请先阅读[开发指南](docs/development.zh.md)与[架构文档](docs/architecture.zh.md)。

`pnpm run dev:web` 会在一个终端里构建并启动 Web 界面，并在你修改源码时重建 Web client bundle。`make help` 列出 Web 与 Desktop 对应的 Make target。完整命令表见开发指南的「应用命令」一节。

面向 agent：请遵循 [AGENTS.md](AGENTS.md)。

## 引用

```bibtex
@misc{deepseek-harness2026,
  title={Deepsleek: Everything is a Plugin},
  author={ordinarybob},
  year={2026},
  publisher={GitHub},
  howpublished={\url{https://github.com/ordinarybob/Deepsleek}},
}
```

## 许可证

[MIT](LICENSE)

第三方依赖及其许可证见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
