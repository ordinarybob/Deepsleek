/** Installed-product isolation uses resolved package identities and runtime edges. */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { EXPERIMENTAL_PACKAGE_NAME_EXCEPTIONS } from '../experimental-package-policy.ts'
import { verifyInstalledProductIsolation } from './installed-product-isolation.ts'

const roots: string[] = []
const experimental = '@deepseek-ai/dsh-experimental-example'

function fixture(): string {
  const root = mkdtempSync(join(tmpdir(), 'dsh-installed-isolation-'))
  roots.push(root)
  return root
}

function writePackage(root: string, key: string, manifest: Record<string, unknown>): string {
  const directory = join(root, 'node_modules', key)
  mkdirSync(directory, { recursive: true })
  writeFileSync(join(directory, 'package.json'), `${JSON.stringify({ name: key, ...manifest })}\n`)
  return directory
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('installed service isolation', () => {
  const retired = '@deepseek-ai/dsh-remote-config'
  const otel = '@deepseek-ai/dsh-otel'
  const session = '@deepseek-ai/dsh-session-telemetry'

  it('allows protocol libraries and standalone telemetry packages outside the product graph', () => {
    const root = fixture()
    const entry = writePackage(root, '@deepseek-ai/dsh', {
      dependencies: { '@deepseek-ai/dsh-deepseek-auth': '1', '@earendil-works/pi-telemetry': '1' },
      devDependencies: { [otel]: '1' },
    })
    for (const name of ['@deepseek-ai/dsh-deepseek-auth', '@earendil-works/pi-telemetry', otel, session]) {
      writePackage(root, name, {})
    }
    expect(verifyInstalledProductIsolation(entry)).toBe(3)
  })

  it.each(['dependencies', 'optionalDependencies', 'peerDependencies'])('refuses excluded %s through a runtime package', (section) => {
    const root = fixture()
    const entry = writePackage(root, '@deepseek-ai/dsh', { dependencies: { core: '1' } })
    writePackage(root, 'core', { [section]: { [session]: '1' } })
    expect(() => verifyInstalledProductIsolation(entry)).toThrow(`excluded service: @deepseek-ai/dsh -> core -> ${session}`)
  })

  it.each([
    retired,
    '@deepseek-ai/dsh-api-account-controller',
    '@deepseek-ai/dsh-client-ui-deepseek-model-label-1017',
    '@deepseek-ai/dsh-deepseek-account-platform',
  ])('rejects a versioned npm alias for %s even when the optional package is absent', (service) => {
    const root = fixture()
    const entry = writePackage(root, '@deepseek-ai/dsh', { optionalDependencies: { alias: `npm:${service}@^1` } })
    expect(() => verifyInstalledProductIsolation(entry)).toThrow(`alias (npm:${service}@^1)`)
  })

  it('checks the installed identity behind a nested alias in a switched-off bundle', () => {
    const root = fixture()
    const entry = writePackage(root, '@deepseek-ai/dsh', { dependencies: { [experimental]: '1' } })
    const bundle = writePackage(root, experimental, { dependencies: { alias: 'file:../helper' } })
    writePackage(root, 'alias', {})
    writePackage(bundle, 'alias', { name: otel })
    expect(() => verifyInstalledProductIsolation(entry, [experimental])).toThrow(`${experimental} -> ${otel}`)
  })

  it('checks the advertised alias of a shipped bundle before granting the experimental exemption', () => {
    const root = fixture()
    const entry = writePackage(root, '@deepseek-ai/dsh', { dependencies: { [experimental]: `npm:${retired}@1` } })
    writePackage(root, experimental, {})
    expect(() => verifyInstalledProductIsolation(entry, [experimental])).toThrow(`${experimental} (npm:${retired}@1)`)
  })

  it('checks a shared package again when a default dependency also reaches it', () => {
    const root = fixture()
    const entry = writePackage(root, '@deepseek-ai/dsh', { dependencies: { [experimental]: '1', core: '1' } })
    for (const name of [experimental, 'core']) writePackage(root, name, { dependencies: { shared: '1' } })
    writePackage(root, 'shared', { dependencies: { [experimental]: '1' } })
    expect(() => verifyInstalledProductIsolation(entry, [experimental])).toThrow(`core -> shared -> ${experimental}`)
  })
})

describe.each([experimental, ...Object.values(EXPERIMENTAL_PACKAGE_NAME_EXCEPTIONS)])('installed default-product isolation: %s', (experimental) => {
  it('ignores development dependencies and unrelated installed experimental packages', () => {
    const root = fixture()
    const entry = writePackage(root, '@deepseek-ai/dsh', {
      dependencies: { core: '1.0.0' },
      devDependencies: { [experimental]: '1.0.0' },
    })
    writePackage(root, 'core', { peerDependencies: { '@deepseek-ai/dsh': '1.0.0' } })
    writePackage(root, experimental, {})

    expect(verifyInstalledProductIsolation(entry)).toBe(2)
  })

  it.each(['dependencies', 'optionalDependencies', 'peerDependencies'])(
    'rejects a transitive experimental %s',
    (section) => {
      const root = fixture()
      const entry = writePackage(root, '@deepseek-ai/dsh', { dependencies: { thirdParty: '1.0.0' } })
      writePackage(root, 'thirdParty', { [section]: { [experimental]: '1.0.0' } })

      expect(() => verifyInstalledProductIsolation(entry)).toThrow(
        `@deepseek-ai/dsh -> thirdParty -> ${experimental}`,
      )
    },
  )

  it('skips the entry package\'s optional bundles, which must be installed, and still rejects other experimental edges', () => {
    const root = fixture()
    const entry = writePackage(root, '@deepseek-ai/dsh', { dependencies: { core: '1.0.0', [experimental]: '1.0.0' } })
    writePackage(root, 'core', {})
    writePackage(root, experimental, { dependencies: { '@deepseek-ai/dsh-experimental-inner': '1.0.0' } })
    expect(verifyInstalledProductIsolation(entry, [experimental])).toBe(2)

    writePackage(root, 'core', { dependencies: { [experimental]: '1.0.0' } })
    expect(() => verifyInstalledProductIsolation(entry, [experimental])).toThrow(`core -> ${experimental}`)

    const missing = writePackage(root, '@deepseek-ai/dsh-missing', { dependencies: { absent: '1.0.0' } })
    expect(() => verifyInstalledProductIsolation(missing, ['absent'])).toThrow('optional bundle is missing: @deepseek-ai/dsh-missing -> absent')
  })

  it('rejects experimental identities hidden behind an installed alias', () => {
    const root = fixture()
    const entry = writePackage(root, '@deepseek-ai/dsh', { dependencies: { safeName: 'file:../prototype' } })
    writePackage(root, 'safeName', { name: experimental })

    expect(() => verifyInstalledProductIsolation(entry)).toThrow(experimental)
  })

  it('rejects experimental npm aliases even when an optional package is omitted', () => {
    const root = fixture()
    const entry = writePackage(root, '@deepseek-ai/dsh', {
      optionalDependencies: { safeName: `npm:${experimental}@1.0.0` },
    })

    expect(() => verifyInstalledProductIsolation(entry)).toThrow(experimental)
  })

  it('follows nested installations rather than an unrelated hoisted package', () => {
    const root = fixture()
    const entry = writePackage(root, '@deepseek-ai/dsh', { dependencies: { core: '1.0.0' } })
    writePackage(root, 'core', {})
    writePackage(entry, 'core', { dependencies: { [experimental]: '1.0.0' } })

    expect(() => verifyInstalledProductIsolation(entry)).toThrow(experimental)
  })

  it('permits missing optional packages and optional peers but rejects missing dependencies', () => {
    const root = fixture()
    const entry = writePackage(root, '@deepseek-ai/dsh', {
      dependencies: { optional: '1.0.0' },
      optionalDependencies: { optional: '1.0.0' },
      peerDependencies: { peer: '1.0.0' },
      peerDependenciesMeta: { peer: { optional: true } },
    })
    expect(verifyInstalledProductIsolation(entry)).toBe(1)
    writePackage(root, '@deepseek-ai/dsh', { dependencies: { missing: '1.0.0' } })
    expect(() => verifyInstalledProductIsolation(entry)).toThrow('dependency is missing')
  })
})
