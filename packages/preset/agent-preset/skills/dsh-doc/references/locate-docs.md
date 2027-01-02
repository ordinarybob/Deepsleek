# Locate documentation and sources

Identify the running installation before using any checkout. Keep lookups read-only and cite files and versions. The Host file-read tool can read Desktop's `app.asar`. Use offsets and limits for long files.

## Identify the installation

Print only the needed variables. In bash use `printf '%s\n' "$DSH_PROFILE" "$DSH_INSTALL_DIR" "$DSH_NODE_EXECUTABLE"`. In PowerShell use `$env:DSH_PROFILE; $env:DSH_INSTALL_DIR; $env:DSH_NODE_EXECUTABLE`. Keep the loaded skill's Base directory. Check ASAR or source markers even for `DSH_PROFILE=desktop` (includes development launches) or `web` (installed or source). `DSH_PROFILE_DIR` is for the user's profile and plugins. Agent Mode and Legacy mode are session modes; neither identifies an installation layout.

Use `cordis_inspect` on Host `Runtime.getVersion` if available. Check `DSH_INSTALL_DIR/package.json` for `@deepseek-ai/dsh` and its version. A copy in the profile's `node_modules` may be stale. Resolve symlinks before comparing directories. If variables are missing, check the loaded skill's location or an inspected package directory and report any unverified facts. Never change profiles to obtain tools.

## Find the right guide

Under the verified `docs/`, read `user/guide/index.md` for setup and `user/guide/providers.md` for models. `user/index.md` is a redirect. The DeepSeek API card requires a Messages endpoint and key. Check settings or the presence of `DEEPSEEK_BASE_URL` and `DEEPSEEK_API_KEY` without printing secrets. The CLI rejects that URL variable in a project `.env`. Other providers have separate requirements.

## Source checkout

A source launch normally points `DSH_INSTALL_DIR` at `<root>/apps/cli`. Verify `<root>/pnpm-workspace.yaml`, `<root>/package.json` with name `@deepseek-ai/dsh-root`, and `<root>/apps/cli/package.json` with name `@deepseek-ai/dsh`. The loaded skill may instead locate the candidate root: its real directory is `<root>/packages/preset/agent-preset/skills/dsh-doc`, five parents below the root. Verify the same markers; a matching working-directory name is not evidence of the running installation.

Read user guides under `<root>/docs/user/guide/` and migration guides under `<root>/docs/upgrade-guide/`. The checkout's `apps/cli/docs` need not exist. Use `<root>/packages/README.md` to find the owning group, then `<root>/packages/<group>/<directory>/package.json` to verify the package name. Read that package's `README.md` and the owning file under `src/`; do not assume every package resolves from `apps/cli/node_modules`. Use the verified CLI manifest's version and identify the checkout used.

## Installed CLI package

Outside ASAR, verify the CLI manifest and `docs/` under `DSH_INSTALL_DIR`. Do not infer npm installation from missing checkout markers alone. The migration index is `docs/upgrade-guide/README.md`. Links outside `docs/` refer to the source checkout. Use the installed CLI README for launch commands.

Resolve a shipped package's exported `package.json` from this installation using the command below. Read its `README.md`, then `src/` where present. `lib/` contains built code. Some bundles expose only patches. Do not resolve against the current directory or assume a global npm path. For a user-added plugin, check Inspect's package directory if available.

## Desktop

For the packaged Desktop app, confirm that the installation or loaded skill path lies inside `app.asar` and the indicated runtime reports `process.versions.electron`. A Desktop development launch with verified checkout markers uses the source route above. Inside the archive, `DSH_INSTALL_DIR` still names the CLI package directory. Read its manifest, `docs/user/guide/index.md`, and `docs/upgrade-guide/README.md` through the Host file-read tool. Resolve other packages from the same anchor and read their README and `src/` through that tool.

Native grep/glob, `ls`, `cat`, and a Node executable chosen from `PATH` cannot traverse ASAR files. Do not unpack the app to answer a question. For directory listing or bounded search, use `DSH_NODE_EXECUTABLE`, the running Electron executable, with `ELECTRON_RUN_AS_NODE=1` as below. It supplies ASAR-aware filesystem reads; an ordinary Node runtime ignores that environment setting.

## Resolve a package with the running runtime

With Inspect available, `Config.listConfigs` filtered by `name` lists mounted entries; querying an `entry` supplies `packageDir`. Otherwise use the installation anchor and executable verified above. In bash:

```sh
ELECTRON_RUN_AS_NODE=1 "$DSH_NODE_EXECUTABLE" -e "console.log(require('node:path').dirname(require.resolve(process.argv[1] + '/package.json', { paths: [process.env.DSH_INSTALL_DIR] })))" @deepseek-ai/dsh-tool-bash
```

In PowerShell, use redirected process output and wait for the exit code. Windows Desktop's Electron is a GUI-subsystem executable, for which `&` does not reliably wait. Replace `$script` and `$arguments` for other reads:

```powershell
$script = @'
console.log(require('node:path').dirname(require.resolve(process.argv[1] + '/package.json', { paths: [process.env.DSH_INSTALL_DIR] })))
'@
$arguments = @('@deepseek-ai/dsh-tool-bash')
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$start = [System.Diagnostics.ProcessStartInfo]::new($env:DSH_NODE_EXECUTABLE)
foreach ($argument in @('-e', $script, '--') + $arguments) { $start.ArgumentList.Add($argument) }
$start.Environment['ELECTRON_RUN_AS_NODE'] = '1'
$start.UseShellExecute = $false
$start.RedirectStandardOutput = $true
$start.RedirectStandardError = $true
$start.StandardOutputEncoding = [System.Text.Encoding]::UTF8
$start.StandardErrorEncoding = [System.Text.Encoding]::UTF8
$process = [System.Diagnostics.Process]::Start($start)
$stderr = $process.StandardError.ReadToEndAsync()
$stdout = $process.StandardOutput.ReadToEnd()
$process.WaitForExit()
[Console]::Out.Write($stdout)
[Console]::Error.Write($stderr.Result)
exit $process.ExitCode
```

If the executable or anchor is absent, do not substitute an unrelated Node from PATH. Inspect or directly read verified files. A checkout found only from the skill locates source but does not prove the running CLI version. Verify that `../../package.json` relative to the skill's base names `@deepseek-ai/dsh-agent-preset` before using its version as the shipping skill package's version. For a custom or single-executable layout, report only locations and versions actually verified.

## Bounded lookup

Read one file at a time. Outside ASAR, search only a narrow known directory. Inside ASAR, run `require('node:fs').readdirSync(dir).slice(0, 200)` through the runtime above to list one directory. For search, use that runtime's `fs.statSync(file).size` to reject files above a chosen bound (for example 1 MiB) before `fs.readFileSync(file, 'utf8')`; split into lines, match a literal term, and print the path once and at most 20 matching lines of 200 characters each with line numbers and a truncation notice. Do not scan or dump whole package trees. Use the file-read tool's offsets for larger files. Read the installed upgrade index before selecting guides as `references/upgrading.md` describes. If a file is missing, state that limitation rather than substituting another version's documentation or source.
