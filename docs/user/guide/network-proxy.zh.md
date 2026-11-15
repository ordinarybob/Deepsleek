# 在网络代理后面运行 DSH

[English](network-proxy.md) | 中文

DSH 会把对外请求发往标准代理环境变量指定的代理。这些请求包括模型调用、web 搜索、页面抓取，以及 DSH 经由 HTTP 访问 MCP 服务器的请求。DSH 在启动时读取这些变量，不需要其他配置。少数几类流量不经过代理，见[直接连接](#direct-connections)。

<a id="导出环境变量"></a>

## 代理环境变量

```sh
export HTTPS_PROXY=http://127.0.0.1:7890
export HTTP_PROXY=http://127.0.0.1:7890
```

把这两行 `export` 写进 shell 配置，这样每次调用 `dsh` 都会继承它们。也可以把它们写进 `$DSH_HOME/.env`（默认 `~/.dsh/.env`），和 API key 放在一起。导出的环境变量始终优先于 `$DSH_HOME/.env`。项目自己的 `.env` 不能设置代理变量，因为这个文件随 `git clone` 一起到来。如果项目的 `.env` 设置了代理变量，DSH 会拒绝启动，这样仓库就无法决定你的流量去向。

如果代理需要凭据，就把凭据写在 URL 里：`http://user:password@proxy.example:8080`。DSH 绝不会打印这个 URL。诊断只点名被拒绝的变量，因此用户名和密码都不会出现。

<a id="为什么浏览器走代理终端却不走"></a>

## 为什么浏览器走代理、终端程序却不走

这是最常见的代理问题，而且并非 DSH 特有。**根本不存在一个所有软件都遵循的「系统代理」**。实际上有三套互不相干的机制：

| 机制 | 谁会遵循 |
|---|---|
| 操作系统代理设置 | Safari、大多数 macOS 原生应用、Chrome 与 Edge |
| `HTTP_PROXY` / `HTTPS_PROXY` 环境变量 | `curl`、`git`、`npm`、`pip` 与 DSH |
| TUN 模式（虚拟网卡） | 透明接管全部系统流量 |

Clash 这类代理软件里的「系统代理」开关只修改操作系统的代理设置。浏览器会读取这些设置，命令行工具则永远看不到。因此导出环境变量是一个独立步骤。打开 TUN 模式后，两类程序都能工作，且完全不需要变量。DSH 不读取操作系统的代理设置。请导出环境变量，或打开 TUN 模式。

<a id="指定哪些目标保持直连"></a>

## 绕过规则

`NO_PROXY` 列出绕过代理的主机：

```sh
export NO_PROXY=internal.example.com,.corp.example.com,registry.local
```

每个条目同时匹配指定主机及其所有子域名（`NO_PROXY=example.com` 也会绕过 `api.example.com`）。前导 `.` 或 `*.` 前缀同样受支持，含义相同。条目可附带 `:port`，`*` 则对所有主机绕过代理。

**CIDR 网段会被忽略。** 操作系统绕过列表常见的 `10.0.0.0/8` 或 `192.168.0.0/16` 条目在 `NO_PROXY` 中无效，请改用主机名或域名后缀。

不需要列出 `localhost` 或 `127.0.0.1`。DSH 始终直连 loopback 地址，否则发往它自己的 Web UI 与本地服务器的流量会经由代理并形成回环。

<a id="值得知道的限制"></a>

## 限制与子进程行为

**不支持 SOCKS 代理。** DSH 会在启动时报告 `socks5://` 形式的值并忽略它。使用该变量对应 scheme 的请求随后会直连，不经过代理。例如，把 `HTTPS_PROXY=socks5://…` 与一个可用的 `HTTP_PROXY` 一起设置时，`https:` 流量会保持直连，而不会去借用 HTTP 代理。请改为把变量指向代理软件的 HTTP 端口。多数代理软件两种端口都提供，且 HTTP 端口通常就在 SOCKS 端口的相邻端口号上。

**`ALL_PROXY` 同时适用于两种协议。** 尽管 Node 与 `curl` 对 `ALL_PROXY` 的处理不一致，DSH 仍会将其作为 `http:` 与 `https:` 的回退配置。显式设置 `HTTPS_PROXY` 依然更清晰。

**执行 TLS 拦截的代理需要配置 CA 证书包。** 如果代理可达但请求报证书错误，请在启动 `dsh` 前将 Node 指向你所在组织的 CA 证书包：

```sh
export NODE_EXTRA_CA_CERTS=/path/to/corporate-ca.pem
```

Node 仅在进程启动时读取 `NODE_EXTRA_CA_CERTS`，因此必须在运行 `dsh` 之前导出。

**子进程会继承代理变量。** bash 工具里的命令、`git`、`gh`，以及作为子进程启动的 MCP 服务器都会继承这些变量。子进程若本身是 Node 程序，则需 Node 22.21 或更高版本才会遵循这些变量。更旧的 Node 会直连。如果你的某个代理变量是 DSH 拒绝的值（例如 `socks5://` URL），基于 Node 的工具同样直连，而不会启动失败。`curl` 与 `git` 则仍会读取这个被拒绝的值。

**代理 URL 里的密码同样会到达子进程。** `HTTPS_PROXY=http://alice:s3cret@proxy.example:8080` 是一个普通环境变量。DSH 运行的每一条命令都能读到它，包括模型编写的命令。打印环境的命令会把密码写进被保留的输出。这个变量在你的 shell 里对其他所有程序本来就是这样。如果你不想让命令看到密码，请为代理提供一个无需凭据的入口，或改用 URL 之外的方式认证。

<a id="哪些保持直连"></a>

<a id="direct-connections"></a>

## 直接连接

并非每个请求都会走代理：

- **Loopback 地址。** 发往 `localhost`、整个 `127.0.0.0/8` 段、`::1` 与 `0.0.0.0` 的流量始终直连。代理无法有意义地访问一个只在本机监听的服务。
- **模型编写的代码。** Workflow worker 与 Node ptc-runtime 进程不接收代理变量，因此模型编写的脚本读不到可能携带密码的代理 URL。需要代理的脚本必须自行配置代理。它的直接请求仍受执行沙箱约束。
- **`web_fetch` 访问字面量私网地址。** `web_fetch` 会拒绝形如 `http://10.0.0.5/` 的私网地址 URL，不会把它交给代理。未配置代理时，它同样拒绝这个 URL。

<a id="验证是否生效"></a>

## 验证

让 agent 抓取一个页面，同时观察代理软件的连接日志：

```sh
dsh --profile headless "fetch https://example.com and tell me the page title"
```

如果请求没有出现在日志里，请确认变量确实进入了 DSH 自己的环境：

```sh
env | grep -i proxy
```
