# Run DSH behind a network proxy

English | [中文](network-proxy.zh.md)

DSH sends its outbound requests through the proxy that the standard proxy environment variables name. These requests are model calls, web searches, page fetches, and requests to MCP servers that DSH reaches over HTTP. DSH reads the variables at launch, and nothing else needs configuring. A few kinds of traffic do not go through the proxy. See [Direct connections](#direct-connections).

<a id="export-the-variables"></a>

## Proxy environment variables

```sh
export HTTPS_PROXY=http://127.0.0.1:7890
export HTTP_PROXY=http://127.0.0.1:7890
```

Put the two `export` lines in your shell profile, so that every `dsh` invocation inherits them. You can also put them in `$DSH_HOME/.env` (`~/.dsh/.env` by default), next to your API key. An exported variable always wins over `$DSH_HOME/.env`. A project's own `.env` cannot set proxy variables, because the file arrives with `git clone`. If a project `.env` sets one, DSH refuses to start, so that a repository cannot decide where your traffic goes.

If your proxy needs credentials, put them in the URL: `http://user:password@proxy.example:8080`. DSH never prints the URL. A diagnostic names only the variable that DSH rejected, so the username and password never appear.

<a id="why-your-browser-is-proxied-but-your-terminal-is-not"></a>

## Why browsers use the proxy and terminal programs do not

This is the most common proxy problem, and it is not specific to DSH. No single "system proxy" exists that all software obeys. There are three unrelated mechanisms:

| Mechanism | Who follows it |
|---|---|
| Operating system proxy settings | Safari, most native macOS apps, Chrome, and Edge |
| `HTTP_PROXY` / `HTTPS_PROXY` environment variables | `curl`, `git`, `npm`, `pip`, and DSH |
| TUN mode (virtual network interface) | All traffic, transparently |

The "system proxy" switch in a proxy application such as Clash changes only the operating system's proxy settings. Browsers read those settings, and command-line tools never see them. Exporting the variables is therefore a separate step. TUN mode makes both kinds of program work without any variables. DSH does not read the operating system's proxy settings. Export the variables, or turn on TUN mode.

<a id="choose-what-stays-direct"></a>

## Bypass rules

`NO_PROXY` lists hosts that bypass the proxy:

```sh
export NO_PROXY=internal.example.com,.corp.example.com,registry.local
```

Each entry matches the named host and all of its subdomains (`NO_PROXY=example.com` also bypasses `api.example.com`). Leading `.` or `*.` prefixes are accepted with the same meaning. Entries may include `:port`, and `*` bypasses the proxy for all hosts.

**CIDR ranges are ignored.** Operating system bypass lists often contain entries such as `10.0.0.0/8` or `192.168.0.0/16`, which have no effect in `NO_PROXY`. Use hostnames or domain suffixes instead.

You do not need to list `localhost` or `127.0.0.1`. DSH always connects directly to loopback addresses, because traffic to its own Web UI and local servers would otherwise go through the proxy and loop.

<a id="limits-worth-knowing"></a>

## Limitations and subprocess behavior

**SOCKS proxies are not supported.** DSH reports a `socks5://` value at startup and ignores it. Requests that use that variable's scheme then connect directly, without a proxy. For example, if you set `HTTPS_PROXY=socks5://…` next to a usable `HTTP_PROXY`, `https:` traffic stays direct and does not use the HTTP proxy. Point the variables at your proxy application's HTTP port instead. Most proxy applications offer both kinds of port, and the HTTP port is usually the number next to the SOCKS port.

**`ALL_PROXY` applies to both schemes.** DSH uses `ALL_PROXY` as a fallback for both `http:` and `https:`, even though Node and `curl` handle it differently. Setting `HTTPS_PROXY` explicitly is still clearer.

**TLS-intercepting proxies require a CA bundle.** If requests fail with certificate errors when the proxy is reachable, point Node at your organization's CA bundle before starting `dsh`:

```sh
export NODE_EXTRA_CA_CERTS=/path/to/corporate-ca.pem
```

Node reads `NODE_EXTRA_CA_CERTS` only at process startup, so export it before running `dsh`.

**Child processes inherit proxy variables.** Commands in the bash tool, `git`, `gh`, and MCP servers started as child processes all inherit these variables. A child process that is itself a Node program honors them only on Node 22.21 or later. An older Node connects directly. If one of your proxy variables holds a value that DSH rejected, such as a `socks5://` URL, Node-based tools also connect directly instead of failing to start. `curl` and `git` still read the rejected value.

**A password in the proxy URL reaches child processes too.** `HTTPS_PROXY=http://alice:s3cret@proxy.example:8080` is a normal environment variable. Every command that DSH runs can read it, including commands that the model writes. A command that prints its environment puts the password into output that is kept. The variable already behaves this way for every other program in your shell. If you do not want commands to see the password, give the proxy an entry point that needs no credentials, or authenticate to the proxy in some other way than the URL.

<a id="what-stays-direct"></a>

## Direct connections

Not every request goes through the proxy:

- **Loopback addresses.** Traffic to `localhost`, the whole `127.0.0.0/8` range, `::1`, and `0.0.0.0` always connects directly. A proxy cannot usefully reach a service that listens only on this machine.
- **Code the model writes.** Workflow workers and Node ptc-runtime processes receive no proxy variables, so scripts that the model writes cannot read a proxy URL that may carry a password. A script that needs a proxy must set it up itself. Its direct requests stay subject to the execution sandbox.
- **`web_fetch` to a literal private address.** `web_fetch` refuses a URL that names a private address, such as `http://10.0.0.5/`. It does not hand the URL to the proxy. It refuses the same URL when no proxy is configured.

<a id="check-that-it-worked"></a>

## Verification

Ask the agent to fetch a page and watch your proxy application's connection log:

```sh
dsh --profile headless "fetch https://example.com and tell me the page title"
```

If the request does not appear in the log, check that the variables reach DSH's own environment:

```sh
env | grep -i proxy
```
