// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { DraftSnapshot } from '../src/client/contract/draft-editor.ts'
import {
  createConversationStore, readConversationDraft, readConversationViewPreference, restoredViewRequest, writeConversationDraft,
} from '../src/client/stores.ts'

const KEY = 'dsh.conversation'

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('createConversationStore', () => {
  it('owns the selected View and one-shot View requests', () => {
    const store = createConversationStore().create()
    expect(store.store.getSnapshot()).toEqual({ view: null, viewRequest: null })

    store.actions.setView('chat')
    expect(store.store.getSnapshot()).toEqual({
      view: 'chat',
      viewRequest: null,
    })

    store.actions.openView('trajectory', { kind: 'tool-call', callId: 'call-1' })
    expect(store.store.getSnapshot()).toMatchObject({
      view: 'trajectory',
      viewRequest: { view: 'trajectory', focus: { kind: 'tool-call', callId: 'call-1' } },
    })
    store.actions.completeViewRequest()
    expect(store.store.getSnapshot().viewRequest).toBeNull()
  })

  it('drops a restored View request whose focus has no kind tag', () => {
    localStorage.setItem(`${KEY}.legacy`, JSON.stringify({
      draft: '', view: 'trajectory', viewRequest: { view: 'trajectory', focus: 'call-1' },
    }))
    const legacy = createConversationStore().create('legacy')
    expect(restoredViewRequest(legacy.store.getSnapshot().viewRequest)).toBeNull()
    for (const malformed of [null, 'trajectory', { focus: { kind: 'tool-call' } }, { view: 'trajectory' }, { view: 'trajectory', focus: null }, { view: 'trajectory', focus: { callId: 'x' } }]) {
      expect(restoredViewRequest(malformed)).toBeNull()
    }
    const request = { view: 'trajectory', focus: { kind: 'request', turn: 3, step: 2 } }
    expect(restoredViewRequest(request)).toBe(request)
  })

  it('persists per Session scope and clears the persisted value', () => {
    const first = createConversationStore().create('sess-1')
    first.actions.setView('chat')
    expect(localStorage.getItem(`${KEY}.sess-1`)).not.toBeNull()
    expect(localStorage.getItem(`${KEY}.sess-2`)).toBeNull()

    const restored = createConversationStore().create('sess-1')
    expect(restored.store.getSnapshot()).toMatchObject({
      view: 'chat',
    })

    first.clearPersisted()
    expect(localStorage.getItem(`${KEY}.sess-1`)).toBeNull()
  })

  it('creates independent live instances', () => {
    const handle = createConversationStore()
    const first = handle.create()
    const second = handle.create()
    first.actions.setView('only first')
    expect(second.store.getSnapshot().view).toBeNull()
  })

  it('reads only a usable persisted View preference', () => {
    const sessionId = 'sess-1' as SessionId
    const store = createConversationStore().create(sessionId)
    store.actions.setView('trajectory')
    expect(readConversationViewPreference(sessionId)).toBe('trajectory')

    localStorage.setItem(`${KEY}.${sessionId}`, '{invalid')
    expect(readConversationViewPreference(sessionId)).toBeNull()
  })

  it('saves structured references under their own draft record and persists their removal', () => {
    const sessionId = 'structured' as SessionId
    const draft: DraftSnapshot = {
      text: '🙂 @file @file',
      references: [3, 9].map(offset => ({
        source: 'reference', ref: '@file', label: 'file', appearance: 'file',
        clipboardText: '@file', offset, length: 5, invalid: true,
      })),
    }
    const store = createConversationStore().create(sessionId)
    writeConversationDraft(sessionId, draft)
    store.actions.setView('trajectory')

    expect(JSON.parse(localStorage.getItem(`${KEY}.draft.${sessionId}`)!)).toEqual(draft)
    expect(JSON.parse(localStorage.getItem(`${KEY}.${sessionId}`)!)).toEqual({ view: 'trajectory', viewRequest: null })
    expect(readConversationDraft(sessionId)).toEqual(draft)
    expect(readConversationDraft('another-session' as SessionId)).toEqual({ text: '', references: [] })

    writeConversationDraft(sessionId, { text: '', references: [] })
    expect(readConversationDraft(sessionId)).toEqual({ text: '', references: [] })
    expect(readConversationViewPreference(sessionId)).toBe('trajectory')
  })

  it('reads a legacy draft without rewriting the saved record', () => {
    const sessionId = 'legacy' as SessionId
    const raw = JSON.stringify({ draft: '🙂 draft\nsecond line', view: 'chat' })
    localStorage.setItem(`${KEY}.${sessionId}`, raw)
    expect(readConversationDraft(sessionId)).toEqual({ text: '🙂 draft\nsecond line', references: [] })
    expect(localStorage.getItem(`${KEY}.${sessionId}`)).toBe(raw)
  })

  it.each(['null', '42', '"text"', '[]', '{}', '{invalid'])('ignores unusable saved records: %s', (raw) => {
    const sessionId = 'invalid-record' as SessionId
    localStorage.setItem(`${KEY}.${sessionId}`, raw)
    expect(readConversationDraft(sessionId)).toEqual({ text: '', references: [] })
    expect(readConversationViewPreference(sessionId)).toBeNull()
    expect(localStorage.getItem(`${KEY}.${sessionId}`)).toBe(raw)
  })

  it.each([
    null,
    42,
    { text: 'missing references' },
    { text: '@entry', references: [{
      source: 'reference', ref: '@entry', label: 'entry', clipboardText: '@entry', offset: 1, length: 6,
    }] },
  ])('ignores an invalid saved draft while retaining a usable View: %j', (draft) => {
    const sessionId = 'invalid-draft' as SessionId
    localStorage.setItem(`${KEY}.${sessionId}`, JSON.stringify({ draft, view: 'chat' }))
    expect(readConversationDraft(sessionId)).toEqual({ text: '', references: [] })
    expect(readConversationViewPreference(sessionId)).toBe('chat')
  })

  it.each([{}, { view: null }, { view: 7 }])('reads a draft independently of an unusable View: %j', (view) => {
    const sessionId = 'invalid-view' as SessionId
    localStorage.setItem(`${KEY}.${sessionId}`, JSON.stringify({ draft: 'saved', ...view }))
    expect(readConversationDraft(sessionId)).toEqual({ text: 'saved', references: [] })
    expect(readConversationViewPreference(sessionId)).toBeNull()
  })

  it('a second store instance cannot rewrite a sent draft', () => {
    const sessionId = 'two-instances' as SessionId
    const first = createConversationStore().create(sessionId)
    writeConversationDraft(sessionId, { text: 'sent text', references: [] })
    const second = createConversationStore().create(sessionId)
    writeConversationDraft(sessionId, { text: '', references: [] })
    first.actions.setView('trajectory')
    second.actions.setView('chat')
    expect(readConversationDraft(sessionId)).toEqual({ text: '', references: [] })
    expect(readConversationViewPreference(sessionId)).toBe('chat')
  })

  it('reads the draft record, not an older draft left in the View record', () => {
    const sessionId = 'migrated' as SessionId
    localStorage.setItem(`${KEY}.${sessionId}`, JSON.stringify({ draft: 'already sent', view: 'chat', viewRequest: null }))
    expect(readConversationDraft(sessionId)).toEqual({ text: 'already sent', references: [] })
    writeConversationDraft(sessionId, { text: '', references: [] })
    createConversationStore().create(sessionId).actions.setView('trajectory')
    expect(readConversationDraft(sessionId)).toEqual({ text: '', references: [] })
    expect(readConversationViewPreference(sessionId)).toBe('trajectory')
  })

  it('returns empty preferences for a missing record', () => {
    const sessionId = 'missing' as SessionId
    expect(readConversationDraft(sessionId)).toEqual({ text: '', references: [] })
    expect(readConversationViewPreference(sessionId)).toBeNull()
  })

  it('returns empty preferences when browser storage is absent', () => {
    vi.stubGlobal('localStorage', undefined)
    try {
      const sessionId = 'unavailable' as SessionId
      expect(readConversationDraft(sessionId)).toEqual({ text: '', references: [] })
      expect(readConversationViewPreference(sessionId)).toBeNull()
    } finally { vi.unstubAllGlobals() }
  })

  it('returns empty preferences when browser storage denies access', () => {
    const read = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Storage access denied', 'SecurityError')
    })
    try {
      const sessionId = 'denied' as SessionId
      expect(readConversationDraft(sessionId)).toEqual({ text: '', references: [] })
      expect(readConversationViewPreference(sessionId)).toBeNull()
      expect(read.mock.calls).toEqual([[`${KEY}.draft.${sessionId}`], [`${KEY}.${sessionId}`]])
    } finally { read.mockRestore() }
  })
})
