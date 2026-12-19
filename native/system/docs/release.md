# Release

This checklist covers versioning, packing and offline verification of the native workspace. The workflow retains tarballs as build artifacts and does not publish to a registry.

## Versioning

The native workspace root and every platform/entry package share one version. Run the bump helper from the repository root:

```sh
pnpm --dir native/system release:bump patch          # or minor / major / x.y.z
```

It updates `native/system/package.json` and every `native/system/packages/*` manifest, refreshes the repository root lockfile (`--ignore-scripts --lockfile-only`), and runs `release:verify`. Explicit versions accept full semver including prereleases (`pnpm --dir native/system release:bump 0.0.0-test.0`). Keep `workspace:*` dependencies in source; pnpm converts them to concrete versions during pack.

Commit the updated manifests and root lockfile together. To bump, stage and commit in one step, use the following command in place of `release:bump`.

```sh
pnpm --dir native/system release:commit patch
```

The manual workflow accepts a branch or a tag. When you select a `node-addon-system-vX.Y.Z` tag, `release:verify` checks the version against every package. Creating a tag does not trigger packaging.

## Preflight

```sh
pnpm install --frozen-lockfile
pnpm --dir native/system build:ts
pnpm --dir native/system typecheck
pnpm --dir native/system test:entry
```

On a supported Linux or macOS host, also rehearse the pack path locally:

```sh
pnpm --dir native/system build:native
pnpm --dir native/system build:test-oracle
pnpm --dir native/system test:launcher
pnpm --dir native/system test:flock
pnpm --dir native/system test:packaging
node native/system/scripts/pack-release.mjs native/system/.release/npm --current-platform-only
node native/system/scripts/verify-packed-install.mjs native/system/.release/npm --current-platform-only
```

## Build the full package set

Run the manual [Node Addon System Release](../../../.github/workflows/node-addon-system-release.yml) workflow on the desired source revision. Each platform builds its native binaries on a matching runner. The final job assembles and validates every payload, packs the tarballs, checks an offline installation, then retains the verified `npm-tarballs` artifact for seven days.

The `publish-order.txt` file lists the platform packages before their shared entry package. The workflow needs read access to the repository and no registry credentials.
