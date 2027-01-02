# Testing policy

English | [中文](testing.zh.md)

See [AGENTS.md](../AGENTS.md) for test commands and the [Session upgrade catalog](../apps/cli/tests/session-upgrades/README.md) for release checks against historical npm data.

## Tiers

- **Unit** (`pnpm run test`) runs Vitest in package and example `tests/**` directories and `scripts/**/*.spec.ts`. Test registry cleanup after HMR fiber disposal. Cover edge cases, errors, ordering, races and [contract regressions](../packages/core/agent-loop/tests/contract-regressions.spec.ts).
- **Coverage** (`pnpm run test:coverage`) requires 100% per file in `packages/*/*/src`. Check uncovered lines for dead code. Verify product behavior separately. Without `pwsh`, executor tests skip and `vitest.config.ts` exempts the affected `packages/shell/pwsh-local/src` file. CI installs `pwsh` and enforces full coverage.
- **Real-API e2e** (`pnpm run test:e2e`) uses the provider URLs and keys you supply. A local suite skips when its endpoint or key is missing. The manual [DeepSeek workflow](../.github/workflows/e2e.yml) requires `DEEPSEEK_API_KEY`, `DEEPSEEK_BASE_URL` for Messages and `DEEPSEEK_PI_BASE_URL` for Chat Completions. The manual [pi-ai workflow](../.github/workflows/pi-ai-provider-e2e.yml) requires `DSH_PI_AI_OPENAI_BASE_URL` with `AZURE_OPENAI_API_KEY` and `DSH_PI_AI_ANTHROPIC_BASE_URL` with `ANTHROPIC_API_KEY`. In GitHub Actions, set the URLs as repository variables and append `_EXTERNAL` to each API key name when saving it as a repository secret.
- **Owner-local expected output** (`pnpm run test:expected`): keyless assembled CLI/process expectations without a recorded-session round trip. Drivers use `*.expected.e2e.ts` beside `tests/expected/`; CI runs built exports. Package/script expectations use `test`, while browser expectations use `test:web`.
- **Performance benchmarks** (`pnpm run test:bench`; required Linux PR gates `node 24 / benchmarks 1/3`, `2/3`, and `3/3`): `benchmarks/` groups user-path gates. It builds libraries and workers; timed code runs under plain Node, never TSX. Synthetic inputs enforce time, heap, and scaling budgets; package-local `.perf.ts` stays diagnostic ([benchmark rules](../benchmarks/AGENTS.md)).
- **Snapshot** (`pnpm run test:snapshot`): a top-level scenario's highest recorded parent generation supplies user input and model replay, then serves as the expected persisted result. Parent filenames are `session[.vN].jsonl`; child roles are `session.<ordinal>[.vN].jsonl`; v0 omits `.v0`, positive versions require lowercase `.vN`, and each filename must agree with its header. Process scenarios start through `dsh`: headless owns one-shot behavior, the SDK owns persistent control, ACP owns automation-protocol behavior, and Web retains browser/ARIA evidence beside the same Session. `snapshot.yml` declares the profile, composition/header class, recording policy, exceptional replay or input metadata, and workspace facts. Typed tokens preserve parent/child identity relationships; only header pins own prompt/schema sidecars. A mutating scenario independently compares the complete `workspace.expected/` tree, which record and refresh never rewrite. Use `test:snapshot:record` when a model transcript changes and `test:snapshot:refresh` when replay input remains valid; review every resulting diff.
- **Web browser snapshot** (`pnpm run test:web`; required Linux PR gate): The command builds plugin CSS, then compares all session-driven `snapshots/web/` and UI-only `apps/web/tests/expected/` output in Chromium; the model/reasoning picker also runs in WebKit. CI enforces read-only `DSH_SNAPSHOT=replay`; record/refresh stay local, with every diff reviewed ([web test lane](../apps/web/tests/README.md), [CI reference](../scripts/run-web-snapshots.ts)).

Session fixtures retain headers and payloads but omit body sequence/time envelopes; replay synthesizes them. Replay, record, and refresh select each parent/child role's highest generation. Current fixtures use the [writer format](session-format-status.md) in their filenames and headers, one row per event, and embedded compact Assistant streams. Historical fixtures retain their released representation; explicit `sessionFormat` owners preserve migration coverage. Follow the [format-version cookbook](cookbook/adding-a-session-format-version.md#snapshot-successors) to add successors without changing predecessors.

## How specs execute

