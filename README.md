<p align="center"><img src=".github/assets/banner.png" alt="Deepsleek: The de-deepseeked harness. No Telemetry; Pristine &amp; Lean; Harness Compatible." width="720"></p>

# Deepsleek

English | [中文](README.zh.md)

Deepsleek (`dsh`) is a pristine, open-source fork of DeepSeek Harness. The shipped profiles omit telemetry, DeepSeek account sign-in, session uploads and remote configuration. You choose the model provider and endpoint.

It is built on an **everything-is-a-plugin** architecture and powered by [Cordis](https://github.com/cordiverse/cordis), whose design is described in [_A Programming Paradigm for Spatiotemporal Composability_](https://arxiv.org/abs/2608.25512).

Documentation: [https://github.com/ordinarybob/Deepsleek/tree/main/docs](https://github.com/ordinarybob/Deepsleek/tree/main/docs)

## Developer preview

Deepsleek is in _developer preview_ and iterating rapidly. **Expect compatibility-breaking changes.**

Review the [safety notice](SAFETY.md) before running the project.

## Run

### Run from source

Deepsleek publishes no npm packages. Use Node.js 24.22.3 or a later 24.x release, or Node.js 26.13.1 or newer. The repository pins pnpm 11.28.5. See the [development guide](docs/development.md) for prerequisites.

If you already use `dsh`, [back up your profiles and sessions](docs/upgrade-guide/v0.3.0-rc.3/pristine-profiles/guide.md) before the first launch. To try a fresh profile, set `DSH_HOME` to a new private directory outside the checkout.

```sh
git clone https://github.com/ordinarybob/Deepsleek.git
cd Deepsleek
pnpm install
pnpm run build
pnpm dsh web
```

`pnpm run build` prepares the repository artifacts. `pnpm dsh web` uses those built artifacts without rebuilding.

`pnpm dsh web` starts the Web UI at `http://127.0.0.1:3080` by default and opens it in the default browser for a local launch. An SSH launch only prints the host URL because the SSH client or editor owns the local forwarded address. Pass `--no-open` to run the server without opening a browser. See [Web UI guide](docs/user/guide/index.md).

### Choose a model

Open **Settings → Models** to [configure a provider or custom gateway](docs/user/guide/providers.md). The built-in DeepSeek route requires an Anthropic Messages-compatible endpoint and an API key. Set `DEEPSEEK_BASE_URL` and `DEEPSEEK_API_KEY` in the launch environment if you prefer. Keep keys out of the checkout.

## Community and support

- Submit feedback or bug reports through [GitHub Issues](https://github.com/ordinarybob/Deepsleek/issues).
- Add the [`dsh-plugin`](https://github.com/topics/dsh-plugin) topic to your plugin repository for discoverability.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Development

Start with the [development guide](docs/development.md) and [architecture documentation](docs/architecture.md).

`pnpm run dev:web` builds and serves the Web UI in one terminal. It rebuilds the Web client bundles when you edit the source. `make help` lists the matching Make targets for Web and Desktop. The development guide's application commands section has the full command table.

For agents, follow [AGENTS.md](AGENTS.md).

## Citation

```bibtex
@misc{deepseek-harness2026,
  title={Deepsleek: Everything is a Plugin},
  author={ordinarybob},
  year={2026},
  publisher={GitHub},
  howpublished={\url{https://github.com/ordinarybob/Deepsleek}},
}
```

## License

[MIT](LICENSE)

Third-party dependencies and their licenses are disclosed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
