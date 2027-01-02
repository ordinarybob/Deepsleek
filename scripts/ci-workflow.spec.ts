import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import * as yaml from 'js-yaml'
import { describe, expect, it, vi } from 'vitest'

function evaluateRunsOn(selector: unknown, context: Record<string, unknown>): unknown {
  if (typeof selector !== 'string') throw new TypeError('Runner selector must be a string')
  return runInNewContext(selector.trim().slice(3, -2), context, { timeout: 1000 })
}

const root = resolve(import.meta.dirname, '..')
const runnerPrivatePnpmDestination = /^\$\{\{ runner\.temp \}\}\/setup-pnpm-\$\{\{ github\.run_id \}\}-\$\{\{ github\.run_attempt \}\}$/
const nativeWindowsPnpmDestination = '${{ runner.temp }}/setup-pnpm-js-${{ github.run_id }}-${{ github.run_attempt }}-${{ github.job }}'

/** Assert one coverage shard restores platform-scoped timings and never saves them. */
function expectCoverageShardTimingRestore(lanes: Record<string, unknown>[], prefix: string): string {
  const key = prefix + '${{ github.run_id }}-${{ github.run_attempt }}'
  const restore = lanes.findIndex(step => step.name === 'Restore coverage duration history')
  expect(restore).toBeGreaterThan(lanes.findIndex(step => step.uses === 'actions/checkout@v7.0.1'))
  expect(lanes.findIndex(step => step.run === 'pnpm run check:ci:coverage-shard')).toBeGreaterThan(restore)
  expect(lanes[restore]).toMatchObject({
    uses: 'actions/cache/restore@v6.1.0',
    with: { path: '.coverage-times.json', key, 'restore-keys': `${prefix}\n` },
  })
  expect(lanes.filter(step => isRecord(step.with) && step.with.path === '.coverage-times.json' && step.uses === 'actions/cache/save@v6.1.0')).toEqual([])
  return key
}

