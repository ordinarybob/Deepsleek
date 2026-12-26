/**
 * Unified skill root discovery for both the local host and non-local execution hosts.
 *
 * {@link scanSkillRoots} is self-contained so it runs directly on the local host (over
 * `ctx.fs` or a local `fileOperations` adapter) and inside an execution host daemon
 * through `ctx.execHosts.define()`, collapsing `.git` root discovery, scanning
 * `.dsh/skills` and `.agents/skills`, and bounded skill file reading into one RPC.
 *
 * @module @deepseek-ai/dsh-skill-filesystem/discover
 */

import type * as nodePath from 'node:path'
import type { FileSystem, FsDirEntry } from '@deepseek-ai/dsh-fs'
import { z } from 'zod'

/** Skill sources produced by filesystem root discovery. */
export type FileSystemSkillSource = 'project-dsh' | 'project-agents' | 'custom' | 'user-dsh' | 'user-agents' | 'bundled'

/** Filesystem operations required by {@link scanSkillRoots}; satisfied by `ctx.fs` and `ExecHostContext.files`. */
export type SkillDiscoveryFiles = Pick<FileSystem, 'resolve' | 'processPath' | 'stat' | 'listDir' | 'readText'>

/** One explicit skill root to scan. */
export interface SkillDiscoveryRootSpec {
  /** Skill source label for candidates discovered in this root. */
  readonly source: FileSystemSkillSource
  /** Directory path to scan. */
  readonly path: string
  /** Whether to skip the `.system` child entry (used by `user-dsh`). */
  readonly skipSystem?: boolean | undefined
}

/** Request passed to {@link scanSkillRoots}. */
export interface SkillDiscoveryRequest {
  /** Working directory from which to locate `.git` and scan `.dsh/skills` and `.agents/skills`. */
  readonly projectCwd?: string | undefined
  /** Explicit roots to scan (appended after project roots when `projectCwd` is also set). */
  readonly roots?: readonly SkillDiscoveryRootSpec[] | undefined
  /** When true, only resolve root paths without listing or reading files. */
  readonly resolveOnly?: boolean | undefined
}

/** Minimal execution host required by {@link scanSkillRoots}; satisfied directly by `ExecHostContext`. */
export interface SkillDiscoveryHost {
  /** `FileSystem`-aligned file operations on the target host. */
  readonly files: SkillDiscoveryFiles
  /** Local listings can isolate a denied child when the filesystem maps the same directory. */
  readonly listLocalNames?: (path: string) => Promise<string[] | undefined>
  /** Path utilities for the target platform. */
  readonly path: typeof nodePath
  /** Base working directory for resolving relative `projectCwd`. */
  readonly cwd: string
  /** Optional abort signal cancelling discovery. */
  readonly signal?: AbortSignal | undefined
  /** Optional message-size limit; when present, bounds total returned UTF-16 units. */
  readonly limits?: { readonly maxMessageBytes: number } | undefined
}

/** One discovered skill file or per-file read warning from a scanned skill root. */
export type SkillDiscoveryEntry =
  | {
    readonly kind: 'file'
    readonly locatorPath: string
    readonly directory: string
    readonly resolvedPath: string
    readonly content: string
  }
  | {
    readonly kind: 'warning'
    readonly locatorPath: string
    readonly message: string
  }

/** Outcome of scanning one skill root. */
export interface SkillDiscoveryRootResult {
  /** Skill source for this root. */
  readonly source: FileSystemSkillSource
  /** Directory path of this root. */
  readonly path: string
  /** Error message when scanning this root failed; absent on success. */
  readonly error?: string | undefined
  /** Discovered skill files and per-file warnings from this root. */
  readonly entries: readonly SkillDiscoveryEntry[]
}

/** Result returned by {@link scanSkillRoots}. */
export interface SkillDiscoveryResult {
  /** Outcomes for each scanned root in request order. */
  readonly roots: readonly SkillDiscoveryRootResult[]
}

const skillDiscoveryEntrySchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('file'),
    locatorPath: z.string(),
    directory: z.string(),
    resolvedPath: z.string(),
    content: z.string(),
  }),
  z.object({
    kind: z.literal('warning'),
    locatorPath: z.string(),
    message: z.string(),
  }),
])

