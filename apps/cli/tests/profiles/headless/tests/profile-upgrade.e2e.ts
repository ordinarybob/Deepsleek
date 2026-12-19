/** Upgrade an existing Deepsleek headless profile through the public CLI, then reopen it. */
import { mkdir, mkdtemp, readFile, rm, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runLoaderSmoke } from '@deepseek-ai/dsh-loader-smoke'
import { startMockLlmServer } from '@deepseek-ai/dsh-llm-mock-server'
import { expect, it, onTestFinished } from 'vitest'

const binScript = fileURLToPath(new URL('../../../../src/bin.ts', import.meta.url))
const tsconfigPath = fileURLToPath(new URL('../../../../../../tsconfig.json', import.meta.url))
const processTimeoutMs = 60_000

it('keeps the selected plugins, endpoint and credential reference when Agent Teams moves into the base bundle', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'dsh-headless-upgrade-'))
  onTestFinished(() => rm(cwd, { recursive: true, force: true }))
  const apiKey = 'headless-upgrade-mock'
  const server = await startMockLlmServer({ sequence: ['success'], repeatLast: true, apiKey })
  onTestFinished(() => server.close())

  const home = join(cwd, '.dsh')
  const dir = join(home, 'profiles', 'headless')
  const local = 'profile-upgrade-fixture'
  const bundle = join(dir, 'node_modules', local)
  await mkdir(bundle, { recursive: true })
  await writeFile(join(bundle, 'package.json'), JSON.stringify({
    name: local, version: '1.0.0', type: 'module',
    peerDependencies: { '@deepseek-ai/dsh': '>=0.2.1-rc.3 <1' },
    dsh: { bundle: { patch: './cordis.patch.yml' } },
  }))
  await writeFile(join(bundle, 'cordis.patch.yml'), '- insert:\n    - id: probe\n      name: ./index.mjs\n      config: { label: bundle }\n')
  await writeFile(join(bundle, 'index.mjs'), [
    "import { writeFileSync } from 'node:fs'",
    "import { join } from 'node:path'",
    "export function apply(ctx, config) { writeFileSync(join(process.env.DSH_HOME, 'probe'), config.label) }",
  ].join('\n'))

  // The 0.2.1 fork offered Agent Teams as an optional layer above the headless template.
  const base = ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-headless']
  const optional = ['@deepseek-ai/dsh-experimental-auto-review', local]
  const bundles = [...base, '@deepseek-ai/dsh-experimental-agent-team-profile', ...optional]
  const manifest = { name: 'dsh-profile-headless', private: true, dependencies: { [local]: '1.0.0' } }
  const manifestPath = join(dir, 'package.json')
  await writeFile(manifestPath, JSON.stringify({ ...manifest, dsh: { profile: { bundles } } }))
  const patchPath = join(dir, 'cordis.patch.yml')
  const patch = JSON.stringify([
    { id: 'llm-deepseek', config: { apiKeyEnv: 'UPGRADE_MODEL_KEY', baseURL: server.baseURL } },
    { id: 'probe', config: { label: 'profile' } },
  ]) + '\n'
  await writeFile(patchPath, patch)

  for (const phase of ['upgrade', 'restart']) {
    const before = server.requests.length
    const result = await runLoaderSmoke({
      label: `headless profile ${phase}`, cwd, binScript, tsconfigPath, processTimeoutMs,
      configPath: '', binArgs: ['--profile', 'headless', 'Reply briefly.'], sourceImport: 'tsx/esm',
      env: { DEEPSEEK_API_KEY: undefined, DEEPSEEK_BASE_URL: undefined, UPGRADE_MODEL_KEY: apiKey },
    })
    expect(result.stdout.trim()).toBe('mock response recovered')
    expect(result.stderr).toBe('')
    const requests = server.requests.slice(before).map(({ path, headers }) => ({ path, apiKey: headers['x-api-key'] }))
    expect(requests).toContainEqual({ path: '/v1/messages', apiKey })
    expect(await readFile(join(home, 'probe'), 'utf8')).toBe('profile')
    await unlink(join(home, 'probe'))
    expect(await readFile(patchPath, 'utf8')).toBe(patch)
    expect(JSON.parse(await readFile(manifestPath, 'utf8'))).toEqual({
      ...manifest, dsh: { profile: { bundles: [...base, ...optional] } },
    })
  }
}, 2 * processTimeoutMs + 15_000)
