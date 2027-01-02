/**
 * AclWriteGrant failure-path tests with minimal stub binding tables: create
 * fails closed on SID-parse failure,
 * dispose aggregates revocation and SID-free failures into an
 * AggregateError. Pure stubs — no real Win32 calls, so these run on every
 * platform; the real-FFI round-trip lives in grant.spec.ts (win32 only).
 */

import { describe, expect, it, vi } from 'vitest'
import { tmpdir } from 'node:os'
import koffi from 'koffi'

import type { NativePtr, Win32Bindings } from '../src/ffi.ts'
import { AclWriteGrant } from '../src/index.ts'
import * as abi from '../src/win32-abi.ts'

const PVOID = koffi.pointer('void')

/** Stub binding table: only the members a test drives, so the rest are never called. */
function stubBindings(overrides: Partial<Win32Bindings>): Win32Bindings {
  return overrides as Win32Bindings
}

/** Distinct addresses for the parsed capability (42), Low and world SIDs (43, 44), and ACL storage (11). */
function grantApi() {
  const state = { failReads: false }
  const calls = {
    convertStringSidToSidW: vi.fn((_sid: string, slot: NativePtr) => {
      koffi.encode(slot, PVOID, 42n)
      return 1
    }),
    createWellKnownSid: vi.fn<Win32Bindings['createWellKnownSid']>(() => 1),
    isValidSid: vi.fn(() => 1),
    getLengthSid: vi.fn(() => 12),
    localAlloc: vi.fn(() => 11n as NativePtr)
      .mockReturnValueOnce(43n as NativePtr)
      .mockReturnValueOnce(44n as NativePtr),
    initializeAcl: vi.fn(() => 1),
    addMandatoryAce: vi.fn(() => 1),
    getTempPathW: vi.fn((_length: number, buffer: Buffer) => {
      const temp = tmpdir().endsWith('/') || tmpdir().endsWith('\\') ? tmpdir() : `${tmpdir()}/`
      buffer.write(temp, 'utf16le')
      return temp.length
    }),
    createFileW: vi.fn(() => 7n as NativePtr),
    lockFileEx: vi.fn(() => 1),
    unlockFileEx: vi.fn(() => 1),
    closeHandle: vi.fn(() => 1),
    getNamedSecurityInfoW: vi.fn((
      _path: unknown, _type: unknown, _info: unknown, _owner: unknown, _group: unknown,
      dacl: NativePtr, sacl: NativePtr, descriptor: NativePtr,
    ) => {
      if (state.failReads) return 2 // ERROR_FILE_NOT_FOUND — the revoke's read fails
      koffi.encode(dacl, PVOID, 0n) // no explicit DACL: the merge builds one
      koffi.encode(sacl, PVOID, 0n)
      koffi.encode(descriptor, PVOID, 0n)
      return 0
    }),
    setEntriesInAclW: vi.fn((_count: unknown, _entries: unknown, _old: unknown, newAcl: NativePtr) => {
      koffi.encode(newAcl, PVOID, 9n)
      return 0
    }),
    setNamedSecurityInfoW: vi.fn(() => 0),
    localFree: vi.fn(() => 0n as NativePtr),
    getLastError: vi.fn(() => 2),
    formatMessageW: vi.fn(() => 0),
  }
  return { api: stubBindings(calls), calls, failReads: () => { state.failReads = true } }
}

describe('AclWriteGrant failure paths', () => {
  it('create fails closed: a SID parse failure throws before anything is granted', () => {
    const api = {
      convertStringSidToSidW: vi.fn(() => 0),
      getLastError: vi.fn(() => 87),
      formatMessageW: vi.fn(() => 0),
    } as unknown as Win32Bindings
    expect(() => AclWriteGrant.create('S-1-4-abc-1', api)).toThrow(/ConvertStringSidToSidW/)
  })

  it('create fails closed: a null SID pointer is rejected', () => {
    const api = {
      convertStringSidToSidW: vi.fn((_sid: string, slot: NativePtr) => {
        koffi.encode(slot, PVOID, 0n)
        return 1
      }),
      getLastError: vi.fn(() => 87),
      formatMessageW: vi.fn(() => 0),
    } as unknown as Win32Bindings
    expect(() => AclWriteGrant.create('S-1-4-42-42', api)).toThrow(/null SID/)
  })

  it('dispose aggregates a failing revocation into an AggregateError (best-effort cleanup)', () => {
    const { api, failReads } = grantApi()
    const grant = AclWriteGrant.create('S-1-4-42-42', api)
    grant.add('C:\\granted')
    expect(grant.paths).toEqual(['C:\\granted'])
    failReads()
    expect(() =>{  grant.dispose() }).toThrow(AggregateError)
  })

  it('dispose aggregates a failing SID free into an AggregateError', () => {
    const { api, calls } = grantApi()
    calls.localFree.mockReturnValueOnce(42n as NativePtr)
    const grant = AclWriteGrant.create('S-1-4-42-42', api)
    expect(calls.localFree).not.toHaveBeenCalled()
    expect(() => { grant.dispose() }).toThrow(AggregateError)
    expect(calls.localFree.mock.calls).toEqual([[42n], [43n], [44n]])
  })

  it.each([
    { sid: 'Low label', prior: [42n] },
    { sid: 'world', prior: [43n, 42n] },
  ])('frees only prior SIDs when the $sid allocation fails', ({ sid, prior }) => {
    const { api, calls } = grantApi()
    const alloc = calls.localAlloc.mockReset().mockReturnValue(0n as NativePtr)
    if (sid === 'world') alloc.mockReturnValueOnce(43n as NativePtr)
    calls.getLastError.mockReturnValue(8) // ERROR_NOT_ENOUGH_MEMORY
    expect(() => AclWriteGrant.create('S-1-4-42-42', api)).toThrow(expect.objectContaining({ api: 'LocalAlloc', win32Code: 8 }))
    expect(calls.createWellKnownSid).toHaveBeenCalledTimes(sid === 'world' ? 1 : 0)
    expect(calls.localFree.mock.calls).toEqual(prior.map(pointer => [pointer]))
  })

  it.each([
    { sid: 'Low label', type: abi.WinLowLabelSid, released: [43n, 42n] },
    { sid: 'world', type: abi.WinWorldSid, released: [44n, 43n, 42n] },
  ])('frees the failed $sid buffer and each prior SID exactly once', ({ type, released }) => {
    const { api, calls } = grantApi()
    calls.createWellKnownSid.mockImplementation(requested => requested === type ? 0 : 1)
    calls.getLastError.mockReturnValue(87)
    expect(() => AclWriteGrant.create('S-1-4-42-42', api)).toThrow(expect.objectContaining({ api: 'CreateWellKnownSid', win32Code: 87 }))
    expect(calls.localFree.mock.calls).toEqual(released.map(pointer => [pointer]))
  })
})