const skillDiscoveryRootResultSchema = z.object({
  source: z.enum(['project-dsh', 'project-agents', 'custom', 'user-dsh', 'user-agents', 'bundled']),
  path: z.string(),
  error: z.string().optional(),
  entries: z.array(skillDiscoveryEntrySchema),
})

/** Validation schema for {@link SkillDiscoveryResult}. */
export const skillDiscoveryResultSchema: z.ZodType<SkillDiscoveryResult> = z.object({
  roots: z.array(skillDiscoveryRootResultSchema),
})

/**
 * Resolve optional project roots from `.git` and scan skill roots in one pass.
 *
 * Sent as source text via `ctx.execHosts.define()`, so this function references only its parameters and
 * JavaScript globals.
 *
 * @param request - project working directory and/or explicit skill roots to scan.
 * @param host - execution host providing `files`, `path`, `cwd`, optional `signal`, and optional `limits`.
 * @returns per-root file contents, warnings, or errors.
 */
export async function scanSkillRoots(
  request: SkillDiscoveryRequest,
  host: SkillDiscoveryHost,
): Promise<SkillDiscoveryResult> {
  const ENTRY_OVERHEAD_UNITS = 128
  const maxUnits = host.limits === undefined ? undefined : Math.max(0, Math.floor((host.limits.maxMessageBytes - 4096) / 2))
  const resolveOptions = host.signal === undefined ? undefined : { signal: host.signal }
  let usedUnits = 0

  const codeOf = (error: unknown): unknown =>
    typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined

  const isAbsent = (error: unknown): boolean => {
    const code = codeOf(error)
    return code === 'ENOENT' || code === 'ENOTDIR' || code === 'FS_NOT_FOUND' || code === 'FS_NOT_DIRECTORY'
  }

  const isDenied = (error: unknown): boolean => {
    const code = codeOf(error)
    return code === 'EACCES' || code === 'EPERM' || code === 'FS_PERMISSION_DENIED'
  }

  const messageOf = (error: unknown): string => {
    if (typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string') {
      return error.message
    }
    return String(error)
  }

  const hasGitMarker = async (dir: string): Promise<boolean> => {
    const marker = host.path.join(dir, '.git')
    let target
    try {
      target = await host.files.resolve(marker, resolveOptions)
    } catch (_unresolvable) {
      // A backend may reject or hide this candidate; continue walking upward.
      return false
    }
    try {
      return await host.files.stat(target, host.signal) !== undefined
    } catch (_unstatable) {
      // Missing or inaccessible .git candidate; continue walking upward.
      return false
    }
  }

  const specs: SkillDiscoveryRootSpec[] = []
  if (request.projectCwd !== undefined) {
    const start = host.path.resolve(host.cwd, request.projectCwd)
    let projectRoot = start
    let current = start
    while (true) {
      host.signal?.throwIfAborted()
      if (await hasGitMarker(current)) {
        projectRoot = current
        break
      }
      const parent = host.path.dirname(current)
      if (parent === current) break
      current = parent
    }
    host.signal?.throwIfAborted()
    specs.push(
      { source: 'project-dsh', path: host.path.join(projectRoot, '.dsh', 'skills') },
      { source: 'project-agents', path: host.path.join(projectRoot, '.agents', 'skills') },
    )
  }
  if (request.roots !== undefined) {
    specs.push(...request.roots)
  }

  if (request.resolveOnly === true) {
    return { roots: specs.map(spec => ({ source: spec.source, path: spec.path, entries: [] })) }
  }

  const roots: SkillDiscoveryRootResult[] = []

  for (const spec of specs) {
    host.signal?.throwIfAborted()
    const entries: SkillDiscoveryEntry[] = []
    const rootStartUnits = usedUnits
    let rootError: string | undefined
    const admitEntry = (entry: SkillDiscoveryEntry, entryUnits: number): boolean => {
      if (maxUnits !== undefined) {
        if (usedUnits + entryUnits > maxUnits) {
          rootError = `cannot read "${entry.locatorPath}": skill discovery response exceeds the ${maxUnits}-unit limit`
          return false
        }
        usedUnits += entryUnits
      }
      entries.push(entry)
      return true
    }

    const warn = (locatorPath: string, message: string): boolean =>
      admitEntry({ kind: 'warning', locatorPath, message }, locatorPath.length + message.length + ENTRY_OVERHEAD_UNITS)

    const listRoot = async (): Promise<FsDirEntry[]> => {
      const rootTarget = await host.files.resolve(spec.path, resolveOptions)
      try {
        return await host.files.listDir(rootTarget, host.signal)
      } catch (error) {
        host.signal?.throwIfAborted()
        const listNames = host.listLocalNames
        if (!isDenied(error) || listNames === undefined) throw error
        // listDir also stats each child. Retry only a local directory with a known
        // host mapping, leaving all resolution and reads with the same provider.
        const names = await listNames(spec.path)
        if (names === undefined) throw error
        const listed: FsDirEntry[] = []
        for (const name of names) {
          host.signal?.throwIfAborted()
          const path = host.path.join(spec.path, name)
          try {
            const target = await host.files.resolve(path, resolveOptions)
            const info = await host.files.stat(target, host.signal)
            if (info !== undefined) listed.push({ name, target, type: info.type })
          } catch (childError) {
            host.signal?.throwIfAborted()
            if (isAbsent(childError)) continue
            if (!isDenied(childError)) throw childError
            if (!warn(path, `permission denied: ${messageOf(childError)}`)) break
          }
        }
        return listed
      }
    }

    try {
      let listed: FsDirEntry[]
      try {
        listed = await listRoot()
      } catch (error) {
        host.signal?.throwIfAborted()
        if (isDenied(error) && host.listLocalNames !== undefined) {
          warn(spec.path, `permission denied: ${messageOf(error)}`)
        } else if (!isAbsent(error)) {
          throw error
        }
        listed = []
      }

      const sorted = [...listed].sort((a, b) => a.name.localeCompare(b.name))

      for (const entry of sorted) {
        host.signal?.throwIfAborted()
        if (spec.skipSystem === true && entry.name === '.system') continue
        let locator: { path: string; directory: string } | undefined
        if (entry.type === 'directory') {
          locator = { path: host.path.join(entry.target.displayPath, 'SKILL.md'), directory: entry.target.displayPath }
        } else if (entry.type === 'file' && entry.name.endsWith('.md')) {
          locator = { path: entry.target.displayPath, directory: spec.path }
        }
        if (locator === undefined) continue
        const { path: locatorPath, directory } = locator

        try {
          const target = await host.files.resolve(locatorPath, resolveOptions)
          host.signal?.throwIfAborted()
          const info = await host.files.stat(target, host.signal)
          if (info === undefined || info.type !== 'file') continue
          if (maxUnits !== undefined && info.size !== undefined) {
            const remainingUnits = Math.max(0, maxUnits - usedUnits)
            if (info.size > remainingUnits) {
              rootError = `cannot read "${locatorPath}": ${info.size} bytes exceeds the ${remainingUnits}-byte limit`
              break
            }
          }
          const resolvedPath = host.files.processPath(target)
          const content = await host.files.readText(target, host.signal)
          host.signal?.throwIfAborted()
          const fileUnits = locatorPath.length + directory.length + resolvedPath.length + content.length + ENTRY_OVERHEAD_UNITS
          if (!admitEntry({ kind: 'file', locatorPath, directory, resolvedPath, content }, fileUnits)) break
        } catch (error) {
          host.signal?.throwIfAborted()
          if (isAbsent(error)) continue
          if (isDenied(error)) {
            if (!warn(locatorPath, `permission denied: ${messageOf(error)}`)) break
          } else if (codeOf(error) === 'FS_NOT_TEXT') {
            if (!warn(locatorPath, `failed to read text file at ${locatorPath}: ${messageOf(error)}`)) break
          } else {
            throw error
          }
        }
      }

      if (rootError !== undefined) {
        usedUnits = rootStartUnits
        roots.push({ source: spec.source, path: spec.path, error: rootError, entries: [] })
      } else {
        roots.push({ source: spec.source, path: spec.path, entries })
      }
    } catch (error) {
      host.signal?.throwIfAborted()
      usedUnits = rootStartUnits
      roots.push({ source: spec.source, path: spec.path, error: messageOf(error), entries: [] })
    }
  }

  return { roots }
}