Forks and [coverage partitions](../scripts/coverage-partitions.ts) run concurrently. Self-hosted runners share hosts and volumes. Process isolation leaves ports, predictable paths, external namespaces and inherited children shared. Own each resource through teardown. A spec passing only in isolation has a test defect. See [isolation](../.agents/skills/dsh-ci-test-reliability/SKILL.md), [dates](../.agents/skills/dsh-ci-test-reliability/SKILL.md#keep-expectations-independent-of-the-run-date), [flake diagnosis](../.agents/skills/dsh-ci-test-reliability/references/ci-flake-diagnosis.md) and [fork diagnostics](../scripts/coverage-fork-diagnostics.ts) (PID, file, code, signal).

CI retries failed Vitest specs once by default, except expected failures. Skipped retries remain failures. [Web replay](../scripts/run-web-vitest.ts) reruns eligible E2E files once in fresh workers on the original shard. Only initial failures count as retries. Reports retain outcomes, retry counts and available first errors. Explicit budgets, snapshots and local defaults remain unchanged.

## Testing with live providers

Live tests send prompts to your configured endpoint and may incur charges. Use trusted providers and skip only cases requiring missing credentials.

Export provider variables in the test shell. DeepSeek Messages uses `DEEPSEEK_BASE_URL` and `DEEPSEEK_API_KEY`. Remove `DEEPSEEK_BASE_URL` from the project’s `.env`. The [launcher](../packages/boot/app-boot/src/index.ts) rejects it there even with a shell override.

A **smoke test** starts a shipped `dsh` profile, sends a prompt and checks the result directly. For example, read the file the agent was asked to create ([postmortem 0001](postmortem/0001-acp-default-export-drops-inject.md)). Include multi-turn conversations, tool calls and mid-stream cancellation. Keep profile integrations under `apps/cli/tests/profiles/` and package-specific scenarios alongside their package tests.

## Prefer the real implementation over a mock

Mock only the expensive or non-deterministic boundary (LLM adapter, network, clock); keep everything downstream real. A hand-rolled stand-in proves the bridge moves bytes, not that the shipping tool behaves as asserted. Bridge tool-call tests keep the real tool registry and pipeline behind the scripted mock model: `makeBridgeHarness()` mounts the loop, session store, tool registry, and JSONL persistence with a `MockAdapter` as the only mock (packages/acp/acp/tests/harness.ts).

Recovery tests separate pre/post-chunk failures by step and prove failed chunks derive no message or tool side effect. Cover exhaustion, cancellation, policy composition, persistence, status, wire counts, transport-closing idle timeouts, and shipping Loader composition.

## Verify the world, not the self-report

An e2e assertion re-runs the command or re-reads the file externally; a keyword probe on the agent's own output lets a cheating agent pass. Assert untouched files are byte-identical. e2e tests own their resources: create it in the test, dispose in `afterEach` (even on failure/retry/timeout); shared fixtures live in a plain `tests/harness.ts`, never another `*.e2e.ts` (importing a spec re-registers its `describe` and duplicates real API calls).

## Test the real entry path

- Product-visible plugins require a non-unit REAL-composition test. Hand-built `ctx.use(...)` suites are insufficient: boot test-only `cordis.yml` through Loader and app/process, mock only external services or nondeterministic inputs, and assert model-visible request/log, durable state, or user-visible output. Keep opt-ins out of shipped defaults.
- A guard only guards if the regression fails it. For a plugin without `inject` (bundle/composition plugins), a Loader smoke stays green when a default export replaces the required named exports — add an explicit `expect('default' in mod).toBe(false)` plus an `unwrapExports` round-trip assertion, and prove it: introduce the regression, watch red, revert.
- "Real entry path" means the published artifact: a package `bin` runs built `lib/bin.js` under plain `node`, exposing failures tsx masks (settle races, module resolution, swallowed load failures). The same applies to non-index runtime entries (the Node program bootstrap `lib/process.js`) and singleton modules shared across bundles (`packages/sdk/server/tests/built-scope-carrier.e2e.ts`). Keep the built-artifact smokes green (`packages/examples/*/tests/built-bin.e2e.ts`, `packages/ptc-runtime/ptc-runtime-node/tests/built-lib.e2e.ts`), and assert a genuinely-missing config exits non-zero.

## Test resolution: source plane only

- Every vitest config points vite-tsconfig-paths at `tsconfig.base.json`; bare workspace imports resolve to `src` ([layout](development.md#typescript-project-layout)), never through package `exports` to built `lib/` — stale artifacts there load a second copy of module singletons. Built artifacts are consumed only explicitly, by `lib`-mode subprocesses and the built smokes below.

## Test subprocess launch modes

- CI and build-having lanes run every profile or Cordis-config subprocess from built `lib/` through the shared dual-mode launcher; do not hand-write `--import tsx` there.
- Protocol and operating-system fixtures that do not load Cordis run erasable `.ts` with Node, without tsx or the root paths map, unless their subprocess imports workspace packages (`daemonLaunchArgv`).
- Only a test whose subject is source-path resolution may select `src`, and it states that contract.

## When a snapshot test is required

Every non-trivial model-, protocol-, or human-visible change adds or updates a keyless recorded-session scenario in the same PR; package, e2e, mock-only, and rationale evidence does not replace the assembled transcript. Headless, SDK, ACP, and Web recordings live under `snapshots/session/`, `snapshots/sdk/`, `snapshots/acp/`, and `snapshots/web/`; a Web rendering may explicitly borrow another scenario's canonical session. Expected output that is not driven by a recorded session stays with its owning app, package, or script under `tests/expected/` and does not use the `*.snapshot.ts` suffix. [`dsh-session-snapshot`](../packages/test-support/session-snapshot/README.md) owns the shared storage rules and profile adapters. Agent-loop, session-lifecycle, and `SessionEventMap` changes update both SDK projections: `snapshots/sdk/` owns TypeScript, while [Python-runtime CI](../.github/workflows/ci-master.yml) owns `scripts/snapshots/python-sdk-single-exe/`. New capability seams and lifecycle or transcript variants name every required tier at plan time.
