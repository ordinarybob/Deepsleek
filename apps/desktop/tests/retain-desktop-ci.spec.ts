import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { unzipSync } from 'fflate'
import { afterEach, expect, it } from 'vitest'
import { desktopTargetPlatform } from '../scripts/desktop-build-paths.mjs'
import { desktopReleasesRoot, retainDesktopCi } from '../scripts/retain-desktop-ci.ts'
import { verifyRetainedDesktopRelease } from '../scripts/desktop-release-store.ts'
import { verifyDesktopArchive } from '../scripts/archive-desktop-ci.ts'

const roots: string[] = []
afterEach(async () => { await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))) })

async function retainedFixture(target: 'linux-x64' | 'win-x64' | 'win-arm64' | 'mac-x64' | 'mac-arm64', qualification: 'appimage' | 'unsigned' | 'signed' | 'notarized' | 'unnotarized') {
  const { platform, arch } = desktopTargetPlatform(target)
  const root = await mkdtemp(join(tmpdir(), 'retain-ci-'))
  roots.push(root)
  const appRoot = join(root, 'checkout')
  const config = join(root, 'packaging')
  const debug = qualification === 'unsigned' || qualification === 'unnotarized'
  const artifacts = join(appRoot, '.desktop-build', 'targets', target, debug ? `${qualification}-artifacts` : 'artifacts')
  await mkdir(artifacts, { recursive: true })
  await mkdir(join(config, 'presets'), { recursive: true })
  await writeFile(join(appRoot, 'package.json'), '{"version":"1.0.0"}')
  await writeFile(join(config, 'presets/test.env'), 'DSH_DESKTOP_APP_ID=com.example.desktop\n')
  const base = `deepsleek-1.0.0-${target}${debug ? '-' + qualification : ''}`
  let names: string[]
  if (target === 'linux-x64') names = ['deepsleek-1.0.0-linux-x86_64.AppImage']
  else if (target.startsWith('win-')) names = [base + '.exe']
  else names = qualification === 'unsigned' ? [base + '.dmg'] : [base + '.dmg', base + '.zip']
  await Promise.all(names.map(name => writeFile(join(artifacts, name), `fixture ${name}`)))
  const env = {
    DSH_DESKTOP_RELEASES_DIR: '', DSH_PACKAGING_CONFIG_DIR: config, DSH_PACKAGING_PRESET: 'test', DSH_DESKTOP_TARGET_PLATFORM: platform,
    DSH_DESKTOP_TARGET_ARCH: arch, PACKAGE_SOURCE_REF: 'main', PACKAGE_SOURCE_SHA: 'b'.repeat(40), PACKAGE_VERSION: '1.0.0',
    PACKAGE_SIGNING: qualification === 'unsigned' ? 'unsigned' : 'signed', PACKAGE_SKIP_NOTARIZATION: qualification === 'unnotarized' ? 'true' : 'false', GITHUB_RUN_ID: '123', GITHUB_RUN_ATTEMPT: '2',
    GITHUB_STEP_SUMMARY: join(root, 'summary.md'),
    GITHUB_REPOSITORY: 'owner/repository', GITHUB_SHA: 'b'.repeat(40), RUNNER_NAME: 'dedicated',
  }
  const directory = await retainDesktopCi(env, appRoot)
  const archiveEnv = { ...env, GITHUB_RUN_ATTEMPT: '3', DESKTOP_RETAINED_DIRECTORY: directory,
    DESKTOP_PACKAGE_ATTEMPT: '2', DESKTOP_PACKAGE_RUNNER: env.RUNNER_NAME }
  return { root, names, env, directory, archiveEnv }
}

const archiveScript = join(import.meta.dirname, '../scripts/archive-desktop-ci.ts')

