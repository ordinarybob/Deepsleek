import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseEnv } from 'node:util'
import { expect, it } from 'vitest'
import { loadDesktopPackageEnvironment, validateDesktopPackageEnvironment } from '../scripts/desktop-package-environment.mjs'

function prepare(root: string, env: NodeJS.ProcessEnv) {
  return spawnSync(process.execPath, [join(import.meta.dirname, '../scripts/prepare-ci-preset.mjs')], {
    encoding: 'utf8', windowsHide: true,
    env: { ...process.env, DSH_PACKAGING_CONFIG_DIR: undefined, RUNNER_TEMP: root, GITHUB_ENV: join(root, 'env'), ...env },
  })
}

it.each(['test', 'production'])('prepares an unsigned %s preset usable on each hosted platform', async (preset) => {
  const root = await mkdtemp(join(tmpdir(), 'desktop-preset-'))
  try {
    const settings = { PACKAGE_SIGNING: 'unsigned', DSH_PACKAGING_PRESET: preset }
    const result = prepare(root, settings)
    expect(result.status, result.stderr).toBe(0)
    const env = { ...settings, ...parseEnv(await readFile(join(root, 'env'), 'utf8')) }
    for (const platform of ['linux', 'darwin', 'win32'] as const) {
      const resolved = loadDesktopPackageEnvironment(platform, env, root, { unsigned: true })
      expect(resolved.DSH_DESKTOP_APP_ID).toBe('com.deepseek.harness')
      validateDesktopPackageEnvironment(resolved, { platform, arch: 'x64' }, { unsigned: true })
    }
  } finally { await rm(root, { recursive: true, force: true }) }
})

it('preserves existing configuration and refuses unsafe presets or missing signing configuration', async () => {
  const root = await mkdtemp(join(tmpdir(), 'desktop-preset-'))
  try {
    expect(prepare(root, { DSH_PACKAGING_PRESET: '../invalid', PACKAGE_SIGNING: 'unsigned' }).stderr).toContain('known preset')
    expect(prepare(root, { DSH_PACKAGING_PRESET: 'test', PACKAGE_SIGNING: 'signed' }).stderr).toContain('configured signing runner')
    const result = prepare(root, { DSH_PACKAGING_CONFIG_DIR: root, DSH_PACKAGING_PRESET: 'test', PACKAGE_SIGNING: 'signed' })
    expect(result.status, result.stderr).toBe(0)
    await expect(readFile(join(root, 'env'))).rejects.toMatchObject({ code: 'ENOENT' })
  } finally { await rm(root, { recursive: true, force: true }) }
})