describe('CI workflow', () => {
  it('bounds required PR jobs at twenty-three and budgets one optional Session report', () => {
    const ci = loadWorkflow('.github/workflows/ci.yml')
    const ciWindows = loadWorkflow('.github/workflows/ci-windows.yml')
    const ciPython = loadWorkflow('.github/workflows/ci-python.yml')
    const compatibility = workflowJob(ci, 'node-compat')
    const runtime = workflowJob(ciPython, 'python-runtime')
    if (!isRecord(ci.jobs)
      || !isRecord(ciWindows.jobs)
      || !isRecord(ciPython.jobs)
      || !isRecord(compatibility.strategy)
      || !isRecord(runtime.with)) {
      throw new TypeError('CI, CI Windows, and CI Python must define jobs, compatibility scheduling, and runtime inputs')
    }
    const compatibilityLimit = compatibility.strategy['max-parallel']
    const targets = runtime.with.targets
    if (typeof compatibilityLimit !== 'number' || typeof targets !== 'string') {
      throw new TypeError('CI requires a numeric compatibility limit and explicit runtime targets')
    }
    expect(Number.isInteger(compatibilityLimit)).toBe(true)
    expect(compatibilityLimit).toBeGreaterThan(0)
    expect(compatibilityLimit).toBe(2)
    expect(compatibility.strategy).toMatchObject({
      'fail-fast': false,
      matrix: { include: [{ node: '24.22.3' }, { node: 26 }] },
    })
    const pullRequestTargets = evaluateRunsOn(targets, { github: { event_name: 'pull_request' } })
    if (typeof pullRequestTargets !== 'string') throw new TypeError('CI Python targets must resolve to a string')
    expect(workflowJob(ci, 'all-checks-passed').needs).toContain('node-compat')
    // The web snapshot shards are the only other matrix: one job, one runner per shard.
    const webSnapshot = workflowJob(ci, 'node-24-web-snapshot')
    expect(webSnapshot.strategy).toEqual({ 'fail-fast': false, matrix: { shard: [1, 2] } })
    const webSnapshotShards = isRecord(webSnapshot.strategy) && isRecord(webSnapshot.strategy.matrix)
      && Array.isArray(webSnapshot.strategy.matrix.shard) ? webSnapshot.strategy.matrix.shard.length : 0
    const coverage = workflowJob(ci, 'node-24-coverage')
    if (!isRecord(coverage.strategy) || !isRecord(coverage.strategy.matrix)) {
      throw new TypeError('Linux coverage must define a shard matrix')
    }
    const { shard } = coverage.strategy.matrix
    expect(coverage.strategy).toEqual({ 'fail-fast': false, matrix: { shard } })
    const shardsFor = (mode: string) => evaluateRunsOn(shard, {
      vars: { DSH_CI_FAILOVER_LINUX: mode },
      fromJSON: JSON.parse,
    })
    const blacksmithShards = shardsFor('blacksmith')
    expect(blacksmithShards).toEqual([1, 2, 3])
    for (const mode of ['', 'hosted', 'selfhosted', 'unexpected']) {
      expect(shardsFor(mode)).toEqual([1, 2])
    }
    const coverageLanes = Array.isArray(blacksmithShards) ? blacksmithShards.length : 0
    const shardId = '${{ matrix.shard }}/${{ strategy.job-total }}'
    expect(coverage.name).toBe(`node 24 / coverage ${shardId}`)
    expect(coverage.env).toMatchObject({ DSH_COVERAGE_SHARD: shardId })
    expect(workflowJob(ci, 'node-24-coverage-report').needs).toBe('node-24-coverage')
    const reportRunner = String(workflowJob(ci, 'node-24-coverage-report')['runs-on'])
    expect(reportRunner).toContain("'blacksmith-8vcpu-ubuntu-2404'")
    expect(reportRunner).toContain("'ubuntu-24.04'")
    // Windows keeps two shards on every pool.
    const windowsCoverage = workflowJob(ciWindows, 'windows-coverage')
    expect(windowsCoverage.strategy).toEqual({ 'fail-fast': false, matrix: { shard: [1, 2] } })
    expect(windowsCoverage.name).toBe('windows node 24 / coverage ${{ matrix.shard }}/2')
    const windowsCoverageLanes = isRecord(windowsCoverage.strategy) && isRecord(windowsCoverage.strategy.matrix)
      && Array.isArray(windowsCoverage.strategy.matrix.shard) ? windowsCoverage.strategy.matrix.shard.length : 0
    expect(windowsCoverageLanes).toBe(2)
    expect(workflowJob(ciWindows, 'windows-coverage-report').needs).toBe('windows-coverage')
    const windowsReportRunner = String(workflowJob(ciWindows, 'windows-coverage-report')['runs-on'])
    expect(windowsReportRunner).toContain("'blacksmith-8vcpu-windows-2025'")
    expect(windowsReportRunner).toContain("'windows-2025'")
    // The three benchmark phases run as one matrix; their report job renders after them.
    const bench = workflowJob(ci, 'node-24-bench')
    expect(bench.strategy).toEqual({
      'fail-fast': false,
      matrix: { include: [{ shard: 1, phase: 'first' }, { shard: 2, phase: 'last' }, { shard: 3, phase: 'desktop' }] },
    })
    const benchPhases = isRecord(bench.strategy) && isRecord(bench.strategy.matrix)
      && Array.isArray(bench.strategy.matrix.include) ? bench.strategy.matrix.include.length : 0
    expect(workflowJob(ci, 'node-24-bench-report').needs).toBe('node-24-bench')
    const ordinaryJobs = Object.entries(ci.jobs)
      .filter(([name]) => !['node-compat', 'all-checks-passed', 'node-24-web-snapshot', 'node-24-coverage', 'node-24-coverage-report', 'node-24-bench', 'node-24-bench-report'].includes(name))
    for (const [name, job] of ordinaryJobs) {
      if (!isRecord(job)) throw new TypeError(`${name} must define a job`)
      expect(job).not.toHaveProperty('strategy')
      expect(job).not.toHaveProperty('uses')
    }
    // Compatibility tests and Windows builds start independently.
    expect(compatibility.needs).toBeUndefined()
    expect(workflowJob(ciWindows, 'windows-build').needs).toBeUndefined()
    // Python reports its own required verdict, so neither its jobs nor a
    // reusable workflow caller remain in the Linux or Windows workflow.
    expect(Object.keys(ci.jobs).filter(name => name.startsWith('python'))).toEqual([])
    expect(Object.keys(ciWindows.jobs)).not.toContain('python-runtime')

    const pythonSdk = workflowJob(ciPython, 'python-sdk')
    expect(pythonSdk).not.toHaveProperty('strategy')
    expect(pythonSdk).not.toHaveProperty('uses')
    expect(runtime.needs).toBe('python-sdk')
    expect(runtime.strategy).toBeUndefined()
    expect(evaluateRunsOn(runtime.with.targets, { github: { event_name: 'pull_request' } })).toBe('node24-linux-x64,node24-win-x64')
    expect(runtime.uses).toBe('./.github/workflows/build-exe-for-python-sdk.yml')
    const windowsJobs = Object.entries(ciWindows.jobs)
      .filter(([name]) => !['windows-checks-passed', 'windows-coverage', 'windows-coverage-report'].includes(name))
    for (const [name, job] of windowsJobs) {
      if (!isRecord(job)) throw new TypeError(`${name} must define a job`)
      expect(job).not.toHaveProperty('strategy')
      expect(job).not.toHaveProperty('uses')
    }

    const builder = loadWorkflow('.github/workflows/build-exe-for-python-sdk.yml')
    if (!isRecord(builder.jobs)) throw new TypeError('Python runtime builder must define jobs')
    expect(Object.keys(builder.jobs).sort()).toEqual(['build', 'plan', 'sdk-wheel'])
    const plan = workflowJob(builder, 'plan')
    const wheel = workflowJob(builder, 'sdk-wheel')
    const build = workflowJob(builder, 'build')
    expect(plan.needs).toBeUndefined()
    expect(plan.strategy).toBeUndefined()
    expect(plan.uses).toBeUndefined()
    expect(wheel.needs).toBe('plan')
    expect(wheel.strategy).toBeUndefined()
    expect(wheel.uses).toBeUndefined()
    expect(build.needs).toEqual(['plan', 'sdk-wheel'])
    expect(build.uses).toBeUndefined()
    if (!isRecord(build.strategy)) throw new TypeError('Python runtime build must define its target matrix')
    expect(build.strategy.matrix).toEqual({ include: '${{ fromJSON(needs.plan.outputs.matrix) }}' })

    // Python's runtime targets start only after the SDK suite; Windows starts
    // immediately. Plan and wheel stages precede the two-target matrix.
    // Both Windows coverage shards run beside the build. The report waits for them.
    const windowsActive = windowsJobs.length + windowsCoverageLanes
    // The lint lane owns its own runner, so it raises the ceiling by one; the
    // self-hosted failover pool is still admitted only up to its own limit.
    // The build job and the jobs that need it never run together, so the
    // Linux peak is the larger of two phases: the build beside the jobs that
    // do not need it, or its downstream jobs beside them. The coverage and
    // benchmark reports start only after their respective matrices finish.
    const needsBuild = (job: unknown): boolean => isRecord(job) && [job.needs].flat().includes('node-24-build')
    expect(ordinaryJobs.map(([name]) => name)).toContain('node-24-build')
    expect(needsBuild(webSnapshot)).toBe(true)
    expect(needsBuild(bench)).toBe(true)
    expect(needsBuild(coverage)).toBe(false)
    const afterBuild = ordinaryJobs.filter(([, job]) => needsBuild(job)).length
    const besideBuild = ordinaryJobs.length - afterBuild - 1
    const whileBuilding = besideBuild + 1 + coverageLanes
    const onBuildOutput = besideBuild + afterBuild + webSnapshotShards + coverageLanes + benchPhases
    const linuxActive = Math.max(whileBuilding, onBuildOutput)
    const beforeSdk = linuxActive + compatibilityLimit + windowsActive + 1
    const afterSdk = linuxActive + compatibilityLimit + windowsActive + Math.max(1, pullRequestTargets.split(',').length)
    expect(beforeSdk).toBeLessThanOrEqual(22)
    expect(afterSdk).toBeLessThanOrEqual(23)
  })

  it('keeps required PR verdicts covering runtime and platform jobs', () => {
    const verdicts = [
      ['ci.yml', 'all-checks-passed'],
      ['ci-windows.yml', 'windows-checks-passed'],
      ['ci-python.yml', 'python-checks-passed'],
    ] as const
    const blocking: string[] = []
    for (const [file, name] of verdicts) {
      const workflow = loadWorkflow('.github/workflows/' + file)
      const verdict = workflowJob(workflow, name)
      if (!isRecord(workflow.jobs) || !Array.isArray(verdict.needs)) {
        throw new TypeError(`${file} must define jobs and the ${name} verdict needs`)
      }
      const jobs = workflow.jobs
      expect(verdict.needs.every(id => typeof id === 'string' && id in jobs)).toBe(true)
      blocking.push(...(verdict.needs as string[]))
    }
    // A draft verdict must see a failed shard even when its report is skipped.
    const ci = loadWorkflow('.github/workflows/ci.yml')
    if (!isRecord(ci.jobs)) throw new TypeError('ci.yml must define jobs')
    const covered = new Set<string>()
    const visit = (id: string): void => {
      if (covered.has(id)) return
      covered.add(id)
      const needs = workflowJob(ci, id).needs
      for (const need of Array.isArray(needs) ? needs : typeof needs === 'string' ? [needs] : []) {
        if (typeof need === 'string') visit(need)
      }
    }
    for (const id of workflowJob(ci, 'all-checks-passed').needs as string[]) visit(id)
    // The benchmark report only renders results; node-24-bench owns the verdict.
    const bookkeeping = ['all-checks-passed', 'node-24-bench-report']
    expect(Object.keys(ci.jobs).filter(id => !bookkeeping.includes(id) && !covered.has(id))).toEqual([])
    expect(blocking).not.toContain('node-24-bench-report')
    // Every blocking lane must contribute to a branch-protection verdict.
    expect(blocking.sort()).toEqual([
      'node-24',
      'node-24-bench',
      'node-24-build',
      'node-24-consumers',
      'node-24-coverage',
      'node-24-coverage-report',
      'node-24-lint',
      'node-24-typecheck-cross-check',
      'node-24-web-snapshot',
      'node-compat',
      'python-runtime',
      'python-sdk',
      'windows-build',
      'windows-coverage',
      'windows-coverage-report',
      'windows-native-tests',
    ])
  })

  it('type-checks pull requests a second time with the other TypeScript major, after the build', () => {
    const ci = loadWorkflow('.github/workflows/ci.yml')
    const crossCheck = workflowJob(ci, 'node-24-typecheck-cross-check')
    const lint = workflowJob(ci, 'node-24-lint')
    if (!Array.isArray(crossCheck.steps) || !Array.isArray(lint.steps)) {
      throw new TypeError('The cross-check and lint jobs must define steps')
    }
    expect(crossCheck.name).toBe('node 24 / typecheck (other TypeScript major)')
    expect(crossCheck.needs).toBe('node-24-build')
    expect(crossCheck['runs-on']).toBe(lint['runs-on'])
    // Serial steps keep the two faces' compilations apart; a required check must not fail intermittently.
    expect(crossCheck.env).toEqual({ DSH_GATE_CONCURRENCY: '1' })
    // It compiles a clean checkout: every step before the type check is a step of the lint lane, and none
    // restores the build output, whose incremental state the other major does not accept. Both end by uploading results.
    expect(crossCheck.steps.slice(0, -2)).toEqual(lint.steps.slice(0, -3))
    expect(crossCheck.steps.at(-2)).toEqual({ name: 'Type-check with the other TypeScript major', run: 'pnpm run typecheck:cross-check' })
    expect(JSON.stringify(crossCheck.steps)).not.toContain('build-output')
    // The job names no compiler: the compiler that builds on the runner decides which one checks.
    expect(JSON.stringify(crossCheck)).not.toMatch(/typescript[67]|tsrs|DSH_(?:LEGACY_)?TYPESCRIPT_COMPILER/)
    const scripts = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> }
    expect(scripts.scripts['typecheck:cross-check']).toBe('tsx scripts/build.ts --scope typecheck --cross-check')
  })

  it('passes the legacy compiler switch to every workflow from one repository variable', () => {
    const files = readdirSync(resolve(root, '.github/workflows')).filter(file => /\.ya?ml$/.test(file))
    expect(files).toEqual(expect.arrayContaining(['ci.yml', 'ci-windows.yml', 'ci-master.yml', 'release-package.yml']))
    for (const file of files) {
      const workflow = loadWorkflow(`.github/workflows/${file}`)
      // Every file carries the line, whether or not its jobs compile: a reusable workflow does not inherit the
      // env of its caller. An unset repository variable expands to the empty string, which leaves the switch off.
      expect(
        isRecord(workflow.env) ? workflow.env.DSH_LEGACY_TYPESCRIPT_COMPILER : undefined,
        `${file} must pass the legacy compiler switch in its top-level env`,
      ).toBe('${{ vars.DSH_LEGACY_TYPESCRIPT_COMPILER }}')
      // No job or step sets the switch or names a compiler, so the variable alone decides for every workflow.
      expect(JSON.stringify(workflow.jobs), `${file} must not set the switch or name a compiler in a job`)
        .not.toMatch(/DSH_(?:LEGACY_)?TYPESCRIPT_COMPILER|\btypescript[67]\b|\btsrs\b/)
    }
  })

  it('retains aggregate diagnostics in required builds and manual packaging', () => {
    for (const [file, name, command] of [
      ['ci.yml', 'node-24-build', 'pnpm run check:ci:build'],
      ['ci.yml', 'node-24-consumers', 'pnpm run check:ci:consumers-prebuilt'],
      ['ci.yml', 'node-24-web-snapshot', 'pnpm run check:ci:web-snapshot-prebuilt'],
      ['ci-windows.yml', 'windows-build', 'pnpm run check:ci:windows-blocking'],
    ] as const) {
      const job = workflowJob(loadWorkflow('.github/workflows/' + file), name)
      expect(job.steps).toContainEqual(expect.objectContaining({ run: command }))
    }
    expect(workflowJob(loadWorkflow('.github/workflows/release-package.yml'), 'pack').steps)
      .toContainEqual(expect.objectContaining({ name: 'Build', run: 'pnpm run build:official --serial' }))
    const scripts = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as { scripts: Record<string, string> }
    const hostSteps = scripts.scripts['build:lib:host']!.split(' && ')
    expect(hostSteps[0]).toBe('tsx scripts/compile-referenced-projects.ts host-libraries')
    expect(hostSteps).toContain('tsc-compat -p tsconfig.host.json')
    expect(hostSteps.at(-1)).toBe('pnpm --filter @deepseek-ai/dsh-desktop run bundle')
    expect(scripts.scripts['build:lib:client']).toContain('tsc-compat -b tsconfig.client.json')
    expect(scripts.scripts.typecheck).toBe('tsx scripts/build.ts --scope typecheck')
  })

  it('node-24-web-snapshot installs browsers over HTTPS archives while the build output downloads', () => {
    const jobName = 'node-24-web-snapshot'
    const job = workflowJob(loadWorkflow('.github/workflows/ci.yml'), jobName)
    if (!Array.isArray(job.steps)) throw new TypeError(`${jobName} must define steps`)
    const names = job.steps.map(step => isRecord(step) ? step.name : undefined)
    const order = ['Install dependencies and prepare bubblewrap', 'Use HTTPS for Ubuntu archives',
      'Start Playwright browser install', 'Download build output', 'Unpack build output',
      'Wait for Playwright browsers', 'Run web browser snapshot shard'].map(name => names.indexOf(name))
    expect(order).not.toContain(-1)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    expect(isRecord(job.env) && 'DSH_CI_PLAYWRIGHT_INSTALL' in job.env).toBe(false)
    const start: unknown = job.steps.find(step => isRecord(step) && step.name === 'Start Playwright browser install')
    if (!isRecord(start) || !isRecord(start.env)) throw new TypeError('the Playwright install step must define env')
    expect(String(start.env.PLAYWRIGHT_INSTALL_MODE)).toContain("&& 'browsers' || 'with-deps'")
    expect(String(start.run)).toContain('exec playwright install "${deps[@]}" chromium webkit || status=$?')
  })

  it('saves versioned Playwright browsers only from the first hosted master shard', () => {
    const job = workflowJob(loadWorkflow('.github/workflows/ci.yml'), 'node-24-web-snapshot')
    if (!Array.isArray(job.steps)) throw new TypeError('node-24-web-snapshot must define steps')
    const steps = job.steps.filter(isRecord)
    const path = '${{ env.PLAYWRIGHT_BROWSERS_PATH }}'
    const cache = steps.filter(step => isRecord(step.with) && step.with.path === path)
    expect(cache).toHaveLength(2)
    const [restore, save] = cache
    if (!restore || !save) throw new TypeError('Playwright must have a cache reader and writer')
    const hosted = "vars.DSH_CI_FAILOVER_LINUX != 'selfhosted' || github.event.pull_request.user.login == 'dependabot[bot]'"
    const version = steps.findIndex(step => step.id === 'playwright')
    expect(steps[version]).toMatchObject({ if: hosted, 'working-directory': 'apps/web', 'continue-on-error': true })
    expect(steps[version]?.run).toContain('require("playwright/package.json").version')
    expect(restore).toMatchObject({
      id: 'browsers',
      if: "steps.playwright.outcome == 'success' && steps.playwright.outputs.version != ''",
      uses: 'actions/cache/restore@v6.1.0',
      'continue-on-error': true,
    })
    expect(job['runs-on']).toContain('-ubuntu-2404')
    expect(job['runs-on']).toContain('ubuntu-24.04')
    const archive = { path, key: 'playwright-${{ runner.os }}-${{ runner.arch }}-ubuntu24-${{ steps.playwright.outputs.version }}-chromium-webkit' }
    expect(restore.with).toEqual(archive)
    expect(save).toMatchObject({
      uses: 'actions/cache/save@v6.1.0',
      if: "github.event_name == 'push' && github.ref == 'refs/heads/main' && matrix.shard == 1 && steps.browsers.outcome == 'success' && steps.browsers.outputs.cache-hit != 'true'",
      'continue-on-error': true,
      with: archive,
    })
    const index = (name: string) => steps.findIndex(step => step.name === name)
    expect(version).toBeGreaterThan(index('Install dependencies and prepare bubblewrap'))
    expect(steps.indexOf(restore)).toBeGreaterThan(version)
    expect(steps.indexOf(restore)).toBeLessThan(index('Start Playwright browser install'))
    expect(steps.indexOf(save)).toBeGreaterThan(index('Wait for Playwright browsers'))
    expect(steps.indexOf(save)).toBeLessThan(index('Run web browser snapshot shard'))
  })

  it('reuses one pnpm store cache per OS through a master-published cache', () => {
    const key = "${{ runner.os }}-node-${{ env.PRIMARY_NODE_VERSION }}-pnpm-${{ hashFiles('pnpm-lock.yaml') }}"
    const restoreKeys = '${{ runner.os }}-node-${{ env.PRIMARY_NODE_VERSION }}-pnpm-\n'
    const path = '${{ steps.pnpm-store.outputs.path }}'
    const lanes: Array<{
      file: string
      jobs: string[]
      saver: string
      guard: string
      unguardedRestore: string[]
      configure: { shell: string | undefined; if: string | undefined }
    }> = [
      {
        file: '.github/workflows/ci.yml',
        jobs: ['node-24', 'node-24-coverage', 'node-24-coverage-report', 'node-24-lint', 'node-24-bench', 'node-24-build', 'node-24-typecheck-cross-check', 'node-24-consumers', 'node-24-web-snapshot'],
        saver: 'node-24',
        guard: "vars.DSH_CI_FAILOVER_LINUX != 'selfhosted' || github.event.pull_request.user.login == 'dependabot[bot]'",
        unguardedRestore: ['node-24-bench'],
        configure: { shell: undefined, if: undefined },
      },
      {
        file: '.github/workflows/ci-windows.yml',
        jobs: ['windows-build', 'windows-coverage', 'windows-coverage-report', 'windows-native-tests'],
        saver: 'windows-build',
        guard: "vars.DSH_CI_FAILOVER_WINDOWS != 'selfhosted' || github.event.pull_request.user.login == 'dependabot[bot]'",
        unguardedRestore: [],
        configure: { shell: 'pwsh', if: "vars.DSH_CI_FAILOVER_WINDOWS != 'selfhosted' || github.event.pull_request.user.login == 'dependabot[bot]'" },
      },
    ]
    for (const lane of lanes) {
      const workflow = loadWorkflow(lane.file)
      const saves: Array<Record<string, unknown>> = []
      for (const jobName of lane.jobs) {
        const job = workflowJob(workflow, jobName)
        if (!Array.isArray(job.steps)) throw new TypeError(`${jobName} must define steps`)
        const steps = job.steps.filter(isRecord)
        const restores = steps.filter(step => step.id === 'pnpm-store-cache' && step.uses === 'actions/cache/restore@v6.1.0')
        expect(restores, jobName).toHaveLength(1)
        const restore = restores[0]
        if (restore === undefined) throw new TypeError(`${jobName} must restore the pnpm store`)
        expect(restore).toMatchObject({ with: { path, key, 'restore-keys': restoreKeys } })
        if (lane.unguardedRestore.includes(jobName)) expect(restore.if, jobName).toBeUndefined()
        else expect(restore.if, jobName).toBe(lane.guard)
        const restoreIndex = steps.indexOf(restore)
        const configure = steps.findIndex(step => step.id === 'pnpm-store')
        expect(configure, jobName).toBeGreaterThan(-1)
        expect(configure, jobName).toBeLessThan(restoreIndex)
        const configureStep = steps[configure]
        if (configureStep === undefined) throw new TypeError(`${jobName} must configure the pnpm store path`)
        expect(configureStep.name, jobName).toBe('Configure pnpm store path')
        expect(configureStep.if, jobName).toBe(lane.configure.if)
        expect(configureStep.shell, jobName).toBe(lane.configure.shell)
        expect(String(configureStep.run), jobName).toContain('PNPM_CONFIG_STORE_DIR=')
        expect(String(configureStep.run), jobName).toContain('pnpm store path --silent')
        expect(String(configureStep.run), jobName).toContain('GITHUB_OUTPUT')
        const install = steps.findIndex((step, index) => index > restoreIndex
          && typeof step.name === 'string' && step.name.startsWith('Install'))
        expect(install, jobName).toBeGreaterThan(restoreIndex)
        const savesHere = steps.filter(step => step.uses === 'actions/cache/save@v6.1.0'
          && isRecord(step.with) && step.with.path === path)
        if (jobName === lane.saver) {
          expect(savesHere, jobName).toHaveLength(1)
          const save = savesHere[0]
          if (save === undefined) throw new TypeError(`${jobName} must save the pnpm store`)
          expect(steps.indexOf(save), jobName).toBeGreaterThan(install)
          saves.push(save)
        } else expect(savesHere, jobName).toEqual([])
      }
      expect(saves, lane.file).toHaveLength(1)
      expect(saves[0]).toMatchObject({
        if: `(${lane.guard}) && github.event_name == 'push' && github.ref == 'refs/heads/main' && steps.pnpm-store-cache.outputs.cache-hit != 'true'`,
        'continue-on-error': true,
        with: { path, key },
      })
    }
  })

  it('writes the web snapshot shard shares once for every shard', () => {
    const job = workflowJob(loadWorkflow('.github/workflows/ci.yml'), 'node-24-web-snapshot')
    expect(job.name).toBe('node 24 / web snapshots ${{ matrix.shard }}/2')
    expect(job.env).toMatchObject({ DSH_WEB_SNAPSHOT_SHARD: '${{ matrix.shard }}/2', DSH_WEB_SNAPSHOT_SHARD_SHARES: '0.54,0.46' })
  })

  it('builds the Linux Office runtime beside the consumer gates and fails on its status', () => {
    const job = workflowJob(loadWorkflow('.github/workflows/ci.yml'), 'node-24-consumers')
    if (!Array.isArray(job.steps)) throw new TypeError('node-24-consumers must define steps')
    const names = job.steps.map(step => isRecord(step) ? step.name : undefined)
    expect(names.slice(-4, -1)).toEqual(['Start the Linux Office runtime build', 'Run compatibility, snapshot, and artifact gates', 'Wait for the Linux Office runtime'])
    expect(job.steps.at(-2)).toMatchObject({ if: "${{ !cancelled() && steps.office-runtime.outcome == 'success' }}" })
    const start: unknown = job.steps.at(-4)
    if (!isRecord(start)) throw new TypeError('the Office runtime step must be a mapping')
    expect(start.id).toBe('office-runtime')
    expect(String(start.run)).toContain('pnpm run prepare:primary-runtime --target linux-x64')
  })

  it('builds artifacts only for the API e2e tests on every event', () => {
    const job = workflowJob(loadWorkflow('.github/workflows/e2e.yml'), 'e2e')
    expect(job.steps).toContainEqual(expect.objectContaining({ name: 'Build (lib for the e2e example bins)', run: 'pnpm run build:artifacts --profile official' }))
  })

  it('selects artifact builds only for PR package builds', () => {
    for (const [file, pullRequest, otherwise] of [
      // release:pack refuses to pack the @deepseek-ai/dsh documentation a build did not stage, so the PR lane stages it too.
      ['release.yml', 'pnpm run build:artifacts --profile official --stage-dsh-docs', 'pnpm run build:official'],
      ['release-vendor.yml', 'pnpm exec tsx scripts/compile-referenced-projects.ts host-libraries', 'pnpm run build:lib:host'],
    ] as const) {
      const job = workflowJob(loadWorkflow('.github/workflows/' + file), 'pack')
      if (!Array.isArray(job.steps)) throw new TypeError(`${file} pack must define steps`)
      const step = job.steps.filter(isRecord).find(candidate => typeof candidate.run === 'string'
        && (candidate.run.includes('build:artifacts') || candidate.run.includes('host-libraries')))
      const expression = `github.event_name == 'pull_request' && '${pullRequest}' || '${otherwise}'`
      expect(step?.run).toBe(`\${{ ${expression} }}`)
      for (const event of ['pull_request', 'push', 'workflow_dispatch']) {
        const selected: unknown = runInNewContext(expression, { github: { event_name: event } }, { timeout: 1000 })
        expect(selected).toBe(event === 'pull_request' ? pullRequest : otherwise)
      }
    }
  })

  it('builds artifacts only for every Python runtime target', () => {
    const job = workflowJob(loadWorkflow('.github/workflows/build-exe-for-python-sdk.yml'), 'build')
    if (!Array.isArray(job.steps)) throw new TypeError('Python runtime builder must define steps')
    const steps = job.steps.filter(isRecord)
    const buildIndex = steps.findIndex(step => step.name === 'Build single-exe')
    const execute = steps[buildIndex]
    const compiler = steps.findIndex(step => typeof step.run === 'string' && step.run.includes('musl-tools'))
    expect(compiler).toBeGreaterThanOrEqual(0)
    expect(steps[compiler]).toMatchObject({ if: "runner.os == 'Linux'" })
    expect(buildIndex).toBeGreaterThan(compiler)
    expect(steps.some(step => step.run === 'pnpm run build:artifacts')).toBe(false)
    // No target or trigger selects the complete build, whose Host aggregate check needs more memory than a standard runner has.
    expect(execute).toMatchObject({
      env: { DSH_BUILD_CLIENT_PROFILE: 'official' },
      run: 'pnpm exec tsx scripts/build-exe-for-python-sdk.ts --targets=${{ matrix.target }} --build-artifacts',
    })
  })

  it('prepares confinement before Node compatibility smokes', () => {
    const job = workflowJob(loadWorkflow('.github/workflows/ci.yml'), 'node-compat')
    if (!Array.isArray(job.steps)) throw new TypeError('Node compatibility job must define steps')
    const steps = job.steps.filter(isRecord)
    const preparation = steps.findIndex(step => step.run === 'bash scripts/prepare-ci-bubblewrap.sh')
    const smoke = steps.findIndex(step => step.run === 'pnpm run check:node-compat')
    expect(preparation).toBeGreaterThanOrEqual(0)
    expect(smoke).toBeGreaterThan(preparation)
    expect(steps[preparation]).not.toHaveProperty('continue-on-error', true)
  })

  // Called workflows inherit the caller's name and run ID. These group expressions
  // use only simple property reads, comparisons and short-circuit operators.
  function scheduling(file: string, event: string, ref: string, runId: number, caller?: string) {
    const { name, concurrency } = loadWorkflow('.github/workflows/' + file)
    if (!isRecord(concurrency) || typeof concurrency.group !== 'string') throw new TypeError(`${file} needs a group`)
    const context = {
      github: { workflow: caller ?? name, event_name: event, ref, run_id: String(runId) },
      inputs: { ci: event === 'push' || event === 'pull_request', release: caller === 'Release (Python)' },
    }
    const group = concurrency.group.replace(/\$\{\{[^{}]+\}\}/g, token => String(evaluateRunsOn(token, context)))
    const cancel = concurrency['cancel-in-progress']
    return { group, cancel: typeof cancel === 'string' ? evaluateRunsOn(cancel, context) : cancel }
  }

  it('isolates three consecutive main pushes across callers, platforms and the nested builder', () => {
    const main = 'refs/heads/main'
    const groups = new Set<string>()
    for (const file of ['ci-master.yml', 'ci.yml', 'ci-windows.yml', 'ci-python.yml', 'build-exe-for-python-sdk.yml']) {
      for (const run of [101, 102, 103]) {
        const { group, cancel } = scheduling(file, 'push', main, run, 'CI main')
        expect(cancel, file).toBe(false)
        expect(groups, file).not.toContain(group)
        groups.add(group)
      }
    }
    const manual = scheduling('ci-master.yml', 'workflow_dispatch', main, 104)
    expect(manual.cancel).toBe(true)
    expect(groups).not.toContain(manual.group)
  })

  it.each(['release.yml', 'release-vendor.yml', 'node-addon-system.yml'])(
    '%s keeps every main push separate from manual runs', (file) => {
      const main = 'refs/heads/main'
      const pushes = [101, 102, 103].map(run => scheduling(file, 'push', main, run))
      const groups = new Set(pushes.map(push => push.group))
      expect(groups.size).toBe(3)
      expect(pushes.every(push => push.cancel === false)).toBe(true)
      expect(groups).not.toContain(scheduling(file, 'workflow_dispatch', main, 104).group)
    },
  )

  it.each([
    'ci.yml', 'ci-windows.yml', 'ci-python.yml', 'build-exe-for-python-sdk.yml',
    'release.yml', 'release-vendor.yml', 'node-addon-system.yml',
  ])('%s supersedes earlier runs of the same PR only', (file) => {
    const caller = file === 'build-exe-for-python-sdk.yml' ? 'CI Python' : undefined
    const first = scheduling(file, 'pull_request', 'refs/pull/42/merge', 101, caller)
    expect(first.cancel).toBe(true)
    expect(scheduling(file, 'pull_request', 'refs/pull/42/merge', 102, caller)).toEqual(first)
    expect(scheduling(file, 'pull_request', 'refs/pull/43/merge', 103, caller).group).not.toBe(first.group)
  })

  it('keeps release-owned Python builds separate from direct dispatches', () => {
    const file = 'build-exe-for-python-sdk.yml'
    const ref = 'refs/heads/main'
    const release = scheduling(file, 'workflow_dispatch', ref, 101, 'Release (Python)')
    expect(release.cancel).toBe(false)
    expect(scheduling(file, 'workflow_dispatch', ref, 102).group).not.toBe(release.group)
  })

  it('retains manual packages through completion', () => {
    for (const name of ['python-release.yml', 'node-addon-system-release.yml', 'package-ssh-helper.yml']) {
      expect(loadWorkflow('.github/workflows/' + name).concurrency).toMatchObject({ 'cancel-in-progress': false })
    }
  })

  it('skips coverage-history uploads on cancellation but retains Wine cleanup', () => {
    const coverage = workflowJob(loadWorkflow('.github/workflows/ci-windows.yml'), 'windows-coverage-report')
    const wine = workflowJob(loadWorkflow('.github/workflows/ci-master.yml'), 'windows')
    expect(coverage.steps).toContainEqual(expect.objectContaining({
      name: 'Save coverage duration history', if: '${{ !cancelled() }}',
    }))
    expect(wine.steps).toContainEqual(expect.objectContaining({ name: 'Shut down wineserver', if: 'always()' }))
  })

  it('restores Linux coverage timings on the shards and saves the merged timings only from the report job', () => {
    const ci = loadWorkflow('.github/workflows/ci.yml')
    const prefix = "coverage-times-Linux-${{ runner.environment }}-${{ vars.DSH_CI_FAILOVER_LINUX || 'enterprise' }}-"
    const stepsOf = (jobName: string): Record<string, unknown>[] => {
      const job = workflowJob(ci, jobName)
      if (!Array.isArray(job.steps)) throw new TypeError(`${jobName} must define steps`)
      return job.steps.filter(isRecord)
    }
    const lanes = stepsOf('node-24-coverage')
    const key = expectCoverageShardTimingRestore(lanes, prefix)
    const report = stepsOf('node-24-coverage-report')
    const merge = report.findIndex(step => step.run === 'pnpm run test:coverage:merge-shards "$RUNNER_TEMP/coverage-shards"')
    expect(report[merge]).toMatchObject({ env: { NODE_OPTIONS: '--max-old-space-size=4096' } })
    expect(workflowJob(ci, 'node-24-coverage').outputs).toMatchObject({ 'shard-count': '${{ strategy.job-total }}' })
    expect(lanes.find(step => step.name === 'Upload coverage shard blobs')).toMatchObject({
      with: { name: 'coverage-blobs-linux-${{ strategy.job-total }}-${{ matrix.shard }}', overwrite: true },
    })
    expect(report.find(step => step.name === 'Download coverage shard blobs')).toMatchObject({
      with: { pattern: 'coverage-blobs-linux-${{ needs.node-24-coverage.outputs.shard-count }}-*', path: '${{ runner.temp }}/coverage-shards' },
    })
    const save = report.findIndex(step => step.name === 'Save coverage duration history')
    expect(merge).toBeGreaterThan(report.findIndex(step => step.uses === 'actions/download-artifact@v8.0.1'))
    expect(save).toBeGreaterThan(merge)
    expect(report[save]).toMatchObject({
      uses: 'actions/cache/save@v6.1.0',
      if: '${{ !cancelled() }}',
      with: { path: '.coverage-times.json', key },
    })
  })

  it('restores Windows coverage timings on the shards and saves the merged timings only from the report job', () => {
    const windows = loadWorkflow('.github/workflows/ci-windows.yml')
    const prefix = "coverage-times-Windows-${{ runner.environment }}-${{ vars.DSH_CI_FAILOVER_WINDOWS || 'enterprise' }}-"
    const stepsOf = (jobName: string): Record<string, unknown>[] => {
      const job = workflowJob(windows, jobName)
      if (!Array.isArray(job.steps)) throw new TypeError(`${jobName} must define steps`)
      return job.steps.filter(isRecord)
    }
    const lanes = stepsOf('windows-coverage')
    const key = expectCoverageShardTimingRestore(lanes, prefix)
    expect(lanes.find(step => step.name === 'Upload coverage shard blobs')).toMatchObject({
      uses: 'actions/upload-artifact@v7.0.1',
      with: {
        name: 'coverage-blobs-windows-${{ matrix.shard }}',
        path: 'coverage/shard/',
        overwrite: true,
      },
    })
    const report = stepsOf('windows-coverage-report')
    expect(report.filter(step => step.name === 'Restore coverage duration history')).toEqual([])
    const download = report.findIndex(step => step.name === 'Download coverage shard blobs')
    expect(report[download]).toMatchObject({
      uses: 'actions/download-artifact@v8.0.1',
      with: { pattern: 'coverage-blobs-windows-*', path: '${{ runner.temp }}/coverage-shards' },
    })
    const merge = report.findIndex(step => step.run === 'pnpm run test:coverage:merge-shards "$env:RUNNER_TEMP/coverage-shards"')
    expect(report[merge]).toMatchObject({
      shell: 'pwsh',
      env: { NODE_OPTIONS: '--max-old-space-size=4096' },
    })
    expect(merge).toBeGreaterThan(download)
    const save = report.findIndex(step => step.name === 'Save coverage duration history')
    expect(save).toBeGreaterThan(merge)
    expect(report[save]).toMatchObject({
      uses: 'actions/cache/save@v6.1.0',
      if: '${{ !cancelled() }}',
      with: { path: '.coverage-times.json', key },
    })
  })

  it('isolates every pnpm action setup destination per runner', () => {
    const files = ['.github/workflows/ci.yml', '.github/workflows/ci-windows.yml', '.github/workflows/ci-master.yml']
    const setups: Array<{ jobName: string; step: unknown }> = []
    for (const file of files) {
      const workflow: unknown = yaml.load(readFileSync(resolve(root, file), 'utf8'))
      if (!isRecord(workflow) || !isRecord(workflow.jobs)) throw new TypeError(`${file} must define jobs`)
      for (const [jobName, job] of Object.entries(workflow.jobs)) {
        if (!isRecord(job) || !Array.isArray(job.steps)) continue
        for (const step of job.steps) {
          if (!isRecord(step) || typeof step.uses !== 'string' || !step.uses.startsWith('pnpm/action-setup@')) continue
          setups.push({ jobName, step })
        }
      }
    }

    expect(setups.length).toBeGreaterThan(0)
    for (const { jobName, step } of setups) {
      const stepDest = (step as { with?: { dest?: unknown } }).with?.dest
      if (jobName.startsWith('windows-')) {
        expect(stepDest, `${jobName} must use the native Windows pnpm destination`).toBe(nativeWindowsPnpmDestination)
        expect(step).not.toMatchObject({ with: { standalone: true } })
      } else {
        expect(typeof stepDest, `${jobName} must use a runner-and-run-private pnpm destination`).toBe('string')
        expect(stepDest as string).toMatch(runnerPrivatePnpmDestination)
      }
    }
  })

  it.each(['node-24', 'node-24-coverage', 'node-24-coverage-report', 'node-24-build', 'node-24-typecheck-cross-check', 'node-24-consumers', 'node-24-web-snapshot'])(
    '%s keeps tool and fixture temporary files under runner cleanup',
    (jobName) => {
      const job = workflowJob(loadWorkflow('.github/workflows/ci.yml'), jobName)
      if (!Array.isArray(job.steps)) throw new TypeError(`${jobName} must define steps`)
      expect(job.steps[0]).toEqual({
        name: 'Use runner-owned temporary storage',
        run: [
          'echo "TMPDIR=${{ runner.temp }}" >> "$GITHUB_ENV"',
          ...(jobName === 'node-24-web-snapshot'
            ? ['echo "PLAYWRIGHT_BROWSERS_PATH=${RUNNER_TEMP%/*}/ms-playwright" >> "$GITHUB_ENV"']
            : []),
          '',
        ].join('\n'),
      })
      if (jobName === 'node-24-web-snapshot') {
        const browserCache: unknown = job.steps.find(step => isRecord(step) && isRecord(step.with)
          && step.with.path === '${{ env.PLAYWRIGHT_BROWSERS_PATH }}')
        expect(browserCache).toMatchObject({ uses: 'actions/cache/restore@v6.1.0' })
      }
      const store: unknown = job.steps.find(step => isRecord(step) && step.name === 'Configure pnpm store path')
      expect(store).toMatchObject({
        run: [
          'store_root="$HOME/.local/share/pnpm/store"',
          'echo "PNPM_CONFIG_STORE_DIR=$store_root" >> "$GITHUB_ENV"',
          'store_path=$(PNPM_CONFIG_STORE_DIR="$store_root" pnpm store path --silent)',
          'echo "path=$store_path" >> "$GITHUB_OUTPUT"',
          '',
        ].join('\n'),
      })
      for (const step of job.steps) {
        if (isRecord(step) && isRecord(step.env)) {
          expect(step.env.TMPDIR).toBeUndefined()
          expect(step.env.npm_config_cache).toBeUndefined()
        }
      }
    },
  )

  it('isolates the python SDK exe pnpm setup destination per job', () => {
    const workflow: unknown = yaml.load(readFileSync(resolve(root, '.github/workflows/build-exe-for-python-sdk.yml'), 'utf8'))
    if (!isRecord(workflow) || !isRecord(workflow.jobs)) throw new TypeError('build-exe-for-python-sdk.yml must define jobs')
    const setups: Array<{ step: unknown }> = []
    for (const job of Object.values(workflow.jobs)) {
      if (!isRecord(job) || !Array.isArray(job.steps)) continue
      for (const step of job.steps) {
        if (!isRecord(step) || typeof step.uses !== 'string' || !step.uses.startsWith('pnpm/action-setup@')) continue
        setups.push({ step })
      }
    }
    expect(setups.length).toBeGreaterThan(0)
    for (const { step } of setups) {
      expect(step).toMatchObject({
        with: { dest: nativeWindowsPnpmDestination },
      })
    }
  })

  it('keeps split native Windows PR jobs with failover in their own workflow', () => {
    const workflow = loadWorkflow('.github/workflows/ci.yml')
    const windowsWorkflow = loadWorkflow('.github/workflows/ci-windows.yml')
    if (!isRecord(workflow.jobs)
      || !isRecord(windowsWorkflow.jobs)
      || !isRecord(windowsWorkflow.jobs['windows-build'])
      || !isRecord(windowsWorkflow.jobs['windows-coverage'])
      || !isRecord(windowsWorkflow.jobs['windows-coverage-report'])
      || !isRecord(windowsWorkflow.jobs['windows-native-tests'])
      || !isRecord(windowsWorkflow.jobs['windows-checks-passed'])
      || !isRecord(workflow.jobs['node-24'])
      || !isRecord(workflow.jobs['node-24-coverage'])
      || !isRecord(workflow.jobs['node-24-lint'])
      || !isRecord(workflow.jobs['node-24-bench'])
      || !isRecord(workflow.jobs['node-24-consumers'])
      || !isRecord(workflow.jobs['node-compat'])
      || !isRecord(workflow.jobs['all-checks-passed'])) {
      throw new TypeError('CI workflow must define node-24, node-24-coverage, node-24-lint, node-24-bench, node-24-consumers, node-compat, and all-checks-passed; CI Windows must define windows-build, windows-coverage, windows-coverage-report, windows-native-tests, and windows-checks-passed')
    }

    const windowsBuild = windowsWorkflow.jobs['windows-build']
    const windowsCoverage = windowsWorkflow.jobs['windows-coverage']
    const windowsCoverageReport = windowsWorkflow.jobs['windows-coverage-report']
    const windowsNativeTests = windowsWorkflow.jobs['windows-native-tests']
    const windowsAggregate = windowsWorkflow.jobs['windows-checks-passed']
    const node24 = workflow.jobs['node-24']
    const node24Coverage = workflow.jobs['node-24-coverage']
    const node24Bench = workflow.jobs['node-24-bench']
    const node24Consumers = workflow.jobs['node-24-consumers']
    const nodeCompat = workflow.jobs['node-compat']
    const aggregate = workflow.jobs['all-checks-passed']
    if (!Array.isArray(aggregate.needs) || !Array.isArray(windowsAggregate.needs)) {
      throw new TypeError('CI and CI Windows aggregates must define needs')
    }
    expect(Object.keys(workflow.jobs).filter(name => name.startsWith('windows'))).toEqual([])
    // The split native jobs all resolve their pool through the Windows switch.
    for (const [jobName, job, cores, hosted] of [
      ['windows-build', windowsBuild, 16, 'windows-2025'],
      ['windows-coverage', windowsCoverage, 8, 'windows-2025'],
      ['windows-coverage-report', windowsCoverageReport, 8, 'windows-2025'],
      ['windows-native-tests', windowsNativeTests, 2, 'windows-2025'],
    ] as const) {
      expect(typeof job['runs-on']).toBe('string')
      expect(job['runs-on'], `${jobName} runs-on must use the Windows failover switch`).toContain('DSH_CI_FAILOVER_WINDOWS')
      expect(job['runs-on'], `${jobName} runs-on must not use the Linux failover switch`).not.toContain('DSH_CI_FAILOVER_LINUX')
      expect(job['runs-on']).toContain('self-hosted')
      expect(job['runs-on']).toContain('dsh-win-ci')
      expect(job['runs-on']).toContain(hosted)
      expect(evaluateRunsOn(job['runs-on'], { vars: { DSH_CI_FAILOVER_WINDOWS: 'blacksmith' } }))
        .toBe(`blacksmith-${cores}vcpu-windows-2025`)
    }

    const coverageRunner = (mode: string, login: string, fork = false) => evaluateRunsOn(windowsCoverage['runs-on'], {
      vars: { DSH_CI_FAILOVER_WINDOWS: mode },
      github: { repository: 'owner/repo', event: { pull_request: { user: { login }, head: { repo: { full_name: 'owner/repo', fork } } } } },
      fromJSON: JSON.parse,
    })
    expect(coverageRunner('', 'author')).toBe('windows-2025')
    expect(coverageRunner('selfhosted', 'author')).toEqual(['self-hosted', 'dsh-win-ci', 'windows'])
    expect(coverageRunner('selfhosted', 'dependabot[bot]')).toBe('windows-2025')
    expect(coverageRunner('blacksmith', 'dependabot[bot]')).toBe('blacksmith-8vcpu-windows-2025')

    // windows-build runs the blocking build/site pair.
    expect(evaluateRunsOn(windowsBuild.name, { github: { event_name: 'push' } })).toBe('windows node 24 / build & observational')
    const buildSteps = windowsBuild.steps as unknown[]
    const buildCommands = buildSteps.filter((step): step is Record<string, unknown> & { run: string } => (
      isRecord(step) && typeof step.run === 'string'
    ))
    expect(buildCommands.map(step => step.run)).toContain('pnpm run check:ci:windows-blocking')

    // Native Windows installs branch on the workspace filesystem:
    // clone (ReFS block clone) only on ReFS, plain install elsewhere. This
    // keeps the TS6231 store-path leak (see the Windows ReFS store note) out
    // of the self-hosted pool without forcing clone onto hosted NTFS, which
    // rejects copy-on-write. The branch must stay, or a hosted fallback would
    // fail installs with ERR_PNPM_LINKING_FAILED.
    for (const [jobName, job] of [['windows-build', windowsBuild], ['windows-coverage', windowsCoverage], ['windows-coverage-report', windowsCoverageReport], ['windows-native-tests', windowsNativeTests]] as const) {
      const steps = job.steps as unknown[]
      const install = steps.find((step): step is Record<string, unknown> & { run: string } => (
        isRecord(step) && step.name === 'Install (immutable)' && typeof step.run === 'string'
      ))
      expect(install, `${jobName} must define the filesystem-branched install`).toBeDefined()
      expect(install!.run).toContain("$fs -eq 'ReFS'")
      expect(install!.run).toContain('--package-import-method=clone')
      expect(install!.run).toContain('corepack pnpm install')
      const installLines = install!.run.split('\n').map(line => line.trim())
      expect(installLines).toContain('} else {')
      expect(installLines.some(line => line === 'pnpm install --frozen-lockfile'), `${jobName} else branch must keep the plain hosted install`).toBe(true)
      expect(install!.run).not.toContain('$cloneFlag')
    }

    expect(windowsCoverage.name).toBe('windows node 24 / coverage ${{ matrix.shard }}/2')
    expect(windowsCoverage.strategy).toEqual({ 'fail-fast': false, matrix: { shard: [1, 2] } })
    expect(windowsCoverage.env).toMatchObject({
      DSH_COVERAGE_SHARD: '${{ matrix.shard }}/2',
      DSH_COVERAGE_PARTITIONS: "${{ vars.DSH_CI_FAILOVER_WINDOWS == 'selfhosted' && github.event.pull_request.head.repo.full_name == github.repository && github.event.pull_request.head.repo.fork == false && github.event.pull_request.user.login != 'dependabot[bot]' && '4' || '' }}",
    })
    const coverageSteps = windowsCoverage.steps as unknown[]
    const coverageCommands = coverageSteps.filter((step): step is Record<string, unknown> & { run: string } => (
      isRecord(step) && typeof step.run === 'string'
    ))
    expect(coverageCommands.map(step => step.run)).toContain('pnpm run check:ci:coverage-shard')
    expect(windowsCoverageReport.name).toBe('windows node 24 / coverage report')
    expect(windowsCoverageReport.needs).toBe('windows-coverage')
    expect(windowsCoverageReport['timeout-minutes']).toBe(30)
    const coverageReportSteps = windowsCoverageReport.steps as unknown[]
    const coverageReportCommands = coverageReportSteps.filter((step): step is Record<string, unknown> & { run: string } => (
      isRecord(step) && typeof step.run === 'string'
    ))
    expect(coverageReportCommands.map(step => step.run))
      .toContain('pnpm run test:coverage:merge-shards "$env:RUNNER_TEMP/coverage-shards"')
    for (const commands of [coverageCommands, coverageReportCommands]) {
      expect(commands.every(step => !/\bpnpm\s+run\s+build(?:\s|$)/.test(step.run))).toBe(true)
    }

    // windows-native-tests runs the Windows-specific specs.
    expect(windowsNativeTests.name).toBe('windows node 24 / native tests')
    const nativeTestSteps = windowsNativeTests.steps as unknown[]
    const nativeTestCommands = nativeTestSteps.filter((step): step is Record<string, unknown> & { run: string } => (
      isRecord(step) && typeof step.run === 'string'
    ))
    const nativeTestCommand = nativeTestCommands.map(step => step.run).join('\n')
    expect(nativeTestCommand).toContain('--no-file-parallelism')
    expect(nativeTestCommand).toContain('--testTimeout 90000')
    expect(nativeTestCommand).toContain('tool-pwsh/tests/loader.spec.ts')
    expect(nativeTestCommand).toContain('subprocess-local/tests/process-exit.spec.ts')
    expect(nativeTestCommand).toContain('node --test packages/computer-use/app-cast/native/tests/protocol.test.mjs')

    expect(windowsWorkflow.jobs['windows-observational']).toBeUndefined()
    expect(windowsBuild['continue-on-error']).not.toBe(true)
    const observational = buildCommands.find(step => step.id === 'observational')
    expect(observational).toMatchObject({
      run: 'pnpm run check:ci:windows-observational-ready',
      shell: 'pwsh',
      'continue-on-error': true,
      'timeout-minutes': 15,
      env: {
        DSH_GATE_FAIL_FAST: '',
        DSH_PUBLINT_CONCURRENCY: "${{ vars.DSH_CI_FAILOVER_WINDOWS == 'selfhosted' && github.event.pull_request.head.repo.full_name == github.repository && github.event.pull_request.head.repo.fork == false && github.event.pull_request.user.login != 'dependabot[bot]' && '8' || '' }}",
      },
    })
    expect(observational?.if).toBe(windowsCoverage.if)
    expect(buildCommands.findIndex(step => step.id === 'observational'))
      .toBeGreaterThan(buildCommands.findIndex(step => step.run === 'pnpm run check:ci:windows-blocking'))
    const report = buildCommands.find(step => step.name === 'Report Windows observational failures')
    expect(report).toMatchObject({
      'continue-on-error': true,
      if: "steps.observational.outcome == 'failure'",
      shell: 'pwsh',
    })
    expect(report?.run).toContain('::warning::')
    expect(report?.run).toContain('Out-File -FilePath $env:GITHUB_STEP_SUMMARY -Encoding utf8 -Append')

    expect(aggregate.needs).not.toContain('windows')
    expect(windowsAggregate.needs).toEqual(['windows-build', 'windows-coverage', 'windows-coverage-report', 'windows-native-tests'])
    expect(windowsAggregate['runs-on']).toBe(aggregate['runs-on'])
    expect(windowsAggregate.if).toBe(aggregate.if)
    // The benchmark lane is a required verdict input and runs alone so its
    // wall-clock budgets never share a runner with a concurrent aggregate.
    expect(aggregate.needs).toContain('node-24-bench')
    expect(node24Bench.name).toBe('node 24 / benchmarks ${{ matrix.shard }}/3')
    expect(node24Bench.env).toEqual({ DSH_BENCH_PHASE: '${{ matrix.phase }}' })
    // Browser cases are serial files of phases `last` and `desktop`, so the CPU
    // phase runner skips the install; the browser phases rewrite APT to HTTPS first.
    expect(node24Bench.steps).toContainEqual({
      name: 'Use HTTPS for Ubuntu archives',
      if: "matrix.phase != 'first'",
      run: 'bash scripts/prepare-ci-apt-https.sh',
    })
    expect(node24Bench.steps).toContainEqual({
      name: 'Install benchmark browser and hosted dependencies',
      if: "matrix.phase != 'first'",
      run: 'pnpm --filter @deepseek-ai/dsh-benchmarks exec playwright install --with-deps chromium',
    })
    expect(JSON.stringify(node24Bench.steps)).not.toContain('DSH_CI_FAILOVER_LINUX')
    expect(node24Bench.steps).toContainEqual({
      name: 'Run performance benchmarks',
      env: { DSH_GATE_VERBOSE: '1' },
      run: 'pnpm run check:ci:bench-prebuilt',
    })

    // The Linux switch selects the pool independently of Windows.
    for (const [jobName, job, cores] of [
      ['node-24', node24, 8],
      ['node-24-coverage', node24Coverage, 8],
      ['node-24-consumers', node24Consumers, 16],
      ['node-24-web-snapshot', workflowJob(workflow, 'node-24-web-snapshot'), 16],
    ] as const) {
      expect(typeof job['runs-on']).toBe('string')
      expect(job['runs-on'], `${jobName} runs-on must use the Linux failover switch`).toContain('DSH_CI_FAILOVER_LINUX')
      expect(job['runs-on'], `${jobName} runs-on must not use the Windows failover switch`).not.toContain('DSH_CI_FAILOVER_WINDOWS')
      expect(job['runs-on']).toContain('vm-backup')
      expect(evaluateRunsOn(job['runs-on'], { vars: { DSH_CI_FAILOVER_LINUX: 'blacksmith' } }))
        .toBe(`blacksmith-${cores}vcpu-ubuntu-2404`)
    }
    expect(aggregate['runs-on']).toContain('DSH_CI_FAILOVER_LINUX')
    expect(aggregate['runs-on']).not.toContain('DSH_CI_FAILOVER_WINDOWS')
    expect(aggregate['runs-on']).toContain('vm-backup')
    expect(aggregate['runs-on']).toContain('blacksmith-4vcpu-ubuntu-2404')

    // Evaluating the full selector, not just substring containment, proves the
    // blacksmith branch is standalone: it must not fall through to the
    // self-hosted pool when the two values are mutually exclusive.
    const selectors = {
      linux: node24['runs-on'],
      linuxCoverage: node24Coverage['runs-on'],
      linuxAggregate: aggregate['runs-on'],
      windows: windowsBuild['runs-on'],
      windowsCoverageReport: windowsCoverageReport['runs-on'],
    }
    const evaluate = (expression: unknown, vars: Record<string, string>, login = 'maintainer', fork = false): unknown => {
      return evaluateRunsOn(expression, {
        vars,
        fromJSON: JSON.parse,
        github: { repository: 'owner/repo', event: { pull_request: { user: { login }, head: { repo: { full_name: 'owner/repo', fork } } } } },
      })
    }
    for (const [name, selector, variable, pool, hosted] of [
      ['linux gates', selectors.linux, 'DSH_CI_FAILOVER_LINUX', ['self-hosted', 'linux', 'x64', 'vm-backup'], 'ubuntu-24.04'],
      ['linux coverage', selectors.linuxCoverage, 'DSH_CI_FAILOVER_LINUX', ['self-hosted', 'linux', 'x64', 'vm-backup'], 'ubuntu-24.04'],
      ['linux aggregate', selectors.linuxAggregate, 'DSH_CI_FAILOVER_LINUX', ['self-hosted', 'linux', 'x64', 'vm-backup'], 'ubuntu-latest'],
      ['windows lanes', selectors.windows, 'DSH_CI_FAILOVER_WINDOWS', ['self-hosted', 'dsh-win-ci', 'windows'], 'windows-2025'],
      ['windows coverage report', selectors.windowsCoverageReport, 'DSH_CI_FAILOVER_WINDOWS', ['self-hosted', 'dsh-win-ci', 'windows'], 'windows-2025'],
    ] as const) {
      expect(evaluate(selector, { [variable]: 'blacksmith' }), `${name} blacksmith value`).toMatch(/^blacksmith-/)
      expect(evaluate(selector, { [variable]: 'selfhosted' }), `${name} selfhosted value`).toEqual(pool)
      // The blacksmith branch must not capture the selfhosted pool, and the
      // dependabot and fork exclusions apply to the pool, not to the blacksmith tier.
      expect(evaluate(selector, { [variable]: 'selfhosted' }, 'dependabot[bot]'), `${name} dependabot on selfhosted`).toBe(hosted)
      expect(evaluate(selector, { [variable]: 'selfhosted' }, 'contributor', true), `${name} fork on selfhosted`).toBe(hosted)
      for (const mode of ['', 'hosted', 'unexpected']) {
        expect(evaluate(selector, { [variable]: mode }), `${name} default on ${mode}`).toBe(hosted)
      }
    }

    // The run-gates aggregate lanes stop at the first blocking gate failure so
    // a red aggregate does not keep burning runner time on the remaining
    // gates. Removing the flag silently reverts to running every independent
    // gate to completion.
    for (const [jobName, job] of [['node-24', node24], ['node-24-coverage', node24Coverage], ['node-24-consumers', node24Consumers], ['node-compat', nodeCompat]] as const) {
      expect(job.env, `${jobName} must enable fail-fast`).toMatchObject({ DSH_GATE_FAIL_FAST: '1' })
    }

    // The native Windows lanes with run-gates aggregates fail fast for the
    // same reason: a failing gate aborts the sibling gate instead of waiting
    // out the multi-minute instrumented coverage run.
    expect(windowsBuild.env, 'windows-build must enable fail-fast').toMatchObject({ DSH_GATE_FAIL_FAST: '1' })
    expect(windowsCoverage.env, 'windows-coverage must enable fail-fast').toMatchObject({ DSH_GATE_FAIL_FAST: '1' })

    // The observational lane stays complete: it is continue-on-error by design
    // and exists to collect as much Windows-native evidence per run as
    // possible, so the first failure must not truncate the rest.
    expect(observational?.env).toMatchObject({ DSH_GATE_FAIL_FAST: '' })
  })

  it('runs Sandbox on main pushes only without workflow concurrency', () => {
    const sandbox = loadWorkflow('.github/workflows/sandbox.yml')
    expect(sandbox.on).toEqual({
      push: { branches: ['main'] },
    })
    expect(sandbox.concurrency).toBeUndefined()
  })

  it.each(['macos-latest', 'macos-15-intel'])('runs Seatbelt and the full unit suite on %s', (os) => {
    const sandbox = loadWorkflow('.github/workflows/sandbox.yml')
    const e2e = workflowJob(sandbox, 'sandbox-e2e')
    const matrix = { os, runner: 'seatbelt' }
    expect(e2e.strategy).toHaveProperty('fail-fast', false)
    expect(e2e.strategy).toHaveProperty('matrix.include', expect.arrayContaining([matrix]))
    expect(evaluateRunsOn(e2e['runs-on'], { matrix, vars: { DSH_CI_FAILOVER_LINUX: 'blacksmith' } })).toBe(os)
    const unitDarwin = workflowJob(sandbox, 'unit-darwin')
    expect(unitDarwin.strategy).toHaveProperty('fail-fast', false)
    expect(unitDarwin.strategy).toHaveProperty('matrix.include', expect.arrayContaining([expect.objectContaining({ os })]))
    expect(evaluateRunsOn(unitDarwin['runs-on'], { matrix })).toBe(os)
  })

  it('runs the darwin unit parity inventory at the coverage lanes\' test budget', () => {
    const coverage = workflowJob(loadWorkflow('.github/workflows/ci.yml'), 'node-24-coverage')
    if (!isRecord(coverage.env) || typeof coverage.env.DSH_COVERAGE_TEST_TIMEOUT_MS !== 'string') {
      throw new TypeError('node-24-coverage must grant DSH_COVERAGE_TEST_TIMEOUT_MS')
    }
    const unitDarwin = workflowJob(loadWorkflow('.github/workflows/sandbox.yml'), 'unit-darwin')
    if (!Array.isArray(unitDarwin.steps)) throw new TypeError('unit-darwin job must define steps')
    const unit = unitDarwin.steps.filter(isRecord).find(step => step.name === 'Unit tests (darwin parity)')
    // The whole unit inventory on a shared macOS runner pays the same
    // scheduling delay the coverage lanes absorb; the ci-unit aggregate is the
    // `pnpm run test` path that consumes the variable, and the value is the
    // coverage lane's so the two budget classes cannot drift apart.
    expect(unit).toMatchObject({
      run: 'pnpm run check:ci:unit',
      env: { DSH_COVERAGE_TEST_TIMEOUT_MS: coverage.env.DSH_COVERAGE_TEST_TIMEOUT_MS },
    })
  })

  it('gates standalone keyless blacksmith jobs on the failover variables', () => {
    const expectedFilenames = workflowJob(loadWorkflow('.github/workflows/expected-filenames.yml'), 'expected-filenames')
    const sandbox = workflowJob(loadWorkflow('.github/workflows/sandbox.yml'), 'sandbox-e2e')
    expect(expectedFilenames['runs-on']).toContain('DSH_CI_FAILOVER_LINUX')
    expect(expectedFilenames['runs-on']).toContain("== 'blacksmith'")
    expect(expectedFilenames['runs-on']).toContain('blacksmith-4vcpu-ubuntu-2404')
    expect(expectedFilenames['runs-on']).toContain("'ubuntu-latest'")
    expect(sandbox['runs-on']).toContain("matrix.runner == 'bwrap'")
    expect(sandbox['runs-on']).toContain('DSH_CI_FAILOVER_LINUX')
    expect(sandbox['runs-on']).toContain('blacksmith-4vcpu-ubuntu-2404')
  })

  it('runs required benchmarks on a four-vCPU Blacksmith runner and falls back to hosted Linux', () => {
    const workflow = loadWorkflow('.github/workflows/ci.yml')
    const benchmark = workflowJob(workflow, 'node-24-bench')
    const aggregate = workflowJob(workflow, 'all-checks-passed')

    // The shared self-hosted pool is not an idle runner, so only the
    // Blacksmith leg moves the benchmarks off hosted Linux.
    expect(evaluateRunsOn(benchmark['runs-on'], { vars: { DSH_CI_FAILOVER_LINUX: 'blacksmith' } }))
      .toBe('blacksmith-4vcpu-ubuntu-2404')
    for (const mode of ['', 'selfhosted', 'unexpected']) {
      expect(evaluateRunsOn(benchmark['runs-on'], { vars: { DSH_CI_FAILOVER_LINUX: mode } })).toBe('ubuntu-24.04')
    }
    expect(JSON.stringify(benchmark.steps)).not.toContain('DSH_CI_FAILOVER_LINUX')
    expect(benchmark.needs).toBe('node-24-build')
    expect(benchmark['continue-on-error']).toBeUndefined()
    expect(aggregate.needs).toContain('node-24-bench')

    // The report job renders on a small hosted runner and installs nothing.
    const report = workflowJob(workflow, 'node-24-bench-report')
    expect(evaluateRunsOn(report['runs-on'], { vars: { DSH_CI_FAILOVER_LINUX: 'blacksmith' } }))
      .toBe('blacksmith-2vcpu-ubuntu-2404')
    for (const mode of ['', 'selfhosted', 'unexpected']) {
      expect(evaluateRunsOn(report['runs-on'], { vars: { DSH_CI_FAILOVER_LINUX: mode } })).toBe('ubuntu-latest')
    }
    expect(report.if).toBe(
      "${{ !cancelled() && (github.event_name == 'pull_request' || (github.event_name == 'push' && github.ref == 'refs/heads/main')) }}",
    )
    expect(JSON.stringify(report.steps)).not.toContain('pnpm install')
  })

  it('always restores the hosted benchmark pnpm cache', () => {
    const benchmark = workflowJob(loadWorkflow('.github/workflows/ci.yml'), 'node-24-bench')
    if (!Array.isArray(benchmark.steps)) throw new TypeError('benchmark job must define steps')
    const caches = benchmark.steps.filter(step => isRecord(step) && step.uses === 'actions/cache/restore@v6.1.0')

    expect(caches).toHaveLength(1)
    expect(caches[0]).not.toHaveProperty('if')
    expect(caches[0]).toMatchObject({
      with: {
        path: '${{ steps.pnpm-store.outputs.path }}',
        key: "${{ runner.os }}-node-${{ env.PRIMARY_NODE_VERSION }}-pnpm-${{ hashFiles('pnpm-lock.yaml') }}",
      },
    })
  })

  it('bounds each benchmark phase job to twenty minutes and runs it on the restored shared build', () => {
    const benchmark = workflowJob(loadWorkflow('.github/workflows/ci.yml'), 'node-24-bench')
    if (!Array.isArray(benchmark.steps)) throw new TypeError('benchmark job must define steps')
    const steps = benchmark.steps.filter(isRecord)
    const index = (name: string): number => steps.findIndex(step => step.name === name)

    expect(benchmark['timeout-minutes']).toBe(20)
    expect(benchmark.steps).toContainEqual({
      name: 'Run performance benchmarks',
      env: { DSH_GATE_VERBOSE: '1' },
      run: 'pnpm run check:ci:bench-prebuilt',
    })
    expect(steps[index('Download build output')]).toMatchObject({ uses: 'actions/download-artifact@v8.0.1', with: { name: 'build-output' } })
    expect(index('Download build output')).toBeGreaterThan(index('Install (immutable)'))
    expect(index('Unpack build output')).toBeGreaterThan(index('Download build output'))
    // A restored addon from another runner pool that does not load is rebuilt here.
    const addon = index('Rebuild the native addon if the restored one does not load')
    expect(addon).toBeGreaterThan(index('Unpack build output'))
    expect(index('Run performance benchmarks')).toBeGreaterThan(addon)
    expect(String(steps[addon]?.run)).toContain('process.dlopen({ exports: {} }, process.argv[1])')
    expect(String(steps[addon]?.run)).toContain('pnpm run build:native-system')
    expect(String(steps[index('Unpack build output')]?.run)).toContain('tar -xmf -')
  })

  it('uploads the results of each timed phase and publishes one scaled report even when a budget fails', () => {
    const workflow = loadWorkflow('.github/workflows/ci.yml')
    const benchmark = workflowJob(workflow, 'node-24-bench')
    const report = workflowJob(workflow, 'node-24-bench-report')
    if (!Array.isArray(benchmark.steps) || !Array.isArray(report.steps)) throw new TypeError('benchmark jobs must define steps')

    expect(benchmark.steps).toContainEqual({
      name: 'Upload benchmark results',
      if: "${{ !cancelled() && matrix.phase != 'desktop' }}",
      uses: 'actions/upload-artifact@v7.0.1',
      with: {
        name: 'benchmark-results-${{ matrix.shard }}',
        path: 'benchmarks/.dsh-report/',
        'include-hidden-files': true,
        'if-no-files-found': 'warn',
        'retention-days': 7,
        overwrite: true,
      },
    })
    const uploadIndex = benchmark.steps.findIndex(step => isRecord(step) && step.name === 'Upload benchmark results')
    const benchmarkIndex = benchmark.steps.findIndex(step => isRecord(step) && step.name === 'Run performance benchmarks')
    expect(uploadIndex).toBeGreaterThan(benchmarkIndex)

    const steps = report.steps.filter(isRecord)
    const download = steps.findIndex(step => step.name === 'Download benchmark results')
    const render = steps.findIndex(step => step.name === 'Render scaled benchmark report')
    const publish = steps.findIndex(step => step.name === 'Upload scaled benchmark report')
    expect(steps[download]).toMatchObject({ with: { pattern: 'benchmark-results-*' } })
    expect(String(steps[render]?.run)).toContain('node scripts/render-benchmark-report.ts benchmarks/.dsh-report')
    expect(render).toBeGreaterThan(download)
    expect(publish).toBeGreaterThan(render)
    expect(steps[publish]).toEqual({
      name: 'Upload scaled benchmark report',
      if: '${{ !cancelled() }}',
      uses: 'actions/upload-artifact@v7.0.1',
      with: {
        name: 'benchmark-report',
        path: 'benchmarks/.dsh-report/',
        'include-hidden-files': true,
        'if-no-files-found': 'warn',
        'retention-days': 7,
      },
    })
  })

  it('splits both Wine TypeScript faces and retains their aggregate heap budgets', () => {
    const wineGates = readFileSync(resolve(root, 'scripts/wine-windows-gates.sh'), 'utf8')

    const references = wineGates.indexOf(
      'wine_node "$scratch/logs/host-references.log" --import tsx/esm scripts/compile-referenced-projects.ts host',
    )
    const aggregate = wineGates.indexOf(
      'wine_node "$scratch/logs/host-tsc.log" --max-old-space-size=8192 "$tsc_js" -p tsconfig.host.json --pretty false',
    )
    const metadata = wineGates.indexOf('wine_node "$scratch/logs/host-typert.log" --import tsx/esm scripts/generate-typert.ts')
    expect(metadata).toBeGreaterThan(-1)
    expect(references).toBeGreaterThan(metadata)
    expect(aggregate).toBeGreaterThan(references)
    expect(wineGates).not.toContain('-b tsconfig.host.json')
    const clientReferences = wineGates.indexOf('wine_node "$scratch/logs/client-references.log" --import tsx/esm scripts/compile-referenced-projects.ts client')
    const clientAggregate = wineGates.indexOf('wine_node "$scratch/logs/client-tsc.log" --max-old-space-size=8192 "$tsc_js" -p tsconfig.client.json --pretty false')
    expect(clientReferences).toBeGreaterThan(aggregate)
    expect(clientAggregate).toBeGreaterThan(clientReferences)
    expect(wineGates).not.toContain('-b tsconfig.client.json')
    expect(wineGates).toContain('  "$scratch/logs/client-references.log" \\')
  })

  it('compiles the Wine gate with TypeScript 6 whatever compiler the caller selects', () => {
    const wineGates = readFileSync(resolve(root, 'scripts/wine-windows-gates.sh'), 'utf8')
    // The aggregate checks start the TypeScript 6 launcher by path; the package compilations read this variable.
    const selection = wineGates.indexOf('\nexport DSH_TYPESCRIPT_COMPILER=typescript6\n')
    expect(selection).toBeGreaterThan(-1)
    expect(selection).toBeLessThan(wineGates.indexOf('scripts/compile-referenced-projects.ts host'))
  })

  it('runs only Wine for its manual suite and retains main-push scheduling', () => {
    const master = loadWorkflow('.github/workflows/ci-master.yml')
    if (!isRecord(master.on) || !isRecord(master.on.workflow_dispatch)
      || !isRecord(master.on.workflow_dispatch.inputs) || !isRecord(master.on.workflow_dispatch.inputs.suite)
      || !isRecord(master.jobs)) throw new TypeError('CI main must define manual suites and jobs')
    expect(master.on.workflow_dispatch.inputs.suite.options).toEqual([
      'ssh-helper', 'wine', 'serial-macos',
    ])
    const wine = workflowJob(master, 'windows')
    if (typeof wine.if !== 'string') throw new TypeError('Wine must define a trigger condition')
    for (const [event, ref, suite, expected] of [
      ['push', 'refs/heads/main', '', true],
      ['push', 'refs/heads/topic', '', false],
      ['pull_request', 'refs/pull/42/merge', 'wine', false],
      ['workflow_dispatch', 'refs/heads/topic', 'wine', true],
      ['workflow_dispatch', 'refs/tags/dsh-v0.2.2-alpha.2', 'wine', true],
      ['workflow_dispatch', 'refs/heads/topic', 'ssh-helper', false],
      ['workflow_dispatch', 'refs/heads/topic', 'serial-macos', false],
    ] as const) {
      expect(runInNewContext(wine.if, { github: { event_name: event, ref }, inputs: { suite } }, { timeout: 1000 })).toBe(expected)
    }
    const enabled = Object.entries(master.jobs).filter(([, job]) => {
      if (!isRecord(job)) throw new TypeError('CI main jobs must be objects')
      if (typeof job.if === 'boolean') return job.if
      if (typeof job.if !== 'string') throw new TypeError('CI main jobs must define trigger conditions')
      return runInNewContext(job.if, { github: { event_name: 'workflow_dispatch', ref: 'refs/heads/topic' }, inputs: { suite: 'wine' } }, { timeout: 1000 }) === true
    }).map(([name]) => name)
    expect(enabled).toEqual(['windows'])
  })

  it('reuses the three PR workflows only for main pushes alongside Wine', () => {
    const workflow = loadWorkflow('.github/workflows/ci-master.yml')
    expect(workflow.on).toMatchObject({ push: { branches: ['main'] } })
    if (!isRecord(workflow.jobs)) throw new TypeError('CI main must define jobs')
    const active = Object.entries(workflow.jobs).filter(([, job]) => {
      if (!isRecord(job)) throw new TypeError('CI main jobs must be objects')
      if (typeof job.if !== 'string') return job.if !== false
      return runInNewContext(job.if, { github: { event_name: 'push', ref: 'refs/heads/main' }, inputs: {} }, { timeout: 1000 }) === true
    })
    expect(active.map(([id]) => id).sort()).toEqual(['linux', 'native-windows', 'python', 'windows'])
    const linux = loadWorkflow('.github/workflows/ci.yml')
    for (const [id, file] of [
      ['linux', 'ci.yml'],
      ['native-windows', 'ci-windows.yml'],
      ['python', 'ci-python.yml'],
    ] as const) {
      expect(workflowJob(workflow, id)).toEqual({
        if: "github.event_name == 'push' && github.ref == 'refs/heads/main'",
        uses: `./.github/workflows/${file}`,
      })
      const child = loadWorkflow('.github/workflows/' + file)
      if (file === 'ci-python.yml') {
        expect(Object.keys(child.on as Record<string, unknown>).sort()).toEqual(['pull_request', 'workflow_call'])
      } else {
        expect(child.on).toEqual({
          pull_request: { types: ['opened', 'synchronize', 'reopened', 'ready_for_review'] },
          workflow_call: null,
        })
      }
      expect(child.permissions).toEqual({ contents: 'read' })
      expect(child.env).toEqual(linux.env)
      if (!isRecord(child.jobs)) throw new TypeError(`${file} must define jobs`)
      for (const [name, job] of Object.entries(child.jobs)) {
        if (name.endsWith('-checks-passed') || name === 'node-24-bench-report') continue
        if (!isRecord(job) || typeof job.if !== 'string') throw new TypeError(`${name} must restrict caller events`)
        for (const [event, ref, expected] of [
          ['pull_request', 'refs/pull/42/merge', true], ['push', 'refs/heads/main', true],
          ['push', 'refs/heads/topic', false], ['workflow_dispatch', 'refs/heads/main', false],
        ] as const) {
          const github = { event_name: event, ref, event: { pull_request: { draft: false } } }
          expect(runInNewContext(job.if, { github }, { timeout: 1000 }), `${name}: ${event} ${ref}`).toBe(expected)
        }
      }
    }
    expect(workflow.jobs['larger-runner-benchmark']).toBeUndefined()
    expect(workflow.jobs['consolidated-runner-benchmark']).toBeUndefined()
  })

  it('redirects the Node compile cache to the data-volume runner temp before the first pnpm call', () => {
    const prWorkflow = loadWorkflow('.github/workflows/ci.yml')
    const redirectLanes = [
      [prWorkflow, 'node-24'],
      [prWorkflow, 'node-24-coverage'],
      [prWorkflow, 'node-24-coverage-report'],
      [prWorkflow, 'node-24-build'],
      [prWorkflow, 'node-24-typecheck-cross-check'],
      [prWorkflow, 'node-24-consumers'],
      [prWorkflow, 'node-24-web-snapshot'],
    ] as const
    for (const [workflow, jobKey] of redirectLanes) {
      const job = workflowJob(workflow, jobKey)
      if (!Array.isArray(job.steps)) throw new TypeError(`${jobKey} must define steps`)
      const redirectStepIndex = job.steps.findIndex((step): step is Record<string, unknown> & { run: string } => (
        isRecord(step) && typeof step.run === 'string'
          && step.run.includes('NODE_COMPILE_CACHE=${{ runner.temp }}/node-compile-cache')
          && step.run.includes('"$GITHUB_ENV"')
      ))
      expect(redirectStepIndex, `${jobKey} must inject NODE_COMPILE_CACHE into GITHUB_ENV`).toBeGreaterThan(-1)
      const pnpmSetupIndex = job.steps.findIndex((step): step is Record<string, unknown> & { uses: string } => (
        isRecord(step) && typeof step.uses === 'string' && step.uses.includes('pnpm/action-setup')
      ))
      expect(pnpmSetupIndex, `${jobKey} must run pnpm/action-setup`).toBeGreaterThan(-1)
      expect(redirectStepIndex, `${jobKey} must redirect before pnpm/action-setup runs pnpm`).toBeLessThan(pnpmSetupIndex)
    }
  })

  it('keeps supported LSP source under native Windows coverage', () => {
    const config = readFileSync(resolve(root, 'vitest.config.ts'), 'utf8')

    expect(config).not.toContain('packages/lsp/lsp-stdio/src/connection.ts')
    expect(config).not.toContain('packages/lsp/lsp-stdio/src/index.ts')
    expect(config).not.toContain('packages/lsp/lsp-stdio/src/instance.ts')
  })

  it('reuses CI Python for main pushes with the full runtime matrix and its required verdict', () => {
    const workflow = loadWorkflow('.github/workflows/ci-python.yml')
    const pythonRuntime = workflowJob(workflow, 'python-runtime')
    const aggregate = workflowJob(workflow, 'python-checks-passed')
    if (!Array.isArray(aggregate.needs)) {
      throw new TypeError('CI Python aggregate must define required job dependencies')
    }

    expect(pythonRuntime).toMatchObject({
      if: "github.event_name == 'pull_request' || (github.event_name == 'push' && github.ref == 'refs/heads/main')",
      name: 'python runtime / release-shaped matrix',
      uses: './.github/workflows/build-exe-for-python-sdk.yml',
      with: { ci: true },
    })
    expect(pythonRuntime).not.toHaveProperty('secrets')
    if (!isRecord(pythonRuntime.with)) throw new TypeError('CI Python runtime job must define inputs')
    expect(evaluateRunsOn(pythonRuntime.with.targets, { github: { event_name: 'pull_request' } }))
      .toBe('node24-linux-x64,node24-win-x64')
    expect(evaluateRunsOn(pythonRuntime.with.targets, { github: { event_name: 'push', ref: 'refs/heads/main' } }))
      .toBe('node24-linux-x64,node24-linux-arm64,node24-macos-arm64,node24-macos-x64,node24-win-x64')
    expect(aggregate.needs).toEqual(['python-sdk', 'python-runtime'])
    expect(aggregate.if).toBe(
      "${{ !cancelled() && (github.event_name == 'pull_request' || (github.event_name == 'push' && github.ref == 'refs/heads/main')) }}",
    )
    for (const file of ['ci.yml', 'ci-windows.yml']) {
      const other = loadWorkflow('.github/workflows/' + file)
      if (!isRecord(other.jobs)) throw new TypeError(`${file} must define jobs`)
      expect(other.jobs).not.toHaveProperty('python-runtime')
    }
  })

  it('builds SSH executables only for explicit manual or release requests', () => {
    const ci = loadWorkflow('.github/workflows/ci.yml')
    if (!isRecord(ci.jobs)) throw new Error('PR CI must define jobs')
    expect(Object.values(ci.jobs)).not.toContainEqual(expect.objectContaining({ uses: './.github/workflows/build-exe-for-ssh-helper.yml' }))
    expect(workflowJob(ci, 'all-checks-passed').needs).not.toContain('ssh-helper')
    const master = workflowJob(loadWorkflow('.github/workflows/ci-master.yml'), 'ssh-helper')
    if (typeof master.if !== 'string') throw new Error('SSH manual caller must define its trigger condition')
    for (const [event, suite, expected] of [
      ['push', 'ssh-helper', false], ['pull_request', 'ssh-helper', false],
      ['workflow_dispatch', 'wine', false], ['workflow_dispatch', 'ssh-helper', true],
    ] as const) {
      expect(runInNewContext(master.if, { github: { event_name: event, ref: 'refs/heads/main' }, inputs: { suite } }, { timeout: 1000 })).toBe(expected)
    }
    expect(master.with).toEqual({ targets: 'node24-linux-x64,node24-linux-arm64,node24-macos-arm64,node24-macos-x64' })
    const workflow = loadWorkflow('.github/workflows/build-exe-for-ssh-helper.yml')
    if (!isRecord(workflow.on)) throw new Error('SSH builder must define triggers')
    expect(Object.keys(workflow.on).sort()).toEqual(['workflow_call', 'workflow_dispatch'])
  })

  it('requires SSH helper acceptance before retaining artifacts', () => {
    const workflow = loadWorkflow('.github/workflows/build-exe-for-ssh-helper.yml')
    const build = workflowJob(workflow, 'build')
    if (!Array.isArray(build.steps)) throw new Error('SSH build must define its verification steps')
    const steps = build.steps.filter(isRecord)
    const artifact = steps.findIndex(step => String(step.run).includes('scripts/verify-ssh-helper-artifact.ts'))
    const transport = steps.findIndex(step => String(step.run).includes('scripts/verify-ssh-helper-ssh.ts'))
    const landlock = steps.findIndex(step => String(step.run).includes('--backend=landlock-run'))
    const upload = steps.findIndex(step => String(step.uses).startsWith('actions/upload-artifact@'))
    expect(artifact).toBeGreaterThan(-1)
    expect(landlock).toBeGreaterThan(artifact)
    expect(transport).toBeGreaterThan(artifact)
    expect(upload).toBeGreaterThan(transport)
    for (const index of [artifact, transport, landlock, upload]) expect(steps[index]).not.toHaveProperty('continue-on-error', true)
    const publish = loadWorkflow('.github/workflows/package-ssh-helper.yml')
    expect(publish.permissions).toEqual({ contents: 'read' })
    expect(workflowJob(publish, 'build')).toMatchObject({ needs: 'validate', with: { release: true } })
    const verify = workflowJob(publish, 'verify')
    expect(verify.needs).toEqual(['validate', 'build'])
    expect(verify).not.toHaveProperty('if')
    expect(verify).not.toHaveProperty('permissions')
    if (!Array.isArray(verify.steps)) throw new Error('Release verification must define steps')
    const verification = verify.steps.findIndex(step => isRecord(step) && String(step.run).includes('scripts/ssh-helper/release.ts'))
    const checksums = verify.steps.findIndex(step => isRecord(step) && String(step.uses).startsWith('actions/upload-artifact@'))
    expect(verification).toBeGreaterThan(-1)
    expect(checksums).toBeGreaterThan(verification)
    expect(verify.steps[verification]).not.toHaveProperty('continue-on-error', true)
    expect(publish.jobs).not.toHaveProperty('publish')
  })

  it('accepts SSH branch builds and checks version consistency for tagged builds', () => {
    const workflow = loadWorkflow('.github/workflows/package-ssh-helper.yml')
    if (!isRecord(workflow.on)) throw new Error('SSH release must define triggers')
    expect(Object.keys(workflow.on)).toEqual(['workflow_dispatch'])
    const validate = workflowJob(workflow, 'validate')
    const source = nodeStepSource(validate, 'source')
    const evaluate = (type: string, name: string): string => {
      let output = ''
      runInNewContext(source, {
        process: { env: { GITHUB_REF_TYPE: type, GITHUB_REF_NAME: name, GITHUB_OUTPUT: 'output' } },
        readFileSync: () => JSON.stringify({ version: '1.2.3' }),
        execFileSync: () => `${'a'.repeat(40)}\n`,
        appendFileSync: (_path: string, text: string) => { output += text },
      }, { timeout: 1000 })
      return output
    }
    const expected = `version=1.2.3\ncommit=${'a'.repeat(40)}\n`
    expect(evaluate('branch', 'worktree/helper')).toBe(expected)
    expect(evaluate('tag', 'dsh-v1.2.3')).toBe(expected)
    for (const name of ['dsh-v1.2.2', 'python-v1.2.3']) {
      expect(() => evaluate('tag', name)).toThrow('SSH package tag does not match its version')
    }
  })

  it('validates the SSH native matrix before allocating runners', () => {
    const plan = workflowJob(loadWorkflow('.github/workflows/build-exe-for-ssh-helper.yml'), 'plan')
    const source = nodeStepSource(plan, 'targets')
    const evaluate = (requested: string): unknown => {
      let output = ''
      runInNewContext(source, {
        process: { env: { REQUESTED_TARGETS: requested, GITHUB_OUTPUT: 'output' } },
        appendFileSync: (_path: string, text: string) => { output += text },
      }, { timeout: 1000 })
      return JSON.parse(output.slice('matrix='.length))
    }
    expect(evaluate('')).toHaveLength(4)
    expect(evaluate('node24-linux-arm64')).toEqual([{ target: 'node24-linux-arm64', runner: 'ubuntu-24.04-arm' }])
    for (const invalid of ['node24-linux-arm64,node24-linux-arm64', 'node24-win-x64', 'node24-linux-x64,', ' ']) {
      expect(() => evaluate(invalid)).toThrow('Invalid or duplicate')
    }
  })

  it('keeps every Vitest project process-isolated on native Windows', () => {
    const config = readFileSync(resolve(root, 'vitest.config.ts'), 'utf8')

    expect(config).not.toContain("pool: process.platform === 'win32' ? 'threads' : 'forks'")
    expect(config.match(/pool: 'forks'/g)).toHaveLength(2)
  })

  it('applies the lane test budget inside every Vitest project', () => {
    // Each inline project spreads coverageTestTimeoutOptions, the only route
    // for DSH_COVERAGE_TEST_TIMEOUT_MS into projects; the behavior itself is
    // pinned by scripts/lane-test-budget.spec.ts.
    const config = readFileSync(resolve(root, 'vitest.config.ts'), 'utf8')

    expect(config).toContain('const laneTestBudget = coverageTestTimeoutOptions(process.env[COVERAGE_TEST_TIMEOUT_ENV])')
    expect(config.match(/^ {10}\.\.\.laneTestBudget,$/gm)).toHaveLength(2)
  })
})