it.runIf(process.platform === 'darwin' || process.platform === 'win32')('stores installer bytes with local DOS and absolute Unix modification times', async () => {
  const { root, directory, archiveEnv, names } = await retainedFixture('win-x64', 'signed')
  const timestamp = Date.UTC(2026, 9, 23, 8, 2, 43) / 1000
  await utimes(join(directory, 'manifest.json'), timestamp, timestamp)
  const output = join(root, 'archive-output')
  execFileSync(process.execPath, ['--import', 'tsx', archiveScript], {
    env: { ...process.env, ...archiveEnv, TZ: 'TST-3', DESKTOP_ARCHIVE_NAME: 'fixture.zip', GITHUB_OUTPUT: output, RUNNER_TEMP: root },
  })
  const path = (await readFile(output, 'utf8')).trim().slice('path='.length)
  const bytes = await readFile(path)
  const entries = unzipSync(bytes)
  expect(Object.keys(entries)).toEqual(['manifest.json', ...names])
  for (const [name, content] of Object.entries(entries)) expect(Buffer.from(content)).toEqual(await readFile(join(directory, name)))
  // UTC+3 is 11:02:43 on every test host.
  const directoryOffset = bytes.readUInt32LE(bytes.length - 22 + 16)
  expect(bytes.readUInt32LE(directoryOffset)).toBe(0x02014b50)
  const nameLength = bytes.readUInt16LE(directoryOffset + 28)
  expect(bytes.subarray(directoryOffset + 46, directoryOffset + 46 + nameLength).toString('utf8')).toBe('manifest.json')
  expect(bytes.readUInt16LE(directoryOffset + 10)).toBe(0)
  const dosTime = bytes.readUInt16LE(directoryOffset + 12)
  expect([dosTime >>> 11, (dosTime >>> 5) & 63, (dosTime & 31) * 2]).toEqual([11, 2, 42])
  const start = directoryOffset + 46 + nameLength
  const end = start + bytes.readUInt16LE(directoryOffset + 30)
  let unixTime: number | undefined
  for (let offset = start; offset < end; offset += 4 + bytes.readUInt16LE(offset + 2)) {
    if (bytes.readUInt16LE(offset) === 0x5455 && (bytes[offset + 4]! & 1)) unixTime = bytes.readUInt32LE(offset + 5)
  }
  expect(unixTime).toBe(timestamp)
})

it.runIf(process.platform === 'darwin' || process.platform === 'win32')('reports a ZIP creation failure without emitting an upload path', async () => {
  const { root, archiveEnv } = await retainedFixture('win-x64', 'signed')
  const output = join(root, 'archive-output')
  const result = spawnSync(process.execPath, ['--import', 'tsx', archiveScript], { encoding: 'utf8',
    env: { ...process.env, ...archiveEnv, RUNNER_TEMP: root, GITHUB_OUTPUT: output, DESKTOP_ARCHIVE_NAME: 'a'.repeat(256) + '.zip' } })
  expect(result.status).toBe(1)
  expect(result.stderr).toContain('desktop archival: ZIP creation failed')
  await expect(readFile(output)).rejects.toMatchObject({ code: 'ENOENT' })
})

it.each(['../escape.zip', '-option.zip', 'missing-extension', 'missing-output'])('rejects invalid archive settings %s without emitting an upload path', async (name) => {
  const { root, archiveEnv } = await retainedFixture('win-x64', 'signed')
  const output = join(root, 'archive-output')
  const result = spawnSync(process.execPath, ['--import', 'tsx', archiveScript], { encoding: 'utf8',
    env: { ...process.env, ...archiveEnv, RUNNER_TEMP: root, GITHUB_OUTPUT: name === 'missing-output' ? '' : output,
      DESKTOP_ARCHIVE_NAME: name === 'missing-output' ? 'fixture.zip' : name, RUNNER_NAME: 'wrong-machine' } })
  expect(result.status).toBe(1)
  expect(result.stderr).toContain('desktop archival: invalid ZIP output settings')
  await expect(readFile(output)).rejects.toMatchObject({ code: 'ENOENT' })
})

it.each([
  ['linux-x64', 'appimage'], ['mac-arm64', 'unsigned'], ['mac-x64', 'unsigned'],
  ['mac-arm64', 'notarized'], ['mac-x64', 'notarized'], ['mac-x64', 'unnotarized'], ['win-x64', 'signed'], ['win-arm64', 'signed'], ['mac-arm64', 'unnotarized'], ['win-x64', 'unsigned'],
] as const)('retains the complete %s %s release without signing or upload credentials', async (target, qualification) => {
  const { names, env, archiveEnv } = await retainedFixture(target, qualification)
  await verifyDesktopArchive(archiveEnv)
  await expect(verifyDesktopArchive({ ...archiveEnv, RUNNER_NAME: 'other' })).rejects.toThrow('wrong original machine')
  await expect(verifyDesktopArchive({ ...archiveEnv, DESKTOP_PACKAGE_ATTEMPT: '3' })).rejects.toThrow('original build')
  const manifest = await verifyRetainedDesktopRelease(desktopReleasesRoot(env), '123', '2')
  expect(manifest.files.map(file => file.name)).toEqual(names)
  expect(manifest.source).toMatchObject({ target, qualification })
  expect(manifest.source.publishRequested).toBeUndefined()
  expect(manifest.source).not.toHaveProperty('channel')
  expect(manifest.source).not.toHaveProperty('testReleaseId')
  expect(await readFile(env.GITHUB_STEP_SUMMARY, 'utf8')).toBe(`\nRetained package: 123/2 (${qualification})\n`)
})

