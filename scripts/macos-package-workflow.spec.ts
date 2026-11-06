import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import yaml from 'js-yaml'
import { expect, it } from 'vitest'

const workflow = yaml.load(readFileSync(resolve(import.meta.dirname, '../.github/workflows/macos-package.yml'), 'utf8')) as {
  on: Record<string, unknown>
  permissions: Record<string, string>
  concurrency: { group: string; 'cancel-in-progress': boolean }
  jobs: Record<string, {
    'runs-on': string
    steps: Array<{ id?: string; name?: string; if?: string; uses?: string; run?: string; with?: Record<string, unknown> }>
  }>
}

it('confines Mac packaging to manual dispatch on a hosted Apple Silicon runner', () => {
  expect(Object.keys(workflow.on)).toEqual(['workflow_dispatch'])
  expect(workflow.jobs.package).not.toHaveProperty('name')
  expect(workflow.on.workflow_dispatch).not.toHaveProperty('inputs.test_release_id')
  expect(workflow.on.workflow_dispatch).not.toHaveProperty('inputs.update_channel')
  expect(workflow.on.workflow_dispatch).not.toHaveProperty('inputs.publish')
  expect(workflow.permissions).toEqual({ contents: 'read' })
  expect(workflow.concurrency).toEqual({ group: 'macos-desktop-package', 'cancel-in-progress': false })
  expect(workflow.jobs.package!['runs-on']).toBe('macos-latest')
  const steps = workflow.jobs.package!.steps
  expect(steps.find(step => step.id === 'checkout')?.with).toMatchObject({ 'persist-credentials': false, clean: true })
  for (const step of steps) expect(step.run ?? '').not.toContain('${{ inputs.')
  const uploads = steps.filter(step => step.uses?.startsWith('actions/upload-artifact@'))
  expect(uploads).toHaveLength(3)
  expect(uploads[0]?.if).toBe("always() && steps.checkout.outcome == 'success'")
  expect(uploads[1]?.if).toBe("success() && inputs.signing == 'signed'")
  expect(uploads[1]?.with?.path).toBe('${{ steps.retained.outputs.directory }}/*')
  expect(uploads[2]?.if).toBe("success() && inputs.signing == 'unsigned'")
  expect(uploads[2]?.with?.path).toBe('apps/desktop/.desktop-build/targets/mac-arm64/unsigned-artifacts/*')
  expect(steps.find(step => step.id === 'retained')?.if).toBe("inputs.signing == 'signed'")
})

it('defaults to an unsigned build through the unsigned package scripts', () => {
  expect(workflow.on.workflow_dispatch).toMatchObject({ inputs: { signing: { type: 'choice', options: ['signed', 'unsigned'], default: 'unsigned' } } })
  const steps = workflow.jobs.package!.steps
  const settings = steps.find(step => step.id === 'settings')!
  expect(settings.run).toContain('node apps/desktop/scripts/prepare-macos-ci.mjs')
  expect(settings.run).toContain("from './apps/desktop/scripts/desktop-ci-version.mjs'")
  expect(settings.run).toContain('mode=unsigned')
  const packaging = steps.filter(step => step.run?.includes('pnpm run "$script"'))
  expect(packaging).toHaveLength(2)
  for (const step of packaging) {
    expect(step.run).toContain('if [[ "$PACKAGE_SIGNING" = unsigned ]]; then script=package:desktop:mac:arm64:unsigned; fi')
  }
})

it('defaults to notarization and labels the explicit debugging option', () => {
  expect(workflow.on.workflow_dispatch).toMatchObject({ inputs: { skip_notarization: {
    type: 'boolean', default: false,
    description: '跳过公证和 stapling：仅限内部调试，不能用于分发；需要分发请勿勾选',
  } } })
  const steps = workflow.jobs.package!.steps
  expect(steps.filter(step => step.run?.includes('args+=(--skip-notarization)'))).toHaveLength(2)
  expect(steps.find(step => step.name === 'Retain installers for the selected mode')?.with?.name).toContain('${{ steps.settings.outputs.mode }}')
})
