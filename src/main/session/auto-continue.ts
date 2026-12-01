import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { getLocale } from '@shared/i18n'
import type { CliProvider } from '@shared/types'

/** A real reply can mention these errors. Only a short failure text is the dropped turn. */
const AUTO_CONTINUE_TEXT_LIMIT = 240
const CURSOR_DISCONNECT_NOTICE = 'Cursor 连接中断，正在发送「{word}」。'
const CURSOR_RETRY_NOTICE = 'Cursor 连接中断，正在重试上一条消息。'
const CODEX_CAPACITY_NOTICE = 'Codex 所选模型已满载，正在发送「{word}」。'

const CURSOR_RETRIABLE = /^(?:Error:\s*)?RetriableError:\s*(\S[^\r\n]*)$/
const FOLLOWING_SENTENCE = /[.!?;。！？；]\s+\S/

export type AutoContinueMode = 'continue' | 'retry'
export type CursorCheckpointReader = (sessionId: string) => string | undefined

/**
 * Cursor marks a dropped model request with the `RetriableError` class, e.g.
 * `RetriableError: [unavailable] HTTP 502` or `RetriableError: Stream ended without turnEnded ...`.
 * The whole text has to be that one-clause failure. A reply that explains or merely mentions it is left alone.
 */
export function isCursorRetriableDisconnect(text: string | undefined): boolean {
  if (!text) return false
  const clean = text.trim()
  if (!clean || clean.length > AUTO_CONTINUE_TEXT_LIMIT) return false
  const message = CURSOR_RETRIABLE.exec(clean)?.[1]
  return !!message && !FOLLOWING_SENTENCE.test(message)
}

/**
 * Codex reports `server_is_overloaded` as `Selected model is at capacity. Please try a different model.`
 * The adapter often sends that sentence as the whole assistant reply and still stops with `end_turn`.
 * A longer reply that merely mentions it is left alone.
 */
export function isCodexModelCapacity(text: string | undefined): boolean {
  if (!text) return false
  const clean = text.trim()
  if (!clean || clean.length > AUTO_CONTINUE_TEXT_LIMIT) return false
  return /^(?:Error:\s*)?Selected model is at capacity\.?(?: Please try a different model\.)?$/.test(clean)
}

export function isAutomaticContinueFailure(provider: CliProvider, text: string | undefined): boolean {
  if (provider === 'cursor') return isCursorRetriableDisconnect(text)
  if (provider === 'codex') return isCodexModelCapacity(text)
  return false
}

/** English interface language asks the model to continue in English. */
export function automaticContinuePrompt(): string {
  return getLocale() === 'en' ? 'continue' : '继续'
}

export function automaticContinueNotice(provider: CliProvider, mode: AutoContinueMode = 'continue'): string {
  if (provider === 'codex') return CODEX_CAPACITY_NOTICE
  return mode === 'retry' ? CURSOR_RETRY_NOTICE : CURSOR_DISCONNECT_NOTICE
}

function findCursorStoreDb(sessionId: string, cursorHome: string): string | undefined {
  if (!sessionId || /[\\/]|^\.\.?$/.test(sessionId)) return undefined
  const acpDb = path.join(cursorHome, 'acp-sessions', sessionId, 'store.db')
  if (fs.existsSync(acpDb)) return acpDb
  const chatsRoot = path.join(cursorHome, 'chats')
  try {
    for (const ws of fs.readdirSync(chatsRoot)) {
      const legacyDb = path.join(chatsRoot, ws, sessionId, 'store.db')
      if (fs.existsSync(legacyDb)) return legacyDb
    }
  } catch {
    return undefined
  }
  return undefined
}

/**
 * Reads Cursor CLI's committed `latestRootBlobId` from its local SQLite store.
 * Returns `''` when the store exists with no committed checkpoint yet, a non-empty
 * hex hash when a checkpoint is committed, or `undefined` when unavailable.
 */
export function readCursorRootBlobId(
  sessionId: string,
  cursorHome = path.join(os.homedir(), '.cursor')
): string | undefined {
  const dbPath = findCursorStoreDb(sessionId, cursorHome)
  if (!dbPath) return undefined
  let db: DatabaseSync | undefined
  try {
    db = new DatabaseSync(dbPath, { readOnly: true })
    const row = db.prepare("SELECT value FROM meta WHERE key = '0'").get() as { value?: string } | undefined
    if (!row?.value) return ''
    const meta = JSON.parse(Buffer.from(row.value, 'hex').toString('utf8'))
    return typeof meta?.latestRootBlobId === 'string' ? meta.latestRootBlobId : undefined
  } catch {
    return undefined
  } finally {
    try { db?.close() } catch { /* ignore */ }
  }
}

/**
 * Chooses whether Cursor disconnect recovery should resend the original message
 * (`retry`) or send `继续` / `continue` (`continue`).
 *
 * Cursor CLI only advances `latestRootBlobId` once the server delivers a checkpoint.
 * If a turn disconnects before any checkpoint lands, the session rolls back to the
 * previous root and sending「继续」drops the user's message.
 */
export function decideAutoContinueMode(params: {
  provider: CliProvider
  promptSent: boolean
  beforeCheckpoint?: string
  afterCheckpoint?: string
  priorUserMessages: number
  hasTurnProgress: boolean
}): AutoContinueMode {
  if (params.provider !== 'cursor') return 'continue'
  if (!params.promptSent) return 'retry'
  const { beforeCheckpoint, afterCheckpoint } = params
  if (afterCheckpoint !== undefined) {
    if (afterCheckpoint === '') return 'retry'
    if (beforeCheckpoint !== undefined && afterCheckpoint === beforeCheckpoint) return 'retry'
    return 'continue'
  }
  if (params.priorUserMessages === 0 && !params.hasTurnProgress) return 'retry'
  return 'continue'
}