it.runIf(process.platform === 'darwin' || process.platform === 'win32').each([
  ['mac-arm64', 'notarized'], ['mac-x64', 'notarized'], ['mac-arm64', 'unnotarized'], ['mac-x64', 'unnotarized'],
] as const)('splits %s %s installers without changing the retained packages', async (target, qualification) => {
  const { root, directory, archiveEnv, names, env } = await retainedFixture(target, qualification)
  const original = await verifyRetainedDesktopRelease(desktopReleasesRoot(env), '123', '2')
  const base = `macos-${target.slice(4)}-${qualification === 'notarized' ? 'signed' : 'unnotarized-debug'}-1.0.0-123-2`
  for (const attempt of ['3', '4']) {
    const output = join(root, `archive-output-${attempt}`)
    execFileSync(process.execPath, ['--import', 'tsx', archiveScript, '--split-macos'], {
      env: { ...process.env, ...archiveEnv, GITHUB_RUN_ATTEMPT: attempt,
        DESKTOP_ARCHIVE_NAME: `${base}.zip`, GITHUB_OUTPUT: output, RUNNER_TEMP: root },
    })
    const outputs = Object.fromEntries((await readFile(output, 'utf8')).trim().split('\n').map((line) => {
      const separator = line.indexOf('=')
      return [line.slice(0, separator), line.slice(separator + 1)]
    }))
    expect(outputs['dmg-name']).toBe(`${base}.dmg`)
    expect(outputs['app-name']).toBe(`${base}-app.zip`)
    expect(outputs['metadata-name']).toBe(`${base}-metadata.zip`)
    for (const [kind, extension] of [['dmg', '.dmg'], ['app', '.zip']]) {
      const name = names.find(file => file.endsWith(extension!))!
      expect(await readFile(outputs[`${kind}-path`]!)).toEqual(await readFile(join(directory, name)))
    }
    const metadata = unzipSync(await readFile(outputs['metadata-path']!))
    expect(Object.keys(metadata)).toEqual(['manifest.json', ...names.filter(name => !/\.(?:dmg|zip)$/u.test(name))])
    for (const [name, bytes] of Object.entries(metadata)) expect(Buffer.from(bytes)).toEqual(await readFile(join(directory, name)))
    expect(await verifyRetainedDesktopRelease(desktopReleasesRoot(env), '123', '2')).toEqual(original)
  }
})

it.each([
  ['wrong-runner', 'wrong original machine'],
  ['corrupted-installer', 'changed file'],
  ['windows', 'one DMG and one ZIP'],
] as const)('emits no split upload paths for %s', async (failure, message) => {
  const { root, directory, names, archiveEnv } = await retainedFixture(failure === 'windows' ? 'win-x64' : 'mac-arm64', failure === 'windows' ? 'signed' : 'notarized')
  if (failure === 'corrupted-installer') await writeFile(join(directory, names[0]!), 'corrupted')
  const output = join(root, 'archive-output')
  const result = spawnSync(process.execPath, ['--import', 'tsx', archiveScript, '--split-macos'], { encoding: 'utf8',
    env: { ...process.env, ...archiveEnv, RUNNER_NAME: failure === 'wrong-runner' ? 'other' : archiveEnv.RUNNER_NAME,
      DESKTOP_ARCHIVE_NAME: 'fixture.zip', GITHUB_OUTPUT: output, RUNNER_TEMP: root } })
  expect(result.error).toBeUndefined()
  expect(result.signal).toBeNull()
  expect(result.status).toBe(1)
  expect(result.stderr).toContain(message)
  await expect(readFile(output)).rejects.toMatchObject({ code: 'ENOENT' })
})

it('rejects unsupported archive arguments without emitting upload paths', async () => {
  const { root, archiveEnv } = await retainedFixture('mac-arm64', 'notarized')
  const output = join(root, 'archive-output')
  const result = spawnSync(process.execPath, ['--import', 'tsx', archiveScript, '--unknown'], { encoding: 'utf8',
    env: { ...process.env, ...archiveEnv, DESKTOP_ARCHIVE_NAME: 'fixture.zip', GITHUB_OUTPUT: output, RUNNER_TEMP: root } })
  expect(result.error).toBeUndefined()
  expect(result.signal).toBeNull()
  expect(result.status).toBe(1)
  expect(result.stderr).toContain('desktop archival: usage: archive-desktop-ci.ts [--split-macos]')
  await expect(readFile(output)).rejects.toMatchObject({ code: 'ENOENT' })
})
