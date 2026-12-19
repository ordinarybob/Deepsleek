/** Shared checks for the handoff between retention and verified artifact uploads. */
import { expect } from 'vitest'

/**
 * Verify archive identity and checks on the build runner, before temporary files are discarded.
 * @param job Parsed package job.
 * @param count Number of installer uploads, excluding diagnostics.
 * @returns Installer upload steps in workflow order.
 */
export function expectDesktopArchive<S extends {
  id?: string
  uses?: string
  run?: string
  env?: Record<string, string>
  with?: Record<string, unknown>
}>(job: { steps: S[] }, count: number): S[] {
  const retain = job.steps.findIndex(step => step.id === 'retained')
  const archive = job.steps.findIndex(step => step.id === 'archive')
  expect(retain).toBeGreaterThan(-1)
  expect(archive).toBeGreaterThan(retain)
  expect(job.steps[retain]?.run).toContain('retain-desktop-ci.ts')
  const step = job.steps[archive]
  expect(step?.run).toContain('archive-desktop-ci.ts')
  expect(step?.env).toMatchObject({
    DESKTOP_RETAINED_DIRECTORY: '${{ steps.retained.outputs.directory }}',
    DESKTOP_PACKAGE_ATTEMPT: '${{ steps.retained.outputs.attempt }}',
    DESKTOP_PACKAGE_RUNNER: '${{ steps.retained.outputs.runner-name }}',
  })
  const name = step?.env?.DESKTOP_ARCHIVE_NAME
  expect(name).toContain('${{ steps.settings.outputs.version }}')
  expect(name).toContain('${{ github.run_id }}-${{ github.run_attempt }}.zip')
  const uploads = job.steps.slice(archive + 1).filter(item => item.uses?.startsWith('actions/upload-artifact@'))
  expect(uploads).toHaveLength(count)
  for (const upload of uploads) {
    expect(upload.with).toMatchObject({ archive: false, overwrite: true, 'if-no-files-found': 'error', 'retention-days': 14 })
  }
  expect(uploads[0]?.with).toMatchObject({ name, path: '${{ steps.archive.outputs.path }}' })
  return uploads
}