describe('Runtime and LLM e2e Blacksmith routing', () => {
  it('routes DeepSeek e2e only through the Linux Blacksmith switch', () => {
    const job = workflowJob(loadWorkflow('.github/workflows/e2e.yml'), 'e2e')
    for (const mode of ['', 'selfhosted', 'unexpected', 'blacksmith']) {
      expect(evaluateRunsOn(job['runs-on'], { vars: { DSH_CI_FAILOVER_LINUX: mode, DSH_CI_FAILOVER_WINDOWS: 'blacksmith' } }))
        .toBe(mode === 'blacksmith' ? 'blacksmith-4vcpu-ubuntu-2404' : 'ubuntu-latest')
    }
  })

  it('keeps native release and dispatch builders hosted while routing x64 CI by platform', () => {
    const workflow = loadWorkflow('.github/workflows/build-exe-for-python-sdk.yml')
    const build = workflowJob(workflow, 'build')
    for (const [target, runner, variable, blacksmith, releaseRunner] of [
      ['node24-linux-x64', 'ubuntu-latest', 'DSH_CI_FAILOVER_LINUX', 'blacksmith-2vcpu-ubuntu-2404', 'ubuntu-latest'],
      ['node24-win-x64', 'windows-2025', 'DSH_CI_FAILOVER_WINDOWS', 'blacksmith-2vcpu-windows-2025', 'windows-2025'],
      ['node24-linux-arm64', 'ubuntu-24.04-arm', 'DSH_CI_FAILOVER_LINUX', 'ubuntu-24.04-arm', 'ubuntu-24.04-arm'],
      ['node24-macos-arm64', 'macos-latest', 'DSH_CI_FAILOVER_LINUX', 'macos-latest', 'macos-latest'],
      ['node24-macos-x64', 'macos-15-intel', 'DSH_CI_FAILOVER_LINUX', 'macos-15-intel', 'macos-15-intel'],
    ] as const) {
      for (const ci of [false, true]) {
        for (const release of [false, true]) {
          for (const mode of ['', 'selfhosted', 'unexpected', 'blacksmith']) {
            const vars = { DSH_CI_FAILOVER_LINUX: 'blacksmith', DSH_CI_FAILOVER_WINDOWS: 'blacksmith', [variable]: mode }
            expect(evaluateRunsOn(build['runs-on'], { inputs: { ci, release }, vars, matrix: { target, runner } }), `${target} ci=${ci} release=${release} mode=${mode}`)
              .toBe(release ? releaseRunner : ci && mode === 'blacksmith' ? blacksmith : runner)
          }
        }
      }
    }
  })

  it.each(['plan', 'sdk-wheel'])('routes runtime %s only for non-release CI', (name) => {
    const job = workflowJob(loadWorkflow('.github/workflows/build-exe-for-python-sdk.yml'), name)
    for (const ci of [false, true]) {
      for (const release of [false, true]) {
        for (const mode of ['', 'selfhosted', 'unexpected', 'blacksmith']) {
          expect(evaluateRunsOn(job['runs-on'], { inputs: { ci, release }, vars: { DSH_CI_FAILOVER_LINUX: mode } }))
            .toBe(ci && !release && mode === 'blacksmith' ? 'blacksmith-4vcpu-ubuntu-2404' : 'ubuntu-latest')
        }
      }
    }
  })
})

