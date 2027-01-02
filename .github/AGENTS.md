# Workflow guidance

Keep pull-request checks in `ci.yml`, `ci-windows.yml` and `ci-python.yml`. Their verdicts cover the blocking jobs for each platform (`all checks passed`, `windows checks passed` and `python checks passed`; draft PRs use separate Linux and Windows verdict names). Use native PowerShell on Windows. Wine, full serial checks, extra Python targets and manual benchmarks live in `ci-master.yml`, which targets `main`. [Python runtime CI](workflows/ci-python.yml) checks Linux/Windows x64 on pull requests and all five targets on `main` pushes; releases retain all five.

Default to GitHub-hosted runners. Repository operators can select `blacksmith` or `selfhosted` through `DSH_CI_FAILOVER_LINUX` and `DSH_CI_FAILOVER_WINDOWS` for the jobs that support them. Keep forks and Dependabot on ephemeral runners. The dedicated Linux pool uses the label `vm-backup` and the Windows pool uses `dsh-win-ci`.

Packaging retains verified artifacts with read-only repository permissions. Keep signing manual, separate from pull-request jobs and restricted to trusted source. Provision signing runners through `DESKTOP_WINDOWS_SIGNING_RUNNER`, `DESKTOP_MACOS_ARM64_SIGNING_RUNNER` or `DESKTOP_MACOS_X64_SIGNING_RUNNER`. The [packaging guide](../apps/desktop/packaging/README.md) covers machine setup. Keep provider API tests manual and credentials scoped to the steps that consume them.
