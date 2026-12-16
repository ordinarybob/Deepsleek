/**
 * ACL edit tests: the read-merge-write grant keeps pre-existing explicit
 * ACEs, interleaved sandbox instances do not clobber each other, the
 * per-path lock primitive is deterministic, and the grant mask carries
 * DELETE + FILE_DELETE_CHILD (never WRITE_DAC/WRITE_OWNER).
 *
 * All state lives in %TEMP% mkdtemp scratch directories; the only exception
 * is the mandated lock infrastructure under <GetTempPathW()>\dsh-acl-locks,
 * whose per-test lock file is removed in cleanup.
 */

import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import koffi from 'koffi'

import { buildExplicitAccess, grantWrite, lockFilePath, revokeWrite, withPathLock } from '../src/acl.ts'
import { AclSandbox, assertReadDeniedPathsDisjoint, denyConfinedRead, denyConfinedReadTree, volumeKeepsLabels } from '../src/index.ts'
import { createRestrictedToken, makeWellKnownSid } from '../src/token.ts'
import { allocOverlapped, allocPtrSlot, decodePtr, isInvalidHandle, isNullPtr, win32 } from '../src/ffi.ts'
import type { NativePtr, Win32Bindings } from '../src/ffi.ts'
import * as abi from '../src/win32-abi.ts'

const isWin32 = process.platform === 'win32'

/**
 * Give a temp test file the DACL a second NTFS drive gives new files:
 * Authenticated Users Modify, nothing inherited. The owner keeps only its
 * implicit READ_CONTROL and WRITE_DAC, so it lacks WRITE_OWNER and may not
 * change the file's label; Modify still lets the test delete the file.
 * @param file - the temp file to restrict.
 */
function modifyOnlyAcl(file: string): void {
  const result = spawnSync('icacls', [file, '/inheritance:r', '/grant:r', '*S-1-5-11:(M)'], { encoding: 'utf8' })
  if (result.status !== 0) throw new Error(`icacls failed: ${result.stdout}${result.stderr}`)
}

/**
 * Deny Authenticated Users (so the test user) listing a temp test folder
 * (FILE_LIST_DIRECTORY); its label stays settable. Undo with {@link allowListing}
 * before the folder is removed.
 * @param folder - the temp folder to make unlistable.
 */
function denyListing(folder: string): void {
  const result = spawnSync('icacls', [folder, '/deny', '*S-1-5-11:(RD)'], { encoding: 'utf8' })
  if (result.status !== 0) throw new Error(`icacls failed: ${result.stdout}${result.stderr}`)
}

/**
 * Remove the deny entry {@link denyListing} added.
 * @param folder - the temp folder to make listable again.
 */
function allowListing(folder: string): void {
  const result = spawnSync('icacls', [folder, '/remove:d', '*S-1-5-11'], { encoding: 'utf8' })
  if (result.status !== 0) throw new Error(`icacls failed: ${result.stdout}${result.stderr}`)
}

/**
 * Child-side probe for the execute-mapped read: open the file for FILE_EXECUTE
 * only, map it as a PAGE_EXECUTE section, and print the mapped bytes. A label
 * without no-execute-up lets every step pass and the content leak.
 */
const EXECUTE_MAPPED_READ = [
  'const koffi = require(process.argv[1]); const file = process.argv[2];',
  'const k = koffi.load("kernel32.dll"); const n = koffi.load("ntdll.dll");',
  'const CreateFileW = k.func("intptr __stdcall CreateFileW(str16, uint32, uint32, void*, uint32, uint32, void*)");',
  'const NtCreateSection = n.func("int32 __stdcall NtCreateSection(_Out_ intptr* h, uint32, void*, void*, uint32, uint32, intptr)");',
  'const NtMapViewOfSection = n.func("int32 __stdcall NtMapViewOfSection(intptr, intptr, _Inout_ void** base, uintptr, uintptr, void*, _Inout_ uintptr* view, uint32, uint32, uint32)");',
  'const h = CreateFileW(file, 0x20 | 0x100000, 7, null, 3, 0, null);', // FILE_EXECUTE | SYNCHRONIZE, OPEN_EXISTING
  'if (h === -1) { console.log("EXEC-OPEN: DENIED"); process.exit(0) }',
  'const section = [0];',
  'const created = NtCreateSection(section, 0x1 | 0x4 | 0x8, null, null, 0x10, 0x8000000, h);', // PAGE_EXECUTE, SEC_COMMIT
  'if (created !== 0) { console.log("SECTION: FAILED"); process.exit(0) }',
  'const base = [null]; const view = [0];',
  'const mapped = NtMapViewOfSection(section[0], -1, base, 0, 0, null, view, 2, 0, 0x10);',
  'if (mapped !== 0) { console.log("MAP: FAILED"); process.exit(0) }',
  'console.log("EXEC-READ: " + Buffer.from(koffi.decode(base[0], koffi.array("uint8", 6))).toString("latin1"));',
].join(' ')

/** FILE_READ_DATA (winnt.h line ~5895): the harmless mask the explicit test ACE grants. */
const FILE_READ_DATA = 0x0001

/** koffi SID layout: revision@0, subAuthorityCount@1, identifierAuthority@2 (6 bytes, big-endian), subAuthority@8. */
const SID_STRUCT = koffi.struct('DSH_ACL_SPEC_SID', {
  revision: 'uint8',
  subAuthorityCount: 'uint8',
  identifierAuthority: 'uint8[6]',
  subAuthority: 'uint32[8]',
})

interface SidLayout {
  revision: number
  subAuthorityCount: number
  identifierAuthority: number[]
  subAuthority: number[]
}

/** One direct (explicit, non-inherited) allow ACE of a directory DACL. */
interface DirectAce {
  sid: string
  mask: number
}

