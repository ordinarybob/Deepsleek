import { expectDesktopArchive } from './desktop-archive-workflow-test.ts'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import yaml from 'js-yaml'
import { describe, expect, it } from 'vitest'

it.each(['macos-package.yml', 'macos-intel-package.yml', 'cua-helper-package-macos.yml'])(
  'queues %s without replacing pending Mac builds',
  (filename) => {
    const workflow = yaml.load(readFileSync(resolve(import.meta.dirname, `../.github/workflows/${filename}`), 'utf8'))
    expect(workflow).toMatchObject({
      concurrency: { group: 'macos-desktop-package', queue: 'max', 'cancel-in-progress': false },
    })
  },
)

describe.each(['arm64', 'x64'])('macOS %s packaging', (arch) => {
  const filename = arch === 'arm64' ? 'macos-package.yml' : 'macos-intel-package.yml'
  const workflow = yaml.load(readFileSync(resolve(import.meta.dirname, `../.github/workflows/${filename}`), 'utf8')) as {
    on: Record<string, unknown>
    permissions: Record<string, string>
    concurrency: { group: string; queue?: string; 'cancel-in-progress': boolean }
    jobs: Record<string, {
      'runs-on': string
      env: Record<string, string>
      steps: Array<{
        id?: string
        name?: string
        if?: string
        uses?: string
        run?: string
        env?: Record<string, string>
        with?: Record<string, unknown>
      }>
    }>
  }

  it('defaults to hosted unsigned builds and requires explicit signing and manual dispatch', () => {
    expect(Object.keys(workflow.on)).toEqual(['workflow_dispatch'])
    expect(workflow.jobs.package!.env.PACKAGE_VERSION_MODE).toBe('${{ inputs.version_mode }}')
    expect(workflow.on.workflow_dispatch).toMatchObject({ inputs: {
      signing: { default: 'unsigned', options: ['signed', 'unsigned'] },
      version_mode: { default: 'default', options: ['default', 'follow-dsh', 'build-number', 'manual'] },
    } })
    expect(workflow.permissions).toEqual({ contents: 'read' })
    expect(workflow.concurrency).toEqual({ group: 'macos-desktop-package', queue: 'max', 'cancel-in-progress': false })
    expect(workflow.jobs.package!['runs-on']).toContain('DESKTOP_MACOS_' + arch.toUpperCase() + '_SIGNING_RUNNER')
    expect(workflow.jobs.package!['runs-on']).toContain(arch === 'arm64' ? 'macos-latest' : 'macos-15-intel')
    const steps = workflow.jobs.package!.steps
    expect(steps.find(step => step.id === 'checkout')?.with).toMatchObject({ 'persist-credentials': false, clean: true })
    const logs = steps.find(step => step.name === 'Retain packaging diagnostics')!
    expect(logs.if).toBe("always() && steps.checkout.outcome == 'success'")
    expect(logs.with).toMatchObject({ 'include-hidden-files': true })
  })

  it('defaults to notarization and labels the explicit debugging option', () => {
    const trigger = workflow.on.workflow_dispatch
    expect(trigger).toMatchObject({ inputs: { skip_notarization: { type: 'boolean', default: false } } })
    expect(trigger).toHaveProperty('inputs.skip_notarization.description', expect.stringContaining('stapling'))
    const steps = workflow.jobs.package!.steps
    expect(steps.filter(step => step.run?.includes('args+=(--skip-notarization)'))).toHaveLength(2)
  })

  it('retains build inputs outside checkout and run-specific pnpm installations', () => {
    const env = workflow.jobs.package!.env
    expect(JSON.stringify(env)).not.toContain('runner.')
    const steps = workflow.jobs.package!.steps
    const cache = steps.find(step => step.name === 'Configure persistent package caches')!
    expect(cache.env?.DSH_DESKTOP_PACKAGE_CACHE_DIR).toBe('${{ runner.tool_cache }}/dsh-desktop-package-cache')
    expect(cache.run).toContain('PNPM_CONFIG_STORE_DIR=$DSH_DESKTOP_PACKAGE_CACHE_DIR/workspace-pnpm-store')
    expect(cache.run).toContain('DSH_DESKTOP_PACKAGE_CACHE_DIR=$DSH_DESKTOP_PACKAGE_CACHE_DIR')
    expect(steps.indexOf(cache)).toBeLessThan(steps.findIndex(step => step.name === 'Install locked dependencies'))
  })

  it('offers ZIP compression choices with a fast default', () => {
    expect(workflow.on.workflow_dispatch).toMatchObject({ inputs: { compression_level: {
      type: 'choice', options: ['3', '7'], default: '3', required: true,
    } } })
    expect(workflow.jobs.package!.env.PACKAGE_MACOS_ZIP_COMPRESSION_LEVEL).toBe('${{ inputs.compression_level }}')
  })

  it('stages the target Computer Use helper after the configuration check and before packing the runtime', () => {
    const steps = workflow.jobs.package!.steps
    const staging = steps.findIndex(step => step.name === 'Build and stage the notarized Computer Use helper')
    expect(steps[staging]?.env?.CUA_DESKTOP_ARCH).toBe('${{ env.DSH_DESKTOP_TARGET_ARCH }}')
    expect(staging).toBeGreaterThan(steps.findIndex(step => step.name === 'Check packaging configuration and toolchain'))
    expect(staging).toBeLessThan(steps.findIndex(step => step.name === 'Build installers'))
    expect(steps[staging]?.if).toBe("inputs.signing == 'signed'")
    const run = steps[staging]?.run ?? ''
    // Sources whose dsh does not ship the bundle, or that predate helper packaging, skip staging.
    expect(run).toContain("optionalDependencies?.['@deepseek-ai/dsh-cua-macos']")
    expect(run.indexOf("dependencies?.['@deepseek-ai/dsh-cua-bundle']")).toBeLessThan(run.indexOf('scripts/cua-helper/package.ts --out'))
    expect(run.indexOf('[[ ! -f scripts/cua-helper/package.ts ]]')).toBeLessThan(run.indexOf('scripts/cua-helper/package.ts --out'))
    expect(run).toContain('pnpm exec tsx scripts/cua-helper/package.ts --out dist/cua-helper')
    expect(run).toContain('pnpm exec tsx scripts/cua-helper/stage.ts --from dist/cua-helper/extracted')
  })

  it('passes the same target to preparation, packaging and retention', () => {
    const job = workflow.jobs.package!
    const [unsigned, ...uploads] = expectDesktopArchive(job, 4)
    expect(unsigned!.if).toBe("inputs.signing == 'unsigned'")
    expect(job.steps.find(step => step.id === 'archive')?.run).toContain("inputs.signing == 'signed' && '--split-macos'")
    for (const [index, kind] of ['dmg', 'app', 'metadata'].entries()) {
      expect(uploads[index]?.with).toMatchObject({
        name: '${{ steps.archive.outputs.' + kind + '-name }}',
        path: '${{ steps.archive.outputs.' + kind + '-path }}',
      })
      expect(uploads[index]?.if).toBe("${{ !cancelled() && inputs.signing == 'signed' && steps.archive.outcome == 'success' }}")
    }
    expect(job.env.DSH_DESKTOP_TARGET_PLATFORM).toBe('darwin')
    expect(job.env.DSH_DESKTOP_TARGET_ARCH).toBe(arch)
    const builds = job.steps.filter(step => step.run?.includes('pnpm run package:desktop:mac:'))
    expect(builds).toHaveLength(2)
    for (const step of builds) expect(step.run).toContain(`package:desktop:mac:${arch}`)
    expect(unsigned!.with?.name).toContain('macos-' + arch + '-${{ steps.settings.outputs.mode }}-')
  })
})
