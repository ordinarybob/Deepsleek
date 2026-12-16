---
kind: upgrade-guide
description: "Configure a model endpoint and check custom plugin layers when switching to Deepsleek on Harness 0.3.0-rc.3."
---

# Moving a profile to Deepsleek

English | [中文](guide.zh.md)

## Change

Deepsleek keeps the `dsh` command and the profile layout from 0.2.1-rc.3. Its default JSONL sessions need no conversion. The shipped profiles omit DeepSeek account sign-in, chat import, hosted search and speech, product analytics, session uploads, feedback and remote configuration. Desktop skips update polling. Registry probes are off by default.

Profile preparation removes the retired Schedule, Agent Teams, personalized recommendations, chat import and computer use bundles. After removing retired bundles, the CLI checks the profile named exactly `headless`. If only `base`, `web-app` and `headless` remain in that order, it drops `web-app` on the first load. Profiles with additional active bundles, custom names or application-managed directories keep their remaining bundles. The old computer use selection moves to `ui-cua.enabled`. Web and Desktop now enable [computer use](../../v0.3.0-rc.2/cua-default-enabled/guide.md) by default on macOS and Windows.

## Migration

1. Before launching or dumping configuration, stop every `dsh` process using this home, including Desktop. Back up `$DSH_HOME` (default `~/.dsh`), including `profiles/<name>/package.json`, `cordis.patch.yml` files and `sessions/`. Copy external session stores separately. The optional [SQLite upgrade](../../v0.2.3-alpha.2/sqlite-event-rows/guide.md) is one-way.
2. Keep your patches. Avoid `--from-default-profile` because it replaces a custom profile. Check `link:` dependencies in each profile's `package.json`. For plugins linked to the old checkout, run `pnpm dsh plugin --profile <name> add ./packages/<group>/<plugin>` from the new built checkout. Remove entries loading omitted services and replace any `deepseek-account` model selection. To keep computer use off, set `ui-cua.enabled` to `false` before launch.
3. For `deepseek-official`, set a trusted Messages endpoint in `llm-deepseek.baseURL` or supply `DEEPSEEK_BASE_URL` through the process or `$DSH_HOME/.env`. The CLI rejects it in a project `.env`. Supply the key named by `apiKeyEnv` (default `DEEPSEEK_API_KEY`) in the launch environment. Web, Desktop, `acp` and `sdk` also accept managed credentials. The default `headless` and `sdk-minimal` profiles omit the credential store.
4. In custom DeepSeek models, rename `imageMaxBytes` to [`imageTargetBytes`](../../v0.2.2-rc.5/pi-image-resize-defaults/guide.md). The separate pi-ai `deepseek` route needs its own `baseURL` under `llm-pi-ai.providers.deepseek` or on its provider row.
5. If you mount `@deepseek-ai/dsh-llm-deepseek-api-key` without `@deepseek-ai/dsh-base` or `@deepseek-ai/dsh-sdk-minimal`, include [`@deepseek-ai/dsh-deepseek-auth`](../../../../packages/account/deepseek-auth/README.md) to check the destination. The `agent-loop` plugin ignores `config.agents`. Move these declarations to [application plugin calls](../../v0.2.3-alpha.4/declarative-agent-config/guide.md) to `ctx.agents.create()` or `ctx.agents.resume()`.
6. Remove `maxMembers`, `maxMessageBytes` and `disposalTimeoutMs` from custom `agent-team` patches. Set `maxActiveSubagents` on `subagent` to limit active children across a tree, including teammates. Choose [Use Agent Teams](../../v0.2.1-rc.3/team-mode-menu/guide.md) in the root conversation's model menu.
7. From the built checkout, run `pnpm dsh --profile <name> --dump-config` for each CLI profile. Check your overrides and review any skipped bundles reported on stderr. Open the `desktop` profile through Desktop. Review [optional features](../../../user/guide/index.md#optional-features) and send a test prompt.
8. Saved Auto review sessions show `custom` if the reviewer is missing. Enable **Auto authorization review** in **Plugins** or select another preset. Until then, actions requiring review need approval and unattended calls without an approval channel are denied.