describe('bubblewrap preparation script', () => {
  it('pins bubblewrap to a recorded Launchpad build and excludes Ubuntu pool downloads', () => {
    const script = readFileSync(resolve(root, 'scripts/prepare-ci-bubblewrap.sh'), 'utf8')
    const url = /^readonly BUBBLEWRAP_URL="([^"]+)"$/mu.exec(script)?.[1]

    expect(url).toMatch(
      /^https:\/\/launchpad\.net\/ubuntu\/\+source\/bubblewrap\/[^/]+\/\+build\/\d+\/\+files\/bubblewrap_[^/]+_amd64\.deb$/u,
    )
    // Ubuntu removes superseded versions from its live package pool.
    expect(script).not.toMatch(/https?:\/\/[^/'"\s]+\/ubuntu(?:-ports)?\/pool\//u)
  })

  it('verifies the archive against the pinned digest', () => {
    const script = readFileSync(resolve(root, 'scripts/prepare-ci-bubblewrap.sh'), 'utf8')

    expect(script).toMatch(/^readonly BUBBLEWRAP_SHA256='[0-9a-f]{64}'$/mu)
    expect(script).toContain('acquire_verified_archive "$BUBBLEWRAP_URL" "$BUBBLEWRAP_SHA256" "$archive"')
  })

  // Ephemeral runners share a `~` layout: GitHub-hosted runners and Blacksmith
  // (whose runners register as self-hosted but keep /home/runner as HOME). The
  // in-house `vm-backup` pool keeps `~/.cache` on a different, persistent
  // layout, so lanes that can select it must not restore or save this cache.
  const hostedOnly = "vars.DSH_CI_FAILOVER_LINUX != 'selfhosted' || github.event.pull_request.user.login == 'dependabot[bot]'"
  const cachedJobs = new Map<string, string | undefined>([
    ['ci.yml:node-24-coverage', hostedOnly],
    ['ci.yml:node-24-consumers', hostedOnly],
    ['ci.yml:node-24-web-snapshot', hostedOnly],
    ['ci.yml:node-compat', hostedOnly],
    ['e2e.yml:e2e', undefined],
  ])

  it.each(['ci.yml', 'e2e.yml'])(
    '%s caches the verified archive only on the lanes that run on ephemeral runners',
    (name) => {
      const script = readFileSync(resolve(root, 'scripts/prepare-ci-bubblewrap.sh'), 'utf8')
      expect(script).toContain('readonly BUBBLEWRAP_CACHE_DIR="${HOME}/.cache/dsh-ci/bubblewrap"')
      const cache = {
        path: '~/.cache/dsh-ci/bubblewrap',
        key: "bubblewrap-${{ runner.os }}-${{ runner.arch }}-${{ hashFiles('scripts/prepare-ci-bubblewrap.sh') }}",
      }
      const workflow = loadWorkflow('.github/workflows/' + name)
      if (!isRecord(workflow.jobs)) throw new TypeError(`${name} must define jobs`)

      let preparations = 0
      for (const [jobName, job] of Object.entries(workflow.jobs)) {
        if (!isRecord(job) || !Array.isArray(job.steps)) continue
        const steps = job.steps.filter(isRecord)
        const preparation = steps.findIndex(step =>
          typeof step.run === 'string' && step.run.includes('bash scripts/prepare-ci-bubblewrap.sh'))
        if (preparation < 0) continue
        preparations += 1
        const key = `${name}:${jobName}`
        if (!cachedJobs.has(key)) {
          expect(
            steps.filter(step => typeof step.uses === 'string' && step.uses.startsWith('actions/cache/')),
            key,
          ).toEqual([])
          continue
        }
        const guard = cachedJobs.get(key)
        const cacheHit = "steps.bubblewrap-cache.outputs.cache-hit != 'true'"
        expect(steps[preparation - 1]).toEqual({
          name: 'Restore verified bubblewrap archive',
          id: 'bubblewrap-cache',
          ...(guard === undefined ? {} : { if: guard }),
          uses: 'actions/cache/restore@v6.1.0',
          with: cache,
        })
        expect(steps[preparation + 1]).toEqual({
          name: 'Save verified bubblewrap archive',
          if: guard === undefined ? cacheHit : `(${guard}) && ${cacheHit}`,
          uses: 'actions/cache/save@v6.1.0',
          with: cache,
        })
      }
      expect(preparations).toBeGreaterThan(0)
    },
  )
})