/** Convert one SID string to a LocalAlloc'd SID pointer (caller frees). */
function sidFromString(api: Win32Bindings, sid: string): NativePtr {
  const slot = allocPtrSlot()
  if (api.convertStringSidToSidW(sid, slot) === 0) throw new Error(`ConvertStringSidToSidW failed for ${sid}`)
  const ptr = decodePtr(slot)
  if (ptr === null) throw new Error(`ConvertStringSidToSidW returned null for ${sid}`)
  return ptr
}

/** Stringify a decoded SID layout (identifierAuthority bytes 2..5 are the big-endian value). */
function sidString(sid: SidLayout): string {
  const authority = ((sid.identifierAuthority[2] ?? 0) << 24)
    | ((sid.identifierAuthority[3] ?? 0) << 16)
    | ((sid.identifierAuthority[4] ?? 0) << 8)
    | (sid.identifierAuthority[5] ?? 0)
  const subs = sid.subAuthority.slice(0, sid.subAuthorityCount).join('-')
  return `S-${sid.revision}-${authority}${sid.subAuthorityCount > 0 ? `-${subs}` : ''}`
}

/**
 * Read the directory's explicit allow ACEs (inherited ACEs excluded): each
 * ACE header is AceType@0, AceFlags@1, AceSize@2 (winnt.h lines ~3477-3480);
 * ACCESS_ALLOWED_ACE stores Mask@4 and the inline SID@8. The ACL pointer sits
 * inside the descriptor allocation — only the descriptor is LocalFree'd.
 */
function readDirectAces(api: Win32Bindings, path: string): DirectAce[] {
  const ownerSlot = allocPtrSlot()
  const groupSlot = allocPtrSlot()
  const daclSlot = allocPtrSlot()
  const saclSlot = allocPtrSlot()
  const descriptorSlot = allocPtrSlot()
  const readResult = api.getNamedSecurityInfoW(
    path, abi.SE_FILE_OBJECT, abi.DACL_SECURITY_INFORMATION,
    ownerSlot, groupSlot, daclSlot, saclSlot, descriptorSlot,
  )
  if (readResult !== abi.ERROR_SUCCESS) throw new Error(`GetNamedSecurityInfoW failed (${readResult}) for ${path}`)
  const acl = decodePtr(daclSlot)
  const descriptor = decodePtr(descriptorSlot)
  try {
    if (acl === null) return []
    const aclSize = koffi.decode(acl, 2, 'uint16') as number
    const aces: DirectAce[] = []
    for (let offset = 8; offset + 8 <= aclSize;) {
      const flags = koffi.decode(acl, offset + 1, 'uint8') as number
      const aceSize = koffi.decode(acl, offset + 2, 'uint16') as number
      if ((flags & abi.INHERITED_ACE) === 0) {
        aces.push({ sid: sidString(koffi.decode(acl, offset + 8, SID_STRUCT) as SidLayout), mask: koffi.decode(acl, offset + 4, 'uint32') as number })
      }
      offset += aceSize
    }
    return aces
  } finally {
    if (descriptor !== null) api.localFree(descriptor)
  }
}

/** One direct (explicit, non-inherited) label ACE of a directory's mandatory label. */
interface DirectLabelAce {
  sid: string
  mask: number
}

/** The Low integrity SID every grant labels with (S-1-16-4096). */
function lowLabelSid(api: Win32Bindings): NativePtr {
  return makeWellKnownSid(api, abi.WinLowLabelSid)
}

/** The world SID (S-1-1-0) every grant denies the ambient delete right to. */
function worldSid(api: Win32Bindings): NativePtr {
  return makeWellKnownSid(api, abi.WinWorldSid)
}

/**
 * Read the directory's mandatory label ACEs (inherited entries excluded) —
 * same ACE layout as {@link readDirectAces}, read through the label security
 * information class. A directory with no label returns an empty list.
 */
function readLabelAces(api: Win32Bindings, path: string): DirectLabelAce[] {
  const ownerSlot = allocPtrSlot()
  const groupSlot = allocPtrSlot()
  const daclSlot = allocPtrSlot()
  const saclSlot = allocPtrSlot()
  const descriptorSlot = allocPtrSlot()
  const readResult = api.getNamedSecurityInfoW(
    path, abi.SE_FILE_OBJECT, abi.LABEL_SECURITY_INFORMATION,
    ownerSlot, groupSlot, daclSlot, saclSlot, descriptorSlot,
  )
  if (readResult !== abi.ERROR_SUCCESS) throw new Error(`GetNamedSecurityInfoW (label) failed (${readResult}) for ${path}`)
  const acl = decodePtr(saclSlot)
  const descriptor = decodePtr(descriptorSlot)
  try {
    if (acl === null) return []
    const aclSize = koffi.decode(acl, 2, 'uint16') as number
    const aces: DirectLabelAce[] = []
    for (let offset = 8; offset + 8 <= aclSize;) {
      const type = koffi.decode(acl, offset, 'uint8') as number
      const flags = koffi.decode(acl, offset + 1, 'uint8') as number
      const aceSize = koffi.decode(acl, offset + 2, 'uint16') as number
      if (type === abi.SYSTEM_MANDATORY_LABEL_ACE_TYPE && (flags & abi.INHERITED_ACE) === 0) {
        aces.push({ sid: sidString(koffi.decode(acl, offset + 8, SID_STRUCT) as SidLayout), mask: koffi.decode(acl, offset + 4, 'uint32') as number })
      }
      offset += aceSize
    }
    return aces
  } finally {
    if (descriptor !== null) api.localFree(descriptor)
  }
}

