import { expectDesktopArchive } from './desktop-archive-workflow-test.ts'
import { readFileSync } from 'node:fs'
import yaml from 'js-yaml'
import { expect, it } from 'vitest'

it('manually builds and archives verified AppImages without a dedicated runner', () => {
  const workflow = yaml.load(readFileSync(new URL('../.github/workflows/linux-package.yml', import.meta.url), 'utf8')) as {
    on: { workflow_dispatch: { inputs: Record<string, unknown> } }
    permissions: Record<string, string>
    jobs: Record<string, {
      'runs-on': string
      env: Record<string, string>
      steps: Array<{ id?: string; env?: Record<string, string>; uses?: string; run?: string; with?: Record<string, unknown> }>
    }>
  }
  expect(Object.keys(workflow.on)).toEqual(['workflow_dispatch'])
  expect(Object.keys(workflow.on.workflow_dispatch.inputs)).toEqual(['source_ref', 'preset', 'version_mode', 'build_version'])
  expect(workflow.permissions).toEqual({ contents: 'read' })
  expect(Object.keys(workflow.jobs)).toEqual(['package'])
  const job = workflow.jobs.package!
  expect(job['runs-on']).toBe('ubuntu-latest')
  expect(job.env).toMatchObject({ DSH_DESKTOP_TARGET_PLATFORM: 'linux', DSH_DESKTOP_TARGET_ARCH: 'x64' })
  expect(job.steps.find(step => step.id === 'settings')?.run).toContain('desktopCiVersion(process.env, product.version)')
  const commands = job.steps.filter(step => step.run?.includes('package:desktop:linux:x64'))
  expect(commands).toHaveLength(2)
  expect(commands[0]!.run).toContain('--check')
  for (const step of commands) expect(step.env?.PACKAGE_VERSION).toBe('${{ steps.settings.outputs.version }}')
  const install = job.steps.findIndex(step => step.run?.startsWith('pnpm install'))
  const cache = job.steps.slice(0, install).find(step => step.env?.CACHE_ROOT)
  expect(cache?.env?.CACHE_ROOT).toBe('${{ runner.tool_cache }}/dsh-desktop-package-cache')
  expect(cache?.run).toContain('PNPM_CONFIG_STORE_DIR=$CACHE_ROOT/workspace-pnpm-store')
  expect(cache?.run).toContain('DSH_DESKTOP_PACKAGE_CACHE_DIR=$CACHE_ROOT')
  expect(cache?.run).toContain('ELECTRON_BUILDER_CACHE=$CACHE_ROOT/electron-builder')
  expectDesktopArchive(job, 1)
})