describe('CI results upload', () => {
  const directory = '.github/workflows/'
  const action = './.github/actions/ci-results'
  const workflows = new Map(readdirSync(resolve(root, directory))
    .filter(file => /\.ya?ml$/.test(file))
    .map(file => [file, loadWorkflow(directory + file)]))

  function uploads(job: Record<string, unknown>): boolean {
    return Array.isArray(job.steps) && job.steps.some(step => isRecord(step) && step.uses === action)
  }

  /** Jobs of one workflow and of the workflows it calls, which share one artifact namespace. */
  function jobsOf(file: string, from: ReadonlyMap<string, Record<string, unknown>>): Array<{ id: string; job: Record<string, unknown> }> {
    const workflow = from.get(file)
    if (workflow === undefined || !isRecord(workflow.jobs)) throw new TypeError(`${file} must define jobs`)
    return Object.keys(workflow.jobs).flatMap((id) => {
      const job = workflowJob(workflow, id)
      const called = typeof job.uses === 'string' && job.uses.startsWith(`./${directory}`) ? job.uses.slice(directory.length + 2) : undefined
      return called === undefined ? [{ id, job }] : jobsOf(called, from)
    })
  }

  function checkUploads(from: ReadonlyMap<string, Record<string, unknown>>): number {
    let checked = 0
    for (const [file, workflow] of from) {
      const ids = jobsOf(file, from).filter(({ job }) => uploads(job)).map(({ id }) => id)
      expect(ids, `${file}: artifact names repeat`).toEqual([...new Set(ids)])
      for (const [id, job] of Object.entries(workflow.jobs as Record<string, unknown>)) {
        if (!isRecord(job) || !Array.isArray(job.steps) || !uploads(job)) continue
        checked += 1
        expect(workflow.env, `${file} records results`).toMatchObject({ DSH_CI_RESULTS_DIR: 'ci-results' })
        expect(job.steps.filter(step => isRecord(step) && step.uses === action), `${file}/${id}`).toHaveLength(1)
        // Last, so it packs everything the job recorded; advisory, so it cannot change the job's result.
        expect(job.steps.at(-1), `${file}/${id}`).toEqual({
          name: 'Upload CI results',
          if: '${{ !cancelled() }}',
          'continue-on-error': true,
          uses: action,
          with: { 'job-index': '${{ strategy.job-index || 0 }}' },
        })
      }
    }
    return checked
  }

  it('ends every recording job with one advisory upload under a unique artifact name', () => {
    expect(checkUploads(workflows)).toBeGreaterThan(0)
  })

  it('rejects a misplaced, blocking, or unindexed upload, a repeated job id, and a workflow that records nothing', () => {
    const upload = {
      name: 'Upload CI results', if: '${{ !cancelled() }}', 'continue-on-error': true, uses: action,
      with: { 'job-index': '${{ strategy.job-index || 0 }}' },
    }
    const work = { run: 'pnpm run test' }
    const env = { DSH_CI_RESULTS_DIR: 'ci-results' }
    const valid = { env, jobs: { unit: { steps: [work, upload] } } }
    expect(checkUploads(new Map([['valid.yml', valid]]))).toBe(1)
    for (const steps of [
      [upload, work], [work, upload, upload], [work, { ...upload, if: 'success()' }],
      [work, { ...upload, 'continue-on-error': false }], [work, { ...upload, with: {} }],
    ]) {
      expect(() => checkUploads(new Map([['invalid.yml', { env, jobs: { unit: { steps } } }]]))).toThrow('invalid.yml/unit')
    }
    expect(() => checkUploads(new Map([['silent.yml', { jobs: valid.jobs }]]))).toThrow('silent.yml records results')
    const caller = { jobs: { first: { uses: `./${directory}valid.yml` }, second: { uses: `./${directory}valid.yml` } } }
    expect(() => checkUploads(new Map<string, Record<string, unknown>>([['valid.yml', valid], ['caller.yml', caller]]))).toThrow('caller.yml: artifact names repeat')
  })
})