/** Every label ACE of the object (inherited ones included), with its type and flags. */
function readSacl(api: Win32Bindings, path: string): TypedAce[] {
  const ownerSlot = allocPtrSlot()
  const groupSlot = allocPtrSlot()
  const daclSlot = allocPtrSlot()
  const saclSlot = allocPtrSlot()
  const descriptorSlot = allocPtrSlot()
  const readResult = api.getNamedSecurityInfoW(
    path, abi.SE_FILE_OBJECT, abi.LABEL_SECURITY_INFORMATION,
    ownerSlot, groupSlot, daclSlot, saclSlot, descriptorSlot,
  )
  if (readResult !== abi.ERROR_SUCCESS) throw new Error(`GetNamedSecurityInfoW (label) failed (${readResult}) for ${path}`)
  const acl = decodePtr(saclSlot)
  const descriptor = decodePtr(descriptorSlot)
  try {
    if (acl === null) return []
    const aclSize = koffi.decode(acl, 2, 'uint16') as number
    const aces: TypedAce[] = []
    for (let offset = 8; offset + 8 <= aclSize;) {
      const aceSize = koffi.decode(acl, offset + 2, 'uint16') as number
      aces.push({
        sid: sidString(koffi.decode(acl, offset + 8, SID_STRUCT) as SidLayout),
        mask: koffi.decode(acl, offset + 4, 'uint32') as number,
        type: koffi.decode(acl, offset, 'uint8') as number,
        flags: koffi.decode(acl, offset + 1, 'uint8') as number,
      })
      offset += aceSize
    }
    return aces
  } finally {
    if (descriptor !== null) api.localFree(descriptor)
  }
}

/** One ACE of a directory DACL, inherited or not. */
interface TypedAce {
  sid: string
  mask: number
  type: number
  flags: number
}

/**
 * Read every ACE of the object's DACL (inherited ones included) — the shape
 * needed to observe what a grant propagated onto children.
 */
function readTypedAces(api: Win32Bindings, path: string): TypedAce[] {
  const ownerSlot = allocPtrSlot()
  const groupSlot = allocPtrSlot()
  const daclSlot = allocPtrSlot()
  const saclSlot = allocPtrSlot()
  const descriptorSlot = allocPtrSlot()
  const readResult = api.getNamedSecurityInfoW(
    path, abi.SE_FILE_OBJECT, abi.DACL_SECURITY_INFORMATION,
    ownerSlot, groupSlot, daclSlot, saclSlot, descriptorSlot,
  )
  if (readResult !== abi.ERROR_SUCCESS) throw new Error(`GetNamedSecurityInfoW failed (${readResult}) for ${path}`)
  const acl = decodePtr(daclSlot)
  const descriptor = decodePtr(descriptorSlot)
  try {
    if (acl === null) return []
    const aclSize = koffi.decode(acl, 2, 'uint16') as number
    const aces: TypedAce[] = []
    for (let offset = 8; offset + 8 <= aclSize;) {
      const aceSize = koffi.decode(acl, offset + 2, 'uint16') as number
      aces.push({
        sid: sidString(koffi.decode(acl, offset + 8, SID_STRUCT) as SidLayout),
        mask: koffi.decode(acl, offset + 4, 'uint32') as number,
        type: koffi.decode(acl, offset, 'uint8') as number,
        flags: koffi.decode(acl, offset + 1, 'uint8') as number,
      })
      offset += aceSize
    }
    return aces
  } finally {
    if (descriptor !== null) api.localFree(descriptor)
  }
}

