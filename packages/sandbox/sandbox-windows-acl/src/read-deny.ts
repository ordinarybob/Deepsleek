/**
 * Read denials for the confined child: label secret files and directory trees
 * Medium no-read-up (see {@link denyLowIntegrityRead} for why the integrity
 * label, not a DACL entry, is the mechanism). Used three ways: every
 * `AclSandbox.init()` re-labels its `readDeniedPaths`; a secret's own writer
 * labels its replacement before the content lands ({@link denyConfinedRead},
 * which `dsh-credentials-local` passes to `writeFileAtomic`), so an atomic
 * replace never exposes unlabeled content to a child that is already running;
 * and {@link assertReadDeniedPathsDisjoint} rejects entries that would label
 * a working tree.
 * @module @deepseek-ai/dsh-sandbox-windows-acl/read-deny
 */

import { readdirSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { Win32Error } from '@deepseek-ai/dsh-win32-process'

import { denyLowIntegrityRead } from './acl.ts'
import { isNullPtr, throwLastError, win32Sync } from './ffi.ts'
import type { NativePtr, Win32Bindings } from './ffi.ts'
import { makeWellKnownSid } from './token.ts'
import * as abi from './win32-abi.ts'

/**
 * Label one existing path, and for a directory every entry below it that does
 * not already carry a read-denying label. The root gets the exact explicit
 * inheritable label; the walk then covers what inheritance cannot reach — an
 * entry moved in from elsewhere on the volume keeps its own security
 * descriptor, so it carries no inherited label. Symbolic links and junctions
 * are not followed. A missing path is skipped.
 *
 * With `accessDenied`, a path whose label the user may not change (access
 * denied: no `WRITE_OWNER`, as under Modify-only access, the default on a
 * second NTFS drive) is collected there and skipped instead of thrown; every
 * other failure still throws.
 * @param api - the binding table.
 * @param path - the absolute file or directory to protect.
 * @param mediumLabelSidPtr - the Medium integrity SID (S-1-16-8192).
 * @param accessDenied - optional collector of the paths left unlabeled for access denied.
 */
export function denyReadTree(api: Win32Bindings, path: string, mediumLabelSidPtr: NativePtr, accessDenied?: string[]): void {
  const label = (target: string, directory: boolean, acceptEffective: boolean): void => {
    try {
      denyLowIntegrityRead(api, target, mediumLabelSidPtr, directory, acceptEffective)
    } catch (error) {
      if (accessDenied === undefined || !isAccessDenied(error)) throw error
      accessDenied.push(target)
    }
  }
  const stats = statSync(path, { throwIfNoEntry: false })
  if (stats === undefined) return
  label(path, stats.isDirectory(), false)
  if (!stats.isDirectory()) return
  const pending = [path]
  for (let directory = pending.pop(); directory !== undefined; directory = pending.pop()) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue
      const child = join(directory, entry.name)
      label(child, entry.isDirectory(), true)
      if (entry.isDirectory()) pending.push(child)
    }
  }
}

/**
 * Whether `error` is a Win32 access-denied failure (`ERROR_ACCESS_DENIED`).
 * @param error - the caught value.
 * @returns whether it is a {@link Win32Error} carrying code 5.
 */
export function isAccessDenied(error: unknown): boolean {
  return error instanceof Win32Error && error.win32Code === abi.ERROR_ACCESS_DENIED
}

/**
 * Make one path unreadable to every confined child: the standalone form for a
 * secret's writer. Pass it as `writeFileAtomic`'s `prepareTemp` so the empty
 * replacement file is labeled before its content is written and keeps the
 * label through the rename. Synchronous; throws on any Win32 failure, so the
 * write fails closed instead of landing readable.
 * @param path - the existing file or directory to label.
 * @param api - optional already-resolved bindings (tests).
 */
export function denyConfinedRead(path: string, api: Win32Bindings = win32Sync()): void {
  const mediumLabelSid = makeWellKnownSid(api, abi.WinMediumLabelSid)
  try {
    denyReadTree(api, resolve(path), mediumLabelSid)
  } finally {
    if (!isNullPtr(api.localFree(mediumLabelSid))) throwLastError(api, 'LocalFree', 'Medium label SID')
  }
}

/**
 * Whether the volume holding `path` keeps security descriptors
 * (`FILE_PERSISTENT_ACLS`: NTFS, ReFS). On a volume that does not (FAT32,
 * exFAT, some network shares) a label cannot be stored, and the file is not
 * protected by any ACL either, so a writer skips the label there instead of
 * failing. The path need not exist yet: its volume is found from the path.
 * @param path - a file or directory path on the volume.
 * @param api - optional already-resolved bindings (tests).
 * @returns whether labels can be stored on that volume.
 * @throws Win32Error when the volume cannot be found or queried, so a caller fails closed.
 */
export function volumeKeepsLabels(path: string, api: Win32Bindings = win32Sync()): boolean {
  const target = resolve(path)
  const root = Buffer.alloc(2 * 32_768)
  if (api.getVolumePathNameW(target, root, root.length / 2) === 0) throwLastError(api, 'GetVolumePathNameW', target)
  const rootPath = root.toString('utf16le').replace(/\0.*$/su, '')
  const flags = Buffer.alloc(4)
  if (api.getVolumeInformationW(rootPath, null, 0, null, null, flags, null, 0) === 0) {
    throwLastError(api, 'GetVolumeInformationW', rootPath)
  }
  return (flags.readUInt32LE(0) & abi.FILE_PERSISTENT_ACLS) !== 0
}

/**
 * The final long-form path: 8.3 short names, junctions and symbolic links
 * resolved by the filesystem. A path that does not exist resolves through its
 * nearest existing ancestor, with the missing rest appended as written; a
 * path with no existing ancestor stays as given.
 * @param path - the path to canonicalize.
 * @returns the canonical absolute path.
 */
function canonicalPath(path: string): string {
  const missing: string[] = []
  for (let current = resolve(path); ; current = dirname(current)) {
    try {
      return join(realpathSync.native(current), ...missing.reverse())
    } catch {
      if (dirname(current) === current) return resolve(path)
      missing.push(basename(current))
    }
  }
}

/**
 * Whether `parent` equals or contains `child`, compared on canonical paths
 * so a short-name or junction alias of the same folder matches
 * (`path.relative` compares Windows paths case-insensitively).
 * @param parent - the candidate ancestor.
 * @param child - the candidate descendant.
 * @returns whether `child` lies at or under `parent`.
 */
function containsPath(parent: string, child: string): boolean {
  const rest = relative(canonicalPath(parent), canonicalPath(child))
  return rest === '' || (rest !== '..' && !rest.startsWith(`..${sep}`) && !isAbsolute(rest))
}

/**
 * Reject read-denied entries that equal or contain a folder confined commands
 * must keep reading — the workspace, the temp folder, the home folder. Such
 * an entry would label that whole tree unreadable, and a label is never
 * removed again.
 * @param readDeniedPaths - the configured entries.
 * @param folders - the folders that must stay readable, by name.
 * @throws naming the first offending entry and the folder it covers.
 */
export function assertReadDeniedPathsDisjoint(
  readDeniedPaths: readonly string[],
  folders: ReadonlyArray<{ name: string; path: string }>,
): void {
  for (const entry of readDeniedPaths) {
    const covered = folders.find(folder => containsPath(entry, folder.path))
    if (covered !== undefined) {
      throw new Error(`readDeniedPaths entry ${entry} equals or contains the ${covered.name} (${covered.path}); list the secret files or folders inside it instead`)
    }
  }
}