describe('Provider e2e workflows', () => {
  it('passes explicit operator endpoints and API keys to both pi-ai providers', () => {
    const workflow = loadWorkflow('.github/workflows/pi-ai-provider-e2e.yml')
    expect(Object.keys(workflow.on as Record<string, unknown>)).toEqual(['workflow_dispatch'])
    const job = workflowJob(workflow, 'e2e')
    expect(job.env).toEqual({
      DSH_PI_AI_OPENAI_BASE_URL: '${{ vars.DSH_PI_AI_OPENAI_BASE_URL }}',
      DSH_PI_AI_ANTHROPIC_BASE_URL: '${{ vars.DSH_PI_AI_ANTHROPIC_BASE_URL }}',
    })
    if (!Array.isArray(job.steps)) throw new Error('missing provider steps')
    const steps = job.steps.filter(isRecord)
    const guard = steps.find(step => typeof step.name === 'string' && step.name.startsWith('Preflight'))
    const keys = {
      AZURE_OPENAI_API_KEY: '${{ secrets.AZURE_OPENAI_API_KEY_EXTERNAL }}',
      ANTHROPIC_API_KEY: '${{ secrets.ANTHROPIC_API_KEY_EXTERNAL }}',
    }
    const e2eTests = steps.find(step => typeof step.name === 'string' && step.name.startsWith('E2E tests'))
    expect(guard).toMatchObject({ env: keys })
    expect(e2eTests).toMatchObject({ env: keys })
    expect(String(guard?.run)).toContain('DSH_PI_AI_OPENAI_BASE_URL DSH_PI_AI_ANTHROPIC_BASE_URL AZURE_OPENAI_API_KEY ANTHROPIC_API_KEY')
  })

  it('requires both explicit endpoints and a key before running the manual provider tests', () => {
    const workflow = loadWorkflow('.github/workflows/e2e.yml')
    expect(workflow.on).toEqual({ workflow_dispatch: null })
    const job = workflowJob(workflow, 'e2e')
    expect(job.env).toEqual({
      DEEPSEEK_BASE_URL: '${{ vars.DEEPSEEK_BASE_URL }}',
      DEEPSEEK_PI_BASE_URL: '${{ vars.DEEPSEEK_PI_BASE_URL }}',
    })
    if (!Array.isArray(job.steps)) throw new Error('missing e2e steps')
    expect(job.steps[0]).toMatchObject({
      env: { DEEPSEEK_API_KEY: '${{ secrets.DEEPSEEK_API_KEY_EXTERNAL }}' },
    })
    expect(job.steps[0]).toHaveProperty('run', expect.stringContaining('exit 1'))
    expect(JSON.stringify(job)).not.toContain('https://api.deepseek.com')
  })

  it('prepares bubblewrap from the pinned payload without a package transaction', () => {
    const workflow = loadWorkflow('.github/workflows/e2e.yml')
    const e2e = workflowJob(workflow, 'e2e')
    if (!Array.isArray(e2e.steps)) throw new TypeError('DeepSeek e2e workflow must define steps')

    const steps = e2e.steps.filter(isRecord)
    expect(steps.find(step => step.name === 'Prepare bubblewrap (unrestrict userns)')).toMatchObject({
      run: 'bash scripts/prepare-ci-bubblewrap.sh',
    })
    expect(JSON.stringify(steps)).not.toContain('apt-get')
  })

  it('bounds profile subprocess fan-out to the tested e2e default', () => {
    const workflow = loadWorkflow('.github/workflows/e2e.yml')
    const e2e = workflowJob(workflow, 'e2e')
    if (!Array.isArray(e2e.steps)) throw new TypeError('DeepSeek e2e workflow must define steps')

    const step = e2e.steps.filter(isRecord).find(candidate => candidate.name === 'E2E tests (real DeepSeek API)')
    expect(step).toMatchObject({ env: { DSH_E2E_MAX_WORKERS: 6 } })
  })
})

