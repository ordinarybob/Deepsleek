/** Per-session Conversation store shared by the shell body and header, and the per-session saved draft. */
import { defineStore, type EngineStoreHandle } from '@deepseek-ai/dsh-client-store'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { ConversationStoreState } from './contract/views.ts'
import type { DraftSnapshot } from './contract/draft-editor.ts'
import { parseStoredDraft } from './draft.ts'

const CONVERSATION_STORE_KEY = 'dsh.conversation'
/**
 * Saved-draft key prefix. The draft has its own record so that View writes
 * (which rewrite the whole Conversation store value) can never put back an old draft.
 */
const CONVERSATION_DRAFT_KEY = `${CONVERSATION_STORE_KEY}.draft`

/** Declared write set for the Conversation shell. */
type ConversationActions = {
  setView: (draft: ConversationStoreState, view: string) => void
  openView: (draft: ConversationStoreState, view: string, focus: string) => void
  completeViewRequest: (draft: ConversationStoreState) => void
}

/**
 * Declare per-session View selection.
 * @returns the store handle.
 */
export function createConversationStore(): EngineStoreHandle<ConversationStoreState, ConversationActions> {
  return defineStore({
    init: (): ConversationStoreState => ({ view: null, viewRequest: null }),
    persist: CONVERSATION_STORE_KEY,
    actions: {
      setView: (d, view: string) => { d.view = view },
      openView: (d, view: string, focus: string) => {
        d.view = view
        d.viewRequest = { view, focus }
      },
      completeViewRequest: (d) => { d.viewRequest = null },
    },
  })
}

/**
 * Read a Session's draft before its input source is published to React.
 * A Session with no draft record yet reads the draft that older builds saved
 * inside the Conversation store record (one-time migration: the first
 * write creates the draft record, which is read from then on).
 * @param sessionId - Session-scoped persistence suffix.
 * @returns saved semantic content, or an empty document when storage is absent or invalid.
 */
export function readConversationDraft(sessionId: SessionId): DraftSnapshot {
  const empty: DraftSnapshot = { text: '', references: [] }
  if (typeof localStorage === 'undefined') return empty
  try {
    const raw = localStorage.getItem(`${CONVERSATION_DRAFT_KEY}.${sessionId}`)
    if (raw !== null) return parseStoredDraft(JSON.parse(raw)) ?? empty
    const legacy = localStorage.getItem(`${CONVERSATION_STORE_KEY}.${sessionId}`)
    if (legacy === null) return empty
    const stored: unknown = JSON.parse(legacy)
    if (typeof stored !== 'object' || stored === null || !('draft' in stored)) return empty
    return parseStoredDraft(stored.draft) ?? empty
  } catch (_error: unknown) {
    // Unavailable browser storage or malformed JSON has no usable saved draft.
    return empty
  }
}

/**
 * Save a Session's current draft under its own record.
 * @param sessionId - Session-scoped persistence suffix.
 * @param draft - the complete semantic document.
 */
export function writeConversationDraft(sessionId: SessionId, draft: DraftSnapshot): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(`${CONVERSATION_DRAFT_KEY}.${sessionId}`, JSON.stringify(draft))
  } catch (_error: unknown) {
    // Storage failures (quota, private mode) only disable draft persistence, never editing.
  }
}

/**
 * Read the persisted View preference before the Slot store is materialized.
 * @param sessionId - Session-scoped persistence suffix.
 * @returns the preferred View id, or null when storage has no usable value.
 */
export function readConversationViewPreference(sessionId: SessionId): string | null {
  if (typeof localStorage === 'undefined') return null
  try {
    const raw = localStorage.getItem(`${CONVERSATION_STORE_KEY}.${sessionId}`)
    if (raw === null) return null
    const stored: unknown = JSON.parse(raw)
    if (typeof stored !== 'object' || stored === null || !('view' in stored)) return null
    return typeof stored.view === 'string' ? stored.view : null
  } catch {
    return null
  }
}