describe.skipIf(!isWin32)('ACL editing', () => {
  const scratchDirs: string[] = []
  afterEach(() => {
    for (const dir of scratchDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  })

  function scratch(): string {
    const dir = mkdtempSync(join(tmpdir(), 'dsh-acl-edit-'))
    scratchDirs.push(dir)
    return dir
  }

  it('the ambient-delete deny inherits to subdirectories only, never onto files', async () => {
    // FILE_DELETE_CHILD is meaningless on a file and 0x40 is part of
    // FILE_ALL_ACCESS, so a file-level copy would deny every FullControl open
    // inside the granted root.
    const api = await win32()
    const dir = scratch()
    const capabilitySid = sidFromString(api, 'S-1-4-4242-11')
    const lowSid = lowLabelSid(api)
    const world = worldSid(api)
    const childDir = join(dir, 'child')
    const childFile = join(dir, 'child.txt')
    try {
      grantWrite(api, dir, capabilitySid, lowSid, world)
      mkdirSync(childDir)
      writeFileSync(childFile, 'x')
      const isWorldDeny = (ace: TypedAce): boolean =>
        ace.type === abi.ACCESS_DENIED_ACE_TYPE && ace.sid === 'S-1-1-0' && ace.mask === abi.FILE_DELETE_CHILD
      expect(readTypedAces(api, dir).filter(isWorldDeny)).toHaveLength(1) // explicit on the root
      expect(readTypedAces(api, childDir).filter(isWorldDeny)).toHaveLength(1) // inherited by the container
      expect(readTypedAces(api, childFile).filter(isWorldDeny)).toHaveLength(0) // never by the file
      const rootDeny = readTypedAces(api, dir).find(isWorldDeny)
      expect(rootDeny?.flags).toBe(abi.CONTAINER_INHERIT_ACE)
    } finally {
      if (!isNullPtr(capabilitySid)) api.localFree(capabilitySid)
      if (!isNullPtr(lowSid)) api.localFree(lowSid)
      if (!isNullPtr(world)) api.localFree(world)
    }
  })

  it('revoking one of two grants on a directory keeps the shared Low label', async () => {
    const api = await win32()
    const dir = scratch()
    const sidA = sidFromString(api, 'S-1-4-4242-21')
    const sidB = sidFromString(api, 'S-1-4-4242-22')
    const lowSid = lowLabelSid(api)
    const world = worldSid(api)
    try {
      grantWrite(api, dir, sidA, lowSid, world)
      grantWrite(api, dir, sidB, lowSid, world)
      revokeWrite(api, dir, sidA)
      expect(readDirectAces(api, dir).some(ace => ace.sid === 'S-1-4-4242-21')).toBe(false)
      expect(readDirectAces(api, dir).some(ace => ace.sid === 'S-1-4-4242-22')).toBe(true)
      expect(readLabelAces(api, dir)).toHaveLength(1) // the surviving grant still needs it
      revokeWrite(api, dir, sidB)
      expect(readLabelAces(api, dir)).toEqual([]) // the last revoke clears it
    } finally {
      if (!isNullPtr(sidA)) api.localFree(sidA)
      if (!isNullPtr(sidB)) api.localFree(sidB)
      if (!isNullPtr(lowSid)) api.localFree(lowSid)
      if (!isNullPtr(world)) api.localFree(world)
    }
  })

  it('grantWrite merges into the current DACL: an explicit Users ACE survives grant+revoke', async () => {
    const api = await win32()
    const dir = scratch()
    const usersSid = sidFromString(api, 'S-1-5-32-545')
    const capabilitySid = sidFromString(api, 'S-1-4-4242-1')
    const lowSid = lowLabelSid(api)
    const world = worldSid(api)
    try {
      // Install one explicit ACE (Users + benign read mask) with the
      // package's own bindings, exactly like a pre-existing explicit DACL
      // entry another sandbox instance or administrator added.
      const newAclSlot = allocPtrSlot()
      const mergeResult = api.setEntriesInAclW(1, buildExplicitAccess(usersSid, abi.GRANT_ACCESS, FILE_READ_DATA), null, newAclSlot)
      expect(mergeResult, `SetEntriesInAclW setup (${mergeResult})`).toBe(abi.ERROR_SUCCESS)
      const newAcl = decodePtr(newAclSlot)
      expect(newAcl).not.toBeNull()
      const applyResult = api.setNamedSecurityInfoW(
        dir, abi.SE_FILE_OBJECT, abi.DACL_SECURITY_INFORMATION, null, null, newAcl, null,
      )
      const freed = newAcl === null ? null : api.localFree(newAcl)
      expect(applyResult, `SetNamedSecurityInfoW setup (${applyResult})`).toBe(abi.ERROR_SUCCESS)
      expect(isNullPtr(freed)).toBe(true)

      grantWrite(api, dir, capabilitySid, lowSid, world)

      const granted = readDirectAces(api, dir)
      expect(granted.some(ace => ace.sid === 'S-1-5-32-545')).toBe(true) // explicit ACE preserved
      expect(granted.some(ace => ace.sid === 'S-1-4-4242-1')).toBe(true)

      revokeWrite(api, dir, capabilitySid)

      const aces = readDirectAces(api, dir)
      expect(aces.some(ace => ace.sid === 'S-1-5-32-545')).toBe(true) // explicit ACE preserved
      expect(aces.some(ace => ace.sid === 'S-1-4-4242-1')).toBe(false) // orphan grant fully removed
      expect(readLabelAces(api, dir)).toEqual([]) // the label went with it
    } finally {
      if (!isNullPtr(usersSid)) api.localFree(usersSid)
      if (!isNullPtr(capabilitySid)) api.localFree(capabilitySid)
      if (!isNullPtr(lowSid)) api.localFree(lowSid)
      if (!isNullPtr(world)) api.localFree(world)
    }
  })

  it('grantWrite applies the Low no-write-up label and denies the ambient parent-delete right; revokeWrite clears both capability and label', async () => {
    const api = await win32()
    const dir = scratch()
    const capabilitySid = sidFromString(api, 'S-1-4-4242-9')
    const lowSid = lowLabelSid(api)
    const world = worldSid(api)
    try {
      expect(readLabelAces(api, dir)).toEqual([])
      grantWrite(api, dir, capabilitySid, lowSid, world)
      expect(readLabelAces(api, dir)).toEqual([
        { sid: 'S-1-16-4096', mask: abi.SYSTEM_MANDATORY_LABEL_NO_WRITE_UP },
      ])
      // The ambient delete route inside another granted root is what the deny
      // removes; the capability ACE stays the only delete authority there.
      const denied = readDirectAces(api, dir).filter(ace => ace.sid === 'S-1-1-0')
      expect(denied).toEqual([{ sid: 'S-1-1-0', mask: abi.FILE_DELETE_CHILD }])
      revokeWrite(api, dir, capabilitySid)
      expect(readLabelAces(api, dir)).toEqual([])
      expect(readDirectAces(api, dir).some(ace => ace.sid === 'S-1-4-4242-9')).toBe(false)
    } finally {
      if (!isNullPtr(capabilitySid)) api.localFree(capabilitySid)
      if (!isNullPtr(lowSid)) api.localFree(lowSid)
      if (!isNullPtr(world)) api.localFree(world)
    }
  })

  it('grantWrite is idempotent: a second grant over the standing exact ACE, deny, and label skips the SetNamedSecurityInfoW apply (no eager full-tree re-propagation)', async () => {
    const api = await win32()
    const dir = scratch()
    const capabilitySid = sidFromString(api, 'S-1-4-4242-2')
    const lowSid = lowLabelSid(api)
    const world = worldSid(api)
    const apply = vi.spyOn(api, 'setNamedSecurityInfoW')
    try {
      grantWrite(api, dir, capabilitySid, lowSid, world)
      expect(apply).toHaveBeenCalledTimes(1)
      // The exact ACE, deny, and label now stand (the per-session grant
      // surviving from a previous server lifetime): the second grant is a read only.
      grantWrite(api, dir, capabilitySid, lowSid, world)
      expect(apply).toHaveBeenCalledTimes(1)
      const aces = readDirectAces(api, dir)
      expect(aces.filter(ace => ace.sid === 'S-1-4-4242-2')).toHaveLength(1)
      expect(aces.filter(ace => ace.sid === 'S-1-1-0')).toHaveLength(1)
      expect(readLabelAces(api, dir)).toHaveLength(1)
      revokeWrite(api, dir, capabilitySid)
      expect(readDirectAces(api, dir).some(ace => ace.sid === 'S-1-4-4242-2')).toBe(false)
    } finally {
      apply.mockRestore()
      if (!isNullPtr(capabilitySid)) api.localFree(capabilitySid)
      if (!isNullPtr(lowSid)) api.localFree(lowSid)
      if (!isNullPtr(world)) api.localFree(world)
    }
  })

  it('interleaved sandbox instances: A.init → B.init → A.dispose → B.dispose leaves BOTH standing workspace ACEs (the per-workspace reuse cache)', async () => {
    const api = await win32()
    const dir = scratch()
    const sandboxA = new AclSandbox({ writableDirs: [dir], tempDir: null, writeSid: 'S-1-4-9000-1', mode: 'workspace-write' })
    const sandboxB = new AclSandbox({ writableDirs: [dir], tempDir: null, writeSid: 'S-1-4-9000-2', mode: 'workspace-write' })
    await sandboxA.init()
    await sandboxB.init()
    // Workspace ACEs are STANDING: dispose frees the instance's SID
    // allocations but deliberately leaves the ACEs — they are the reuse
    // cache the next provision's exact-ACE skip consumes.
    sandboxA.dispose()
    sandboxB.dispose()
    const aces = readDirectAces(api, dir)
    expect(aces.some(ace => ace.sid === 'S-1-4-9000-1')).toBe(true)
    expect(aces.some(ace => ace.sid === 'S-1-4-9000-2')).toBe(true)
  })

  it('readDeniedPaths: init labels each existing path Medium no-read-up (a directory inheritably), skips missing paths, re-applies only when absent, and dispose keeps the labels', async () => {
    const api = await win32()
    const root = scratch()
    const file = join(root, '.credentials.yaml')
    const dir = join(root, 'keys')
    const child = join(dir, 'tls.key')
    mkdirSync(dir)
    writeFileSync(file, 'secret')
    writeFileSync(child, 'key')
    const apply = vi.spyOn(api, 'setNamedSecurityInfoW')
    try {
      const sandbox = new AclSandbox({ writableDirs: [], mode: 'read-only', readDeniedPaths: [file, dir, join(root, 'absent.env')] })
      expect(sandbox.readDeniedPaths).toEqual([file, dir, join(root, 'absent.env')])
      await sandbox.init()
      sandbox.dispose()
      expect(apply).toHaveBeenCalledTimes(2)
      const medium = { sid: 'S-1-16-8192', mask: abi.READ_DENY_LABEL_POLICY }
      expect(readLabelAces(api, file)).toEqual([medium])
      expect(readLabelAces(api, dir)).toEqual([medium])
      // The directory's label propagated onto its existing child.
      const inheritedLabel = readSacl(api, child).find(ace => ace.type === abi.SYSTEM_MANDATORY_LABEL_ACE_TYPE)
      expect(inheritedLabel).toMatchObject({ sid: 'S-1-16-8192', mask: abi.READ_DENY_LABEL_POLICY })
      expect((inheritedLabel?.flags ?? 0) & abi.INHERITED_ACE).toBe(abi.INHERITED_ACE)

      // Standing exact labels: a second sandbox reads only.
      const again = new AclSandbox({ writableDirs: [], mode: 'read-only', readDeniedPaths: [file, dir] })
      await again.init()
      again.dispose()
      expect(apply).toHaveBeenCalledTimes(2)

      // A file moved in from elsewhere on the volume keeps its own descriptor,
      // so it carries no inherited label: the walk labels it. A junction in
      // the tree is not followed.
      const outside = join(scratch(), 'moved.key')
      writeFileSync(outside, 'moved')
      const moved = join(dir, 'moved.key')
      renameSync(outside, moved)
      expect(readSacl(api, moved).some(ace => ace.sid === 'S-1-16-8192')).toBe(false)
      // A whole folder moved in: the walk labels it, and the label's
      // inheritance reaches the file inside, which the walk then skips.
      const outsideFolder = join(scratch(), 'certs')
      mkdirSync(outsideFolder)
      writeFileSync(join(outsideFolder, 'ca.pem'), 'ca')
      const movedFolder = join(dir, 'certs')
      renameSync(outsideFolder, movedFolder)
      const elsewhere = scratch()
      writeFileSync(join(elsewhere, 'plain.txt'), 'plain')
      symlinkSync(elsewhere, join(dir, 'link'), 'junction')
      const third = new AclSandbox({ writableDirs: [], mode: 'read-only', readDeniedPaths: [dir] })
      await third.init()
      third.dispose()
      expect(apply).toHaveBeenCalledTimes(4)
      expect(readLabelAces(api, moved)).toEqual([{ sid: 'S-1-16-8192', mask: abi.READ_DENY_LABEL_POLICY }])
      expect(readLabelAces(api, movedFolder)).toEqual([{ sid: 'S-1-16-8192', mask: abi.READ_DENY_LABEL_POLICY }])
      expect(readSacl(api, join(movedFolder, 'ca.pem')).find(ace => ace.type === abi.SYSTEM_MANDATORY_LABEL_ACE_TYPE))
        .toMatchObject({ sid: 'S-1-16-8192', mask: abi.READ_DENY_LABEL_POLICY })
      expect(readSacl(api, join(elsewhere, 'plain.txt'))).toEqual([])
    } finally {
      apply.mockRestore()
    }
  })

  it('readDeniedPaths: an entry equal to or containing a writable or temp directory is rejected at construction', () => {
    const root = scratch()
    const workspace = join(root, 'ws')
    const temp = join(root, 'tmp')
    mkdirSync(workspace)
    mkdirSync(temp)
    expect(() => new AclSandbox({ writableDirs: [workspace], tempDir: null, writeSid: 'S-1-4-9000-7', mode: 'workspace-write', readDeniedPaths: [root] }))
      .toThrow(/equals or contains the writable directory/u)
    expect(() => new AclSandbox({
      writableDirs: [workspace], tempDir: temp, writeSid: 'S-1-4-9000-7', tempWriteSid: 'S-1-4-9000-7-1', mode: 'workspace-write', readDeniedPaths: [temp.toUpperCase()],
    })).toThrow(/equals or contains the temp directory/u)
    // An entry inside the workspace is a secret file, not a covering folder.
    expect(new AclSandbox({ writableDirs: [workspace], tempDir: null, writeSid: 'S-1-4-9000-7', mode: 'workspace-write', readDeniedPaths: [join(workspace, '.env')] }).readDeniedPaths)
      .toEqual([join(workspace, '.env')])
  })

  it('readDeniedPaths: the covering check sees through junction and short-name aliases and missing tails', () => {
    const root = scratch()
    const real = join(root, 'real')
    const temp = join(real, 'Temp')
    mkdirSync(temp, { recursive: true })
    const alias = join(root, 'alias')
    symlinkSync(real, alias, 'junction')
    const check = (entry: string, folder: string): void => {
      assertReadDeniedPathsDisjoint([entry], [{ name: 'temp folder', path: folder }])
    }
    // The folder named through a junction is still inside the entry, either way round.
    expect(() => { check(real, join(alias, 'Temp')) }).toThrow(/equals or contains the temp folder/u)
    expect(() => { check(alias, temp) }).toThrow(/equals or contains the temp folder/u)
    // A missing tail resolves through its nearest existing ancestor.
    expect(() => { check(join(alias, 'Temp'), join(temp, 'not', 'yet')) }).toThrow(/equals or contains the temp folder/u)
    // A sibling whose name starts with '..' lies inside, not above.
    expect(() => { check(root, join(root, '..cache')) }).toThrow(/equals or contains the temp folder/u)
    // Unrelated paths, a secret inside the folder, and a path on a volume that does not exist
    // (a volume GUID path: resolved locally, never a network drive) stay accepted.
    check(join(root, 'secrets'), temp)
    check(join(alias, 'Temp', '.env'), temp)
    check(join('\\\\?\\Volume{00000000-0000-0000-0000-000000000000}\\', 'absent', 'secret'), temp)
    // On a host whose temp folder is reported in 8.3 short form, the long-form parent still covers it.
    const longTemp = realpathSync.native(tmpdir())
    expect(() => { check(dirname(longTemp), tmpdir()) }).toThrow(/equals or contains the temp folder/u)
  })

  it('readDeniedPaths: a path the user may not relabel (access denied) is skipped and listed, the others labeled; other errors stay fatal', async () => {
    const api = await win32()
    const root = scratch()
    const unlabelable = join(root, 'second-drive.env')
    const tree = join(root, 'keys')
    const treeUnlabelable = join(tree, 'moved-in.key')
    const labelable = join(root, 'tls.key')
    mkdirSync(tree)
    for (const file of [unlabelable, treeUnlabelable, labelable]) writeFileSync(file, 'secret')
    modifyOnlyAcl(unlabelable)
    modifyOnlyAcl(treeUnlabelable)
    const sandbox = new AclSandbox({ writableDirs: [], mode: 'read-only', readDeniedPaths: [unlabelable, tree, labelable] })
    await sandbox.init()
    try {
      expect(sandbox.unlabeledReadDeniedPaths).toEqual([unlabelable, treeUnlabelable])
      expect(readLabelAces(api, tree)).toEqual([{ sid: 'S-1-16-8192', mask: abi.READ_DENY_LABEL_POLICY }])
      expect(readLabelAces(api, labelable)).toEqual([{ sid: 'S-1-16-8192', mask: abi.READ_DENY_LABEL_POLICY }])
    } finally {
      sandbox.dispose()
    }
    // The writer form still reports it, so a caller decides; any other Win32 failure still throws from init.
    expect(() => { denyConfinedRead(unlabelable) }).toThrow(expect.objectContaining({ win32Code: abi.ERROR_ACCESS_DENIED }))
    const failing = vi.spyOn(api, 'setNamedSecurityInfoW').mockReturnValue(1307)
    try {
      const other = new AclSandbox({ writableDirs: [], mode: 'read-only', readDeniedPaths: [join(root, 'fresh.key')] })
      writeFileSync(join(root, 'fresh.key'), 'secret')
      await expect(other.init()).rejects.toMatchObject({ win32Code: 1307 })
    } finally {
      failing.mockRestore()
    }
  })

  it('readDeniedPaths: a subfolder the user may not list is skipped and listed, the rest of the tree labeled; the writer form still throws', async () => {
    const api = await win32()
    const root = scratch()
    const tree = join(root, 'keys')
    const unlistable = join(tree, 'locked')
    const sibling = join(tree, 'tls.key')
    const after = join(tree, 'z-after.key')
    mkdirSync(unlistable, { recursive: true })
    writeFileSync(join(unlistable, 'inner.key'), 'secret')
    writeFileSync(sibling, 'secret')
    writeFileSync(after, 'secret')
    denyListing(unlistable)
    try {
      const sandbox = new AclSandbox({ writableDirs: [], mode: 'read-only', readDeniedPaths: [tree] })
      await sandbox.init()
      sandbox.dispose()
      expect(sandbox.unlabeledReadDeniedPaths).toEqual([unlistable])
      expect(readLabelAces(api, tree)).toEqual([{ sid: 'S-1-16-8192', mask: abi.READ_DENY_LABEL_POLICY }])
      // The files on either side of the unlisted folder carry the (inherited) label: the walk went on.
      for (const labeled of [sibling, after]) {
        expect(readSacl(api, labeled).find(ace => ace.type === abi.SYSTEM_MANDATORY_LABEL_ACE_TYPE), labeled)
          .toMatchObject({ sid: 'S-1-16-8192', mask: abi.READ_DENY_LABEL_POLICY })
      }
      // The reporting form returns the same list; the writer form (no collector) still fails closed.
      expect(denyConfinedReadTree(tree)).toEqual({ unlabeled: [], unlisted: [unlistable] })
      expect(() => { denyConfinedRead(tree) }).toThrow(expect.objectContaining({ code: 'EPERM', syscall: 'scandir' }))
    } finally {
      allowListing(unlistable)
    }
  })

  it('denyConfinedReadTree returns the files it may not relabel and labels the rest; other failures throw', async () => {
    const api = await win32()
    const root = scratch()
    const tree = join(root, 'keys')
    mkdirSync(tree)
    const unlabelable = join(tree, 'moved-in.key')
    const labelable = join(tree, 'tls.key')
    for (const file of [unlabelable, labelable]) writeFileSync(file, 'secret')
    modifyOnlyAcl(unlabelable)
    expect(denyConfinedReadTree(tree)).toEqual({ unlabeled: [unlabelable], unlisted: [] })
    expect(readLabelAces(api, tree)).toEqual([{ sid: 'S-1-16-8192', mask: abi.READ_DENY_LABEL_POLICY }])
    expect(readSacl(api, labelable).find(ace => ace.type === abi.SYSTEM_MANDATORY_LABEL_ACE_TYPE))
      .toMatchObject({ sid: 'S-1-16-8192', mask: abi.READ_DENY_LABEL_POLICY })
    expect(denyConfinedReadTree(join(root, 'absent'))).toEqual({ unlabeled: [], unlisted: [] })
    const failing = vi.spyOn(api, 'setNamedSecurityInfoW').mockReturnValue(1307)
    try {
      writeFileSync(join(root, 'fresh.key'), 'secret')
      expect(() => denyConfinedReadTree(join(root, 'fresh.key'), api)).toThrow(expect.objectContaining({ win32Code: 1307 }))
    } finally {
      failing.mockRestore()
    }
  })

  it('denyConfinedRead labels one path standalone (the writer-side form) and skips a missing one', async () => {
    const api = await win32()
    const root = scratch()
    const file = join(root, '.credentials.yaml')
    writeFileSync(file, 'secret')
    denyConfinedRead(file)
    denyConfinedRead(join(root, 'absent.yaml'))
    expect(readLabelAces(api, file)).toEqual([{ sid: 'S-1-16-8192', mask: abi.READ_DENY_LABEL_POLICY }])
  })

  it('volumeKeepsLabels: the NTFS temp volume keeps security descriptors, for an existing and a not-yet-created path', () => {
    const root = scratch()
    expect(volumeKeepsLabels(root)).toBe(true)
    expect(volumeKeepsLabels(join(root, 'not', 'yet', '.credentials.yaml'))).toBe(true)
  })

  it('a labeled secret denies a Low child the execute-mapped read (the label carries no-execute-up)', async () => {
    expect(abi.READ_DENY_LABEL_POLICY).toBe(0x7) // no-write-up | no-read-up | no-execute-up
    const root = scratch()
    const secret = join(root, 'secret.key')
    const control = join(root, 'plain.txt')
    writeFileSync(secret, 'SECRET')
    writeFileSync(control, 'PLAIN!')
    const sandbox = new AclSandbox({ writableDirs: [], mode: 'read-only', readDeniedPaths: [secret] })
    await sandbox.init()
    try {
      const koffiPath = createRequire(import.meta.url).resolve('koffi')
      const probe = async (file: string): Promise<string> => {
        const result = await sandbox.spawn({ command: process.execPath, args: ['-e', EXECUTE_MAPPED_READ, koffiPath, file] }).wait()
        expect(result.exitCode, result.stderr.toString('utf8')).toBe(0)
        return result.stdout.toString('utf8').trim()
      }
      expect(await probe(secret)).toBe('EXEC-OPEN: DENIED')
      // The control proves the probe reads an unlabeled file's content this way.
      expect(await probe(control)).toBe('EXEC-READ: PLAIN!')
    } finally {
      sandbox.dispose()
    }
  }, 60_000)

  it('dispose revokes the revocable temp ACE and label and keeps the standing workspace pair (self-managed flow)', async () => {
    const api = await win32()
    const workspaceDir = scratch()
    const tempDir = scratch()
    const sandbox = new AclSandbox({
      writableDirs: [workspaceDir],
      tempDir,
      writeSid: 'S-1-4-9000-3',
      tempWriteSid: 'S-1-4-9000-3-1',
      mode: 'workspace-write',
    })
    await sandbox.init()
    sandbox.dispose()
    const workspaceAces = readDirectAces(api, workspaceDir)
    expect(workspaceAces.some(ace => ace.sid === 'S-1-4-9000-3')).toBe(true)
    expect(readLabelAces(api, workspaceDir)).toEqual([
      { sid: 'S-1-16-4096', mask: abi.SYSTEM_MANDATORY_LABEL_NO_WRITE_UP },
    ])
    const tempAces = readDirectAces(api, tempDir)
    expect(tempAces.some(ace => ace.sid === 'S-1-4-9000-3-1')).toBe(false)
    expect(readLabelAces(api, tempDir)).toEqual([])
  })

  it('rejects an overlapping private temp directory before applying either capability', async () => {
    const workspaceDir = scratch()
    const nestedTemp = join(workspaceDir, 'temp')
    const writeSid = 'S-1-4-9000-30'
    const privateTempSid = 'S-1-4-9000-30-1'
    mkdirSync(nestedTemp)
    const sandbox = new AclSandbox({
      writableDirs: [workspaceDir],
      tempDir: nestedTemp,
      writeSid,
      tempWriteSid: privateTempSid,
      mode: 'workspace-write',
    })

    await expect(sandbox.init()).rejects.toThrow(/private temp directory must be disjoint/u)
    const api = await win32()
    expect(readDirectAces(api, workspaceDir).some(ace => ace.sid === writeSid)).toBe(false)
    expect(readDirectAces(api, nestedTemp).some(ace => ace.sid === privateTempSid)).toBe(false)
  })

  it('workspace-write without a write SID fails at construction; the token layer guards the same contract', () => {
    const dir = scratch()
    expect(() => new AclSandbox({ writableDirs: [dir], tempDir: null, mode: 'workspace-write' }))
      .toThrow(/requires a write SID/)
    expect(() => new AclSandbox({ writableDirs: [dir], writeSid: 'S-1-4-1-1', mode: 'workspace-write' }))
      .toThrow(/requires an explicit private temp directory or null/)
    expect(() => new AclSandbox({ writableDirs: [dir], tempDir: dir, writeSid: 'S-1-4-1-1', mode: 'workspace-write' }))
      .toThrow(/requires a temp write SID/)
    expect(() => new AclSandbox({
      writableDirs: [dir],
      tempDir: dir,
      writeSid: 'S-1-4-1-1',
      tempWriteSid: 'S-1-4-1-1',
      mode: 'workspace-write',
    })).toThrow(/must be distinct/)
    expect(() => createRestrictedToken({} as never, 0n as never, 0n as never, [], { world: 0n as never }, 'workspace-write'))
      .toThrow(/requires at least one write SID/)
  })

  it('the per-path lock is exclusive: a second immediate lock attempt fails with ERROR_LOCK_VIOLATION until release', async () => {
    const api = await win32()
    const dir = scratch()
    const lockPath = lockFilePath(api, dir)
    const open = (): NativePtr => api.createFileW(
      lockPath, abi.GENERIC_READ | abi.GENERIC_WRITE,
      abi.FILE_SHARE_READ | abi.FILE_SHARE_WRITE, null, abi.OPEN_ALWAYS, 0, null,
    )
    const first = open()
    const second = open()
    expect(isInvalidHandle(first)).toBe(false)
    expect(isInvalidHandle(second)).toBe(false)
    try {
      expect(api.lockFileEx(first, abi.LOCKFILE_EXCLUSIVE_LOCK, 0, 1, 0, allocOverlapped())).toBe(1)
      expect(api.lockFileEx(second, abi.LOCKFILE_EXCLUSIVE_LOCK | abi.LOCKFILE_FAIL_IMMEDIATELY, 0, 1, 0, allocOverlapped())).toBe(0)
      expect(api.getLastError()).toBe(abi.ERROR_LOCK_VIOLATION)
      expect(api.unlockFileEx(first, 0, 1, 0, allocOverlapped())).toBe(1)
      expect(api.lockFileEx(second, abi.LOCKFILE_EXCLUSIVE_LOCK | abi.LOCKFILE_FAIL_IMMEDIATELY, 0, 1, 0, allocOverlapped())).toBe(1)
      expect(api.unlockFileEx(second, 0, 1, 0, allocOverlapped())).toBe(1)
    } finally {
      api.closeHandle(first)
      api.closeHandle(second)
      rmSync(lockPath, { force: true })
    }
  })

  it('withPathLock serializes the action and releases the lock even when the action throws', async () => {
    const api = await win32()
    const dir = scratch()
    const lockPath = lockFilePath(api, dir)
    let attempts = 0
    expect(() => withPathLock(api, dir, () => {
      attempts++
      throw new Error('action failure')
    })).toThrow('action failure')
    expect(attempts).toBe(1)
    // The lock was released: a fresh immediate lock succeeds.
    const handle = api.createFileW(
      lockPath, abi.GENERIC_READ | abi.GENERIC_WRITE,
      abi.FILE_SHARE_READ | abi.FILE_SHARE_WRITE, null, abi.OPEN_ALWAYS, 0, null,
    )
    expect(isInvalidHandle(handle)).toBe(false)
    try {
      expect(api.lockFileEx(handle, abi.LOCKFILE_EXCLUSIVE_LOCK | abi.LOCKFILE_FAIL_IMMEDIATELY, 0, 1, 0, allocOverlapped())).toBe(1)
      expect(api.unlockFileEx(handle, 0, 1, 0, allocOverlapped())).toBe(1)
    } finally {
      api.closeHandle(handle)
      rmSync(lockPath, { force: true })
    }
  })

  it('the applied grant mask carries DELETE and FILE_DELETE_CHILD (never WRITE_DAC/WRITE_OWNER)', async () => {
    const api = await win32()
    const dir = scratch()
    const sandbox = new AclSandbox({ writableDirs: [dir], tempDir: null, writeSid: 'S-1-4-1234-5', mode: 'workspace-write' })
    try {
      await sandbox.init()
      const grant = readDirectAces(api, dir).find(ace => ace.sid === 'S-1-4-1234-5')
      expect(grant).toBeDefined()
      const mask = grant?.mask ?? 0
      expect(mask).toBe(abi.GRANT_MASK)
      expect(mask & abi.DELETE).toBe(abi.DELETE)
      expect(mask & abi.FILE_DELETE_CHILD).toBe(abi.FILE_DELETE_CHILD)
      expect(mask & 0x00040000).toBe(0) // WRITE_DAC must never be granted
      expect(mask & 0x00080000).toBe(0) // WRITE_OWNER must never be granted
    } finally {
      sandbox.dispose()
    }
  })
})