describe('Python release workflows', () => {
  it('checks all wheels and retains the inventory as a read-only artifact', () => {
    const workflow = loadWorkflow('.github/workflows/python-release.yml')
    const build = workflowJob(workflow, 'build')
    const pythonCompat = workflowJob(workflow, 'python-compat')
    const validate = workflowJob(workflow, 'validate')
    if (!Array.isArray(pythonCompat.steps) || !Array.isArray(validate.steps)) throw new TypeError('Missing wheel validation steps')
    expect(workflow.permissions).toEqual({ contents: 'read' })
    expect(Object.keys(workflow.jobs as Record<string, unknown>)).toEqual(['build', 'python-compat', 'validate'])
    if (!isRecord(workflow.on)) throw new TypeError('python-release workflow must define on')
    expect(Object.keys(workflow.on)).toEqual(['workflow_dispatch'])
    expect(build).toMatchObject({
      uses: './.github/workflows/build-exe-for-python-sdk.yml',
      with: {
        targets: 'node24-linux-x64,node24-linux-arm64,node24-macos-arm64,node24-macos-x64,node24-win-x64',
        release: true,
      },
    })
    expect(pythonCompat.strategy).toMatchObject({ matrix: { python: ['3.10', '3.14'] } })
    const pythonCompatSteps = JSON.stringify(pythonCompat.steps)
    expect(pythonCompatSteps).toContain('dist/deepseek_harness_sdk-$VERSION-py3-none-any.whl')
    expect(pythonCompatSteps).toContain('dist/deepseek_harness_runtime_bin-$VERSION-py3-none-manylinux_2_28_x86_64.whl')
    expect(pythonCompatSteps).not.toContain('--find-links')
    const validateSteps = JSON.stringify(validate.steps)
    expect(validateSteps).toContain('twine check dist/*.whl')
    expect(validateSteps).toContain('sha256sum *.whl')
    expect(validateSteps).toContain('SHA256SUMS')
    const checkContents = validate.steps.filter(isRecord).find(step => step.name === 'Check release contents')
    expect(checkContents?.env).toEqual({ VERSION: '${{ steps.version.outputs.version }}' })
    expect(checkContents?.run).toContain('release["verify_release_contents"](Path("dist"), os.environ["VERSION"])')
  })

  it('exposes the native wheel builder to the release caller with normalized versions', () => {
    const workflow = loadWorkflow('.github/workflows/build-exe-for-python-sdk.yml')
    expect(Object.keys(workflow.on as Record<string, unknown>).sort()).toEqual(['workflow_call', 'workflow_dispatch'])
    const call = workflowEvent(workflow, 'workflow_call')
    const plan = workflowJob(workflow, 'plan')
    const build = workflowJob(workflow, 'build')
    if (!isRecord(call.inputs) || !Array.isArray(plan.steps) || !Array.isArray(build.steps)) {
      throw new TypeError('Python wheel builder must define workflow_call inputs and plan steps')
    }

    const buildSteps: unknown[] = build.steps
    const manylinuxAddon = buildSteps.find(step => isRecord(step) && step.name === 'Rebuild Linux node-pty against manylinux 2.28')
    const macosCheck = buildSteps.find(step => isRecord(step) && step.name === 'Check macOS payload architecture and deployment target')
    const manylinuxSmoke = buildSteps.find(step => isRecord(step) && step.name === 'Run wheel in a manylinux 2.28 container')
    const cleanVenvPosix = buildSteps.find(step => isRecord(step) && step.name === 'Install local SDK and runtime wheels into a clean venv (POSIX)')
    const cleanVenvWindows = buildSteps.find(step => isRecord(step) && step.name === 'Install local SDK and runtime wheels into a clean venv (Windows)')
    const installedKeylessPosix = buildSteps.find(step => isRecord(step) && step.name === 'Run installed-wheel keyless black-box tests (POSIX)')
    const installedKeylessWindows = buildSteps.find(step => isRecord(step) && step.name === 'Run installed-wheel keyless black-box tests (Windows)')
    if (!isRecord(macosCheck) || typeof macosCheck.run !== 'string'
      || !isRecord(cleanVenvPosix) || !isRecord(cleanVenvWindows)
      || !isRecord(installedKeylessPosix) || !isRecord(installedKeylessWindows)) {
      throw new TypeError('Python wheel builder must define native POSIX and Windows installed-wheel steps')
    }
    expect(call.inputs).toHaveProperty('targets')
    expect(call.inputs).toMatchObject({
      ci: { type: 'boolean', default: false },
      release: { type: 'boolean', default: false },
    })
    expect(call).not.toHaveProperty('secrets')
    expect(workflow.concurrency).toMatchObject({
      group: "build-single-exe-${{ github.workflow }}-${{ github.event_name == 'push' && github.run_id || github.ref }}",
    })
    expect(build.defaults).toBeUndefined()
    expect(plan.if).toContain('inputs.ci')
    expect(plan.if).toContain('inputs.release')
    expect(JSON.stringify(plan.steps)).toContain('pep440_version')
    const workflowJson = JSON.stringify(workflow)
    expect(workflowJson).toContain('macosx_14_0_arm64')
    expect(workflowJson).toContain('macosx_14_0_x86_64')
    expect(workflowJson).toContain('node24-macos-x64')
    expect(workflowJson).toContain('macos-15-intel')
    expect(workflowJson).toContain('win_amd64')
    expect(workflowJson).toContain('node24-win-x64')
    expect(workflowJson).toContain('windows-2025')
    expect(workflowJson).toContain('dist-python/$SDK_WHEEL')
    expect(workflowJson).toContain('dist-python/$RUNTIME_WHEEL')
    expect(workflowJson).toContain('/work/dist-python/$SDK_WHEEL')
    expect(workflowJson).toContain('/work/dist-python/$RUNTIME_WHEEL')
    expect(workflowJson).not.toContain('--find-links dist-python')
    expect(workflowJson).not.toContain('--find-links /work/dist-python')
    expect(workflowJson).not.toContain('cygpath')
    expect(manylinuxAddon).toMatchObject({ if: "runner.os == 'Linux'" })
    expect(JSON.stringify(manylinuxAddon)).toContain('manylinux_2_28_x86_64')
    expect(JSON.stringify(manylinuxAddon)).toContain('manylinux_2_28_aarch64')
    expect(JSON.stringify(manylinuxAddon)).toContain('npm_config_build_from_source=true pnpm --config.verifyDepsBeforeRun=false run install')
    expect(JSON.stringify(manylinuxAddon)).toContain('pnpm_setup_root')
    expect(JSON.stringify(manylinuxAddon)).toContain('$pnpm_setup_root:$pnpm_setup_root:ro')
    expect(JSON.stringify(manylinuxAddon)).toContain('node-pty-glibc-versions.txt')
    expect(JSON.stringify(manylinuxAddon)).toContain('le 2.28')
    expect(macosCheck).toMatchObject({ if: "runner.os == 'macOS'" })
    expect(macosCheck.run).toContain('scripts/check-macos-deployment-target.py')
    expect(macosCheck.run).toContain('lipo "$payload" -verify_arch')
    expect(macosCheck.run).toContain('$EXE-rg')
    expect(macosCheck.run).toContain('$EXE-spawn-helper')
    expect(JSON.stringify(installedKeylessPosix)).toContain('--scenario all')
    expect(JSON.stringify(installedKeylessPosix)).toContain('env -u PYTHONPATH')
    expect(JSON.stringify(installedKeylessWindows)).toContain('--scenario all --installed-wheel')
    expect(installedKeylessWindows).toMatchObject({ if: "runner.os == 'Windows'", shell: 'pwsh' })
    expect(cleanVenvWindows).toMatchObject({ if: "runner.os == 'Windows'", shell: 'pwsh' })
    expect(JSON.stringify(cleanVenvWindows)).toContain('Scripts\\\\python.exe')
    expect(workflowJson).not.toMatch(/DEEPSEEK_API_KEY|sdk-live/u)
    expect(manylinuxSmoke).toMatchObject({ if: "runner.os == 'Linux'" })
    expect(JSON.stringify(manylinuxSmoke)).toContain('RUNTIME_WHEEL')
  })

  it.each([
    ['POSIX', 'posix', "runner.os != 'Windows'"],
    ['Windows', 'windows', "runner.os == 'Windows'"],
  ])('runs native command regressions through the installed %s wheels', (platform, suffix, condition) => {
    const build = workflowJob(loadWorkflow('.github/workflows/build-exe-for-python-sdk.yml'), 'build')
    if (!Array.isArray(build.steps)) throw new TypeError('Python wheel builder must define steps')
    const steps = build.steps.filter(isRecord)
    const installIndex = steps.findIndex(step => step.id === `smoke-venv-${suffix}`)
    const testIndex = steps.findIndex(step => step.name === `Run installed-wheel native command tests (${platform})`)
    expect(installIndex).toBeGreaterThanOrEqual(0)
    expect(testIndex).toBeGreaterThan(installIndex)
    const install = steps[installIndex]
    const test = steps[testIndex]
    expect(install?.run).toContain('pytest>=8.0')
    expect(test).toMatchObject({ if: condition })
    expect(test).not.toHaveProperty('continue-on-error')
    expect(test?.run).toContain(`"\${{ steps.smoke-venv-${suffix}.outputs.python }}" -I`)
    expect(test?.run).toContain('run_installed_commands.py')
    if (platform === 'Windows') {
      expect(test).toHaveProperty('shell', 'pwsh')
      expect(test?.run).toContain('if ($LASTEXITCODE -ne 0) { throw')
    }
  })
})

