/** Supply a local app ID on runners without an administrator-provided preset. */
import { appendFile, mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const { DSH_PACKAGING_CONFIG_DIR, DSH_PACKAGING_PRESET, GITHUB_ENV, PACKAGE_SIGNING, RUNNER_TEMP } = process.env
if (!DSH_PACKAGING_CONFIG_DIR) {
  if (PACKAGE_SIGNING === 'signed') throw new Error('Signed builds require a configured signing runner')
  if (!RUNNER_TEMP || !GITHUB_ENV || !['test', 'production'].includes(DSH_PACKAGING_PRESET)) {
    throw new Error('Desktop packaging requires a GitHub runner and a known preset')
  }
  const root = await mkdtemp(join(RUNNER_TEMP, 'desktop-package-'))
  const config = join(root, 'config')
  await mkdir(join(config, 'presets'), { recursive: true })
  await writeFile(join(config, 'presets', `${DSH_PACKAGING_PRESET}.env`), 'DSH_DESKTOP_APP_ID=com.deepseek.harness\n')
  await appendFile(GITHUB_ENV, `DSH_PACKAGING_CONFIG_DIR=${config}\n`)
}