describe('Pristine packaging workflows', () => {
  it('runs credentialed provider tests only by request and keeps packaging read-only', () => {
    for (const file of readdirSync(resolve(root, '.github/workflows')).filter(name => /\.ya?ml$/u.test(name))) {
      const workflow = loadWorkflow('.github/workflows/' + file)
      const text = JSON.stringify(workflow)
      expect(text, file).not.toMatch(/release:publish|npm publish|twine upload|pypi-publish|NPM_TOKEN|DSH_PACKAGE_API_TOKEN/u)
      expect(text, file).not.toMatch(/"(?:contents|id-token|pages|packages)":"write"/u)
      if (file !== 'ci-master-retry.yml') expect(text, file).not.toMatch(/"actions":"write"/u)
      if (/secrets\.\w*API_KEY/u.test(text)) expect(Object.keys(workflow.on as object), file).toEqual(['workflow_dispatch'])
    }

    // The pull-request and master pack workflows read the working tree; they
    // never need Git history or tags, so each checkout takes one commit.
    for (const file of ['release.yml', 'release-vendor.yml']) {
      const workflow = loadWorkflow(`.github/workflows/${file}`)
      const pack = workflowJob(workflow, 'pack')
      if (!Array.isArray(pack.steps)) throw new TypeError(`${file} pack must define steps`)
      const checkout = pack.steps.filter(isRecord).find(
        step => typeof step.uses === 'string' && step.uses.startsWith('actions/checkout@'),
      )
      expect(checkout).toMatchObject({ with: { 'fetch-depth': 1 } })
    }
  })

  it('runs dependency policy and npm layout checks in the DSH release workflow', () => {
    const workflow = loadWorkflow('.github/workflows/release.yml')
    const dependencies = workflowJob(workflow, 'dependencies')
    if (!isRecord(workflow.on) || !Array.isArray(dependencies.steps)) {
      throw new TypeError('DSH release workflow must define triggers and dependency steps')
    }
    const commands = dependencies.steps.flatMap(step =>
      isRecord(step) && typeof step.run === 'string' ? [step.run] : [])

    expect(Object.keys(workflow.on).sort()).toEqual(['pull_request', 'push', 'workflow_dispatch'])
    // Both verifications run from one step so the lane pays their longer half.
    const combined = commands.find(command => command.includes('verify-package-dependencies'))
    expect(combined).toContain('verify-npm-install-layout')
    expect(combined).toContain('wait "$dependencies_pid"')
    expect(commands).not.toContain('pnpm run verify-package-dependencies')
    expect(commands).not.toContain('pnpm run verify-npm-install-layout')
    expect(String(dependencies['runs-on'])).toContain('blacksmith-4vcpu-ubuntu-2404')
  })
})

describe('Git hooks', () => {
  it('leaves frozen Agent Note sidecars to the archive verifier', () => {
    const lefthook = loadWorkflow('lefthook.yml')

    for (const hookName of ['pre-commit', 'pre-merge-commit']) {
      const hook = lefthook[hookName]
      if (!isRecord(hook) || !Array.isArray(hook.jobs)) {
        throw new TypeError(`lefthook must define ${hookName} jobs`)
      }
      const pairing: unknown = hook.jobs.find(
        (job: unknown) => isRecord(job) && job.name === 'translation pairing (staged records)',
      )

      expect(pairing).toMatchObject({ exclude: ['.agents/notes/archived/**'] })
    }
  })

  it('repeats the pre-commit whitespace check in CI over the pull request or main-push range, with the history that range needs', () => {
    const preCommit = loadWorkflow('lefthook.yml')['pre-commit']
    if (!isRecord(preCommit) || !Array.isArray(preCommit.jobs)) throw new TypeError('lefthook must define pre-commit jobs')
    expect(preCommit.jobs).toContainEqual({ name: 'whitespace (staged)', run: 'git diff --cached --check' })

    const { steps } = workflowJob(loadWorkflow('.github/workflows/ci.yml'), 'node-24')
    if (!Array.isArray(steps)) throw new TypeError('node-24 must define steps')
    const names = steps.map((step: unknown) => isRecord(step) ? step.name ?? step.uses : undefined)
    const whitespace = names.indexOf('Check whitespace in the change')
    expect(steps[whitespace]).toEqual({
      name: 'Check whitespace in the change',
      if: "github.event_name == 'pull_request' || (github.event_name == 'push' && github.ref == 'refs/heads/main')",
      env: {
        BASE_SHA: '${{ github.event.pull_request.base.sha || github.event.before }}',
        HEAD_SHA: '${{ github.event.pull_request.head.sha || github.sha }}',
      },
      run: 'git diff --check "$BASE_SHA...$HEAD_SHA"',
    })
    expect(steps[names.indexOf('Run static gates')]).toMatchObject({
      env: { DSH_ARCHIVE_BASE_REF: '${{ github.event.pull_request.base.sha || github.event.before }}' },
    })
    // The merge base can be any number of commits behind either tip, and the check needs no installed dependency.
    expect(names[whitespace - 1]).toMatch(/^actions\/checkout@/)
    expect(steps[whitespace - 1]).toMatchObject({ with: { 'fetch-depth': 0 } })
    expect(whitespace).toBeLessThan(names.indexOf('Install (immutable)'))
  })
})

describe('CI master retry workflow', () => {
  const workflow = loadWorkflow('.github/workflows/ci-master-retry.yml')
  const job = workflowJob(workflow, 'retry-failed-jobs')
  const steps = workflowStepsForTest(workflow, 'retry-failed-jobs')
  const run = { owner: 'example', repo: 'project', run_id: 1234 }
  const failure = { run_attempt: 1, status: 'completed', conclusion: 'failure' }

  it('isolates each completed main run and needs only the Actions permission', () => {
    expect(workflow.on).toEqual({
      workflow_run: {
        workflows: [loadWorkflow('.github/workflows/ci-master.yml').name],
        branches: ['main'],
        types: ['completed'],
      },
    })
    expect(workflow.permissions).toEqual({ actions: 'write' })
    expect(workflow.concurrency).toEqual({
      group: 'ci-master-retry-${{ github.event.workflow_run.id }}',
      'cancel-in-progress': false,
    })
    expect(job['timeout-minutes']).toBe(5)
    expect(steps).toHaveLength(1)
    expect(steps[0]?.uses).toMatch(/^actions\/github-script@[a-f0-9]{40}$/)
  })

  it.each([
    ['push', 'failure', 1, true],
    ['push', 'failure', 2, true],
    ['push', 'failure', 3, false],
    ['push', 'failure', 4, false],
    ['push', 'timed_out', 1, true],
    ['push', 'timed_out', 3, false],
    ['workflow_dispatch', 'failure', 1, false],
    ['pull_request', 'failure', 1, false],
    ['push', 'success', 1, false],
    ['push', 'cancelled', 1, false],
  ] as const)('checks %s %s on attempt %i', (event, conclusion, attempt, eligible) => {
    if (typeof job.if !== 'string') throw new TypeError('Missing retry condition')
    const github = { event: { workflow_run: { event, conclusion, run_attempt: attempt } } }
    expect(runInNewContext(job.if, { github }, { timeout: 1000 })).toBe(eligible)
  })

  function fixture(attempt = 1) {
    const { owner, repo, run_id: id } = run
    const context = { repo: { owner, repo }, payload: { workflow_run: { id, run_attempt: attempt } } }
    const actions = {
      listJobsForWorkflowRunAttempt: vi.fn(),
      getWorkflowRun: vi.fn().mockResolvedValue({ data: { ...failure, run_attempt: attempt } }),
      reRunWorkflowFailedJobs: vi.fn(),
    }
    const paginate = vi.fn().mockResolvedValue([
      { name: 'coverage 1/2', conclusion: 'success' },
      { name: 'coverage 2/2', conclusion: 'failure' },
    ])
    const info = vi.fn()
    const addRaw = vi.fn().mockReturnValue({ write: vi.fn() })
    const github = { rest: { actions }, paginate }
    const core = { info, summary: { addRaw } }
    const inputs = steps[0]?.with
    if (!isRecord(inputs) || typeof inputs.script !== 'string') throw new TypeError('Missing retry script')
    const execute = async () => {
      await runInNewContext(`(async () => {\n${inputs.script}\n})()`, { context, github, core }, { timeout: 1000 })
    }
    return { execute, ...actions, paginate, info, addRaw }
  }

  it.each([1, 2])('retries only the failed jobs of the same run after attempt %i', async (attempt) => {
    const api = fixture(attempt)
    await api.execute()
    expect(api.paginate).toHaveBeenCalledWith(api.listJobsForWorkflowRunAttempt, { ...run, attempt_number: attempt, per_page: 100 })
    expect(api.info).toHaveBeenCalledWith('Failed jobs: ["coverage 2/2"]')
    expect(api.getWorkflowRun).toHaveBeenCalledWith(run)
    expect(api.paginate).toHaveBeenCalledBefore(api.getWorkflowRun)
    expect(api.getWorkflowRun).toHaveBeenCalledBefore(api.reRunWorkflowFailedJobs)
    expect(api.reRunWorkflowFailedJobs).toHaveBeenCalledExactlyOnceWith(run)
    expect(api.addRaw).toHaveBeenCalledWith(expect.stringContaining(`Requested attempt ${attempt + 1}`))
  })

  it.each(['failure', 'timed_out'])('retries a timed-out job when the run reports %s', async (conclusion) => {
    const api = fixture()
    api.paginate.mockResolvedValue([{ name: 'wine', conclusion: 'timed_out' }])
    api.getWorkflowRun.mockResolvedValue({ data: { ...failure, conclusion } })
    await api.execute()
    expect(api.reRunWorkflowFailedJobs).toHaveBeenCalledExactlyOnceWith(run)
    expect(api.info).toHaveBeenCalledWith('Failed jobs: ["wine"]')
  })

  it('skips runs with no failed jobs', async () => {
    const api = fixture()
    api.paginate.mockResolvedValue([{ name: 'coverage', conclusion: 'cancelled' }])
    await api.execute()
    expect(api.reRunWorkflowFailedJobs).not.toHaveBeenCalled()
  })

  it.each([{ run_attempt: 2 }, { status: 'in_progress' }, { conclusion: 'success' }])('skips a changed run %o', async (change) => {
    const api = fixture()
    api.getWorkflowRun.mockResolvedValue({ data: { ...failure, ...change } })
    await api.execute()
    expect(api.reRunWorkflowFailedJobs).not.toHaveBeenCalled()
  })

  it.each([
    [409, { ...failure, run_attempt: 2 }],
    [422, { run_attempt: 1, status: 'waiting', conclusion: null }],
  ] as const)('recognizes HTTP %i when a concurrent rerun has started', async (status, current) => {
    const api = fixture()
    api.reRunWorkflowFailedJobs.mockRejectedValue({ status })
    api.getWorkflowRun.mockResolvedValueOnce({ data: failure }).mockResolvedValueOnce({ data: current })
    await api.execute()
    expect(api.reRunWorkflowFailedJobs).toHaveBeenCalledOnce()
    expect(api.addRaw).toHaveBeenCalledWith(expect.stringContaining('Another rerun'))
  })

  it.each([403, 409, 422, 503])('surfaces HTTP %i when no other rerun has started', async (status) => {
    const api = fixture()
    const error = Object.assign(new Error('Rerun rejected'), { status })
    api.reRunWorkflowFailedJobs.mockRejectedValue(error)
    await expect(api.execute()).rejects.toBe(error)
    expect(api.reRunWorkflowFailedJobs).toHaveBeenCalledOnce()
  })
})

function loadWorkflow(path: string): Record<string, unknown> {
  const workflow: unknown = yaml.load(readFileSync(resolve(root, path), 'utf8'))
  if (!isRecord(workflow)) throw new TypeError(`${path} must define a workflow`)
  return workflow
}

function nodeStepSource(job: Record<string, unknown>, id: string): string {
  if (!Array.isArray(job.steps)) throw new Error('Node workflow job must define steps')
  const step: unknown = job.steps.find(value => isRecord(value) && value.id === id)
  if (!isRecord(step) || typeof step.run !== 'string') throw new Error(`Missing Node workflow step: ${id}`)
  const source = step.run.split("<<'JS'\n")[1]?.split('\nJS')[0]?.replace(/^import .*;\n/gm, '')
  if (source === undefined) throw new Error(`Workflow step ${id} must contain an executable Node script`)
  return source
}

function workflowEvent(workflow: Record<string, unknown>, event: string): Record<string, unknown> {
  if (!isRecord(workflow.on) || !isRecord(workflow.on[event])) {
    throw new TypeError(`workflow must define the ${event} event`)
  }
  return workflow.on[event]
}

function workflowJob(workflow: Record<string, unknown>, job: string): Record<string, unknown> {
  if (!isRecord(workflow.jobs) || !isRecord(workflow.jobs[job])) {
    throw new TypeError(`workflow must define the ${job} job`)
  }
  return workflow.jobs[job]
}

function workflowStepsForTest(workflow: Record<string, unknown>, jobName: string): Record<string, unknown>[] {
  const job = workflowJob(workflow, jobName)
  if (!Array.isArray(job.steps)) throw new TypeError(`${jobName} must define steps`)
  if (!job.steps.every(isRecord)) throw new TypeError(`${jobName} steps must be records`)
  return job.steps
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
