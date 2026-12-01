import { performance } from 'node:perf_hooks'
import { visibleOutputTps } from '../src/shared/turn-performance'
import type { ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { PassThrough, Writable } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS, type CliProvider, type Item, type SendRequest, type ThreadMeta } from '../src/shared/types'
import { attachmentsFor } from '../src/main/attachments'
import { killTree } from '../src/main/cli'
import { spawnProvider } from '../src/main/session/provider'
import { setLanguage } from '../src/shared/i18n'
import {
  decideAutoContinueMode, isCodexModelCapacity, isCursorRetriableDisconnect, readCursorRootBlobId, SessionManager
} from '../src/main/sessions'
import type { Store } from '../src/main/store'

vi.mock('../src/main/turn-files', () => ({ snapshotTurnFiles: vi.fn(async () => []), changedTurnFiles: vi.fn(async () => []) }))
vi.mock('../src/main/skills', () => ({ syncAllManagedSkills: vi.fn() }))
vi.mock('../src/main/git', () => ({ createWorktree: vi.fn() }))
vi.mock('../src/main/session/provider', async (original) => ({
  ...await original<typeof import('../src/main/session/provider')>(),
  resolveLaunch: () => ({ cli: { command: 'mock-agent', prefixArgs: [] } }),
  providerApiKey: () => 'mock-key',
  spawnProvider: vi.fn()
}))
vi.mock('../src/main/cli', async (original) => ({
  ...await original<typeof import('../src/main/cli')>(),
  killTree: vi.fn((child: ChildProcess) => {
    Object.assign(child, { exitCode: 0 })
    child.emit('close', 0)
  })
}))

const HTTP_502 = 'Error: RetriableError: [unavailable] HTTP 502'
const HTTP_503 = 'Error: RetriableError: [unavailable] HTTP 503'
const HTTP2_CANCEL = 'Error: RetriableError: [canceled] http/2 stream closed with error code CANCEL (0x8)'
const STREAM_DROPPED = 'Error: RetriableError: Stream ended without turnEnded — connection likely dropped mid-stream'
const CODEX_CAPACITY = 'Selected model is at capacity. Please try a different model.'

interface RpcMessage {
  id?: number | string
  method?: string
  params?: any
  result?: any
  error?: { code: number; message: string; data?: unknown }
}

const managers: SessionManager[] = []
const tempDirs: string[] = []

function makeTempDir(prefix = 'agent-desktop-cursor-502-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function setup(
  provider: CliProvider = 'cursor',
  opts: {
    checkpoint?: (sessionId: string) => string | undefined
    dataDir?: string
    initialItems?: Item[]
    threadPatch?: Partial<ThreadMeta>
    supportsImage?: boolean
  } = {}
) {
  const prompts: Array<{ text: string; blocks: any[] }> = []
  const calls: RpcMessage[] = []
  let onPrompt: (id: number | string, child: ChildProcess) => void = (id) => {
    reply(childOf(id), { id, result: { stopReason: 'end_turn' } })
  }
  const children: ChildProcess[] = []
  const reply = (child: ChildProcess, message: RpcMessage) => {
    ;(child.stdout as PassThrough).write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
  }
  const childOf = (_id: number | string) => children.at(-1)!
  vi.mocked(spawnProvider).mockImplementation(() => {
    const stdout = new PassThrough()
    const child = Object.assign(new EventEmitter(), {
      stdout, stderr: new PassThrough(), exitCode: null,
      stdin: new Writable({ write(chunk, _encoding, callback) {
        for (const line of chunk.toString().split(/\n/)) {
          if (!line.trim()) continue
          const message: RpcMessage = JSON.parse(line)
          calls.push(message)
          if (message.method === 'session/prompt') {
            prompts.push({ text: message.params.prompt[0].text, blocks: message.params.prompt })
            onPrompt(message.id!, child)
          } else if (message.method && message.id !== undefined) {
            const result = message.method === 'session/new'
              ? { sessionId: 'test-session' }
              : message.method === 'initialize' && opts.supportsImage
                ? { agentCapabilities: { promptCapabilities: { image: true } } }
                : {}
            reply(child, { id: message.id, result })
          }
        }
        callback()
      } })
    }) as unknown as ChildProcess
    children.push(child)
    return child
  })
  const dataDir = opts.dataDir ?? os.tmpdir()
  const thread = { id: 'thread', projectId: 'project', cli: provider, mode: 'agent', title: 'Task', ...opts.threadPatch } as ThreadMeta
  const items: Item[] = [...(opts.initialItems ?? [])]
  const store = {
    dataDir, settings: { ...DEFAULT_SETTINGS },
    thread: (id: string) => id === thread.id ? thread : undefined,
    threads: () => [thread],
    project: () => ({ id: 'project', path: os.tmpdir() }),
    items: () => items, markItemsDirty: vi.fn(),
    updateThread: vi.fn((_id: string, patch: Partial<ThreadMeta>) => Object.assign(thread, patch))
  }
  const finished: Array<{ failed: boolean; stopped: boolean }> = []
  const emit = vi.fn()
  let checkpointReads = 0
  // Default mock for existing "continue" tests: simulates a committed checkpoint once the prompt ran.
  const readCheckpoint = opts.checkpoint ?? (() => (checkpointReads++ === 0 ? '' : 'committed-root-1'))
  const manager = new SessionManager(
    store as unknown as Store,
    emit,
    vi.fn(),
    (info) => {
      finished.push({ failed: info.failed, stopped: info.stopped })
    },
    undefined,
    undefined,
    undefined,
    undefined,
    readCheckpoint
  )
  managers.push(manager)
  const send = (prompt = '修复这个报错', extra: Partial<SendRequest> = {}) =>
    manager.send({ threadId: thread.id, prompt, model: 'auto', mode: 'agent', force: false, ...extra })
  return {
    manager, store, thread, send, prompts, calls, items, finished, children, emit,
    setPrompt(handler: (id: number | string, child: ChildProcess, index: number) => void) {
      onPrompt = (id, child) => handler(id, child, prompts.length)
    },
    reply,
    notice: (level: 'info' | 'error') => items.filter((item) => item.kind === 'notice' && item.level === level),
    idle: () => vi.waitFor(() => expect(manager.isRunning('thread')).toBe(false))
  }
}

afterEach(() => {
  for (const manager of managers.splice(0)) manager.stopAll()
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

describe('isCursorRetriableDisconnect', () => {
  it('matches any short one-clause Cursor RetriableError', () => {
    expect(isCursorRetriableDisconnect(`  ${HTTP_502}\n`)).toBe(true)
    expect(isCursorRetriableDisconnect('RetriableError: [unavailable] HTTP502')).toBe(true)
    expect(isCursorRetriableDisconnect(`  ${HTTP_503}\n`)).toBe(true)
    expect(isCursorRetriableDisconnect('RetriableError: [unavailable] HTTP503')).toBe(true)
    expect(isCursorRetriableDisconnect(HTTP2_CANCEL)).toBe(true)
    expect(isCursorRetriableDisconnect('RetriableError: [canceled] stream closed')).toBe(true)
    expect(isCursorRetriableDisconnect(STREAM_DROPPED)).toBe(true)
    expect(isCursorRetriableDisconnect('RetriableError: Request timed out after 1.5s')).toBe(true)
    expect(isCursorRetriableDisconnect('RetriableError: [unavailable]')).toBe(true)
    expect(isCursorRetriableDisconnect('RetriableError:')).toBe(false)
    expect(isCursorRetriableDisconnect(`${HTTP_502}\n${HTTP_503}`)).toBe(false)
    expect(isCursorRetriableDisconnect('HTTP 502')).toBe(false)
    expect(isCursorRetriableDisconnect(`${'已经完成了一段很长的说明。'.repeat(40)}\n${HTTP_502}`)).toBe(false)
    expect(isCursorRetriableDisconnect(`${'已经完成了一段很长的说明。'.repeat(40)}\n${HTTP2_CANCEL}`)).toBe(false)
    expect(isCursorRetriableDisconnect(undefined)).toBe(false)
  })
})

describe('Cursor HTTP 502 continue', () => {
  it.each([HTTP_502, HTTP_503, HTTP2_CANCEL, STREAM_DROPPED])('sends one 继续 on the same process after %s', async (failure) => {
    const ctx = setup()
    ctx.setPrompt((id, child, index) => {
      ctx.reply(child, index === 1
        ? { id, error: { code: -32603, message: failure } }
        : { id, result: { stopReason: 'end_turn' } })
    })
    await ctx.send()
    await ctx.idle()
    expect(ctx.prompts.map((prompt) => prompt.text)).toEqual(['修复这个报错', '继续'])
    expect(spawnProvider).toHaveBeenCalledTimes(1)
    expect(ctx.notice('info').map((item) => item.kind === 'notice' ? item.text : '')).toEqual(['Cursor 连接中断，正在发送「继续」。'])
    expect(ctx.notice('error')).toEqual([])
    expect(ctx.finished.map((info) => info.failed)).toEqual([false, false])
  })

  it('sends continue when the interface language is English', async () => {
    setLanguage('en')
    try {
      const ctx = setup()
      ctx.setPrompt((id, child, index) => {
        ctx.reply(child, index === 1
          ? { id, error: { code: -32603, message: HTTP_503 } }
          : { id, result: { stopReason: 'end_turn' } })
      })
      await ctx.send()
      await ctx.idle()
      expect(ctx.prompts.map((prompt) => prompt.text)).toEqual(['修复这个报错', 'continue'])
      expect(ctx.notice('info').map((item) => item.kind === 'notice' ? item.text : '')).toEqual(['The Cursor connection dropped. Sending “continue”.'])
      expect(ctx.notice('error')).toEqual([])
    } finally {
      setLanguage('system', 'zh-CN')
    }
  })

  it('shows the error when the automatic continue fails the same way', async () => {
    const ctx = setup()
    ctx.setPrompt((id, child) => {
      ctx.reply(child, { id, error: { code: -32603, message: HTTP_502 } })
    })
    await ctx.send()
    await ctx.idle()
    expect(ctx.prompts.map((prompt) => prompt.text)).toEqual(['修复这个报错', '继续'])
    expect(ctx.notice('error').at(-1)).toMatchObject({ text: HTTP_502 })
    expect(ctx.finished.map((info) => info.failed)).toEqual([false, true])
  })

  it.each([HTTP_502, STREAM_DROPPED])('sends 继续 when the whole assistant reply is %s', async (failure) => {
    const ctx = setup()
    ctx.setPrompt((id, child, index) => {
      if (index === 1) {
        ctx.reply(child, { method: 'session/update', params: { sessionId: 'test-session', update: {
          sessionUpdate: 'agent_message_chunk', content: { text: failure }
        } } })
      }
      ctx.reply(child, { id, result: { stopReason: 'end_turn' } })
    })
    await ctx.send()
    await ctx.idle()
    expect(ctx.prompts.map((prompt) => prompt.text)).toEqual(['修复这个报错', '继续'])
    expect(ctx.notice('error')).toEqual([])
    const results = ctx.items.filter((item) => item.kind === 'result')
    expect(results.map((item) => item.timing?.outcome)).toEqual(['failed', 'completed'])
    expect(results[0].timing?.firstVisibleOutputMs).toBeGreaterThanOrEqual(0)
    expect(results[1].timing?.firstVisibleOutputMs).toBeUndefined()
  })

  it('shows the error when the continue reply is the same short failure', async () => {
    const ctx = setup()
    ctx.setPrompt((id, child) => {
      ctx.reply(child, { method: 'session/update', params: { sessionId: 'test-session', update: {
        sessionUpdate: 'agent_message_chunk', content: { text: HTTP_502 }
      } } })
      ctx.reply(child, { id, result: { stopReason: 'end_turn' } })
    })
    await ctx.send()
    await ctx.idle()
    expect(ctx.prompts).toHaveLength(2)
    expect(ctx.notice('error').at(-1)).toMatchObject({ text: HTTP_502 })
    expect(ctx.items.filter((item) => item.kind === 'result').at(-1)).toMatchObject({ isError: true })
    expect(ctx.finished.at(-1)?.failed).toBe(true)
  })

  it('does not continue after the user stops the turn', async () => {
    const ctx = setup()
    let answer: ((id: number | string) => void) | undefined
    ctx.setPrompt((id) => {
      answer = () => ctx.reply(ctx.children.at(-1)!, { id, error: { code: -32603, message: HTTP_502 } })
    })
    const pending = ctx.send()
    await vi.waitFor(() => expect(answer).toBeTypeOf('function'))
    ctx.manager.stop('thread')
    answer!(1)
    await pending
    await ctx.idle()
    expect(ctx.prompts).toHaveLength(1)
    expect(ctx.notice('info').map((item) => item.kind === 'notice' ? item.text : '')).toContain('已停止')
    expect(ctx.finished).toEqual([{ failed: true, stopped: true }])
  })

  it('leaves a long reply that mentions the error alone', async () => {
    const ctx = setup()
    const long = `${'已经查过日志，连接偶尔会中断。'.repeat(30)}\n${HTTP_502}`
    ctx.setPrompt((id, child) => {
      ctx.reply(child, { method: 'session/update', params: { sessionId: 'test-session', update: {
        sessionUpdate: 'agent_message_chunk', content: { text: long }
      } } })
      ctx.reply(child, { id, result: { stopReason: 'end_turn' } })
    })
    await ctx.send()
    await ctx.idle()
    expect(ctx.prompts).toHaveLength(1)
    expect(ctx.notice('info')).toEqual([])
  })

  it('reloads a saved session when the process exits on the error', async () => {
    const ctx = setup()
    ctx.setPrompt((id, child, index) => {
      if (index === 1) {
        ctx.reply(child, { id, error: { code: -32603, message: HTTP_502 } })
        Object.assign(child, { exitCode: 1 })
        child.emit('close', 1)
        return
      }
      ctx.reply(child, { id, result: { stopReason: 'end_turn' } })
    })
    await ctx.send()
    await ctx.idle()
    expect(ctx.prompts.map((prompt) => prompt.text)).toEqual(['修复这个报错', '继续'])
    expect(spawnProvider).toHaveBeenCalledTimes(2)
    expect(ctx.calls.some((call) => call.method === 'session/load')).toBe(true)
  })

  it('sends the queued message after the continue, not instead of it', async () => {
    const ctx = setup()
    let answerFirst: (() => void) | undefined
    ctx.setPrompt((id, child, index) => {
      if (index === 1) answerFirst = () => ctx.reply(child, { id, error: { code: -32603, message: HTTP_502 } })
      else ctx.reply(child, { id, result: { stopReason: 'end_turn' } })
    })
    const pending = ctx.send()
    await vi.waitFor(() => expect(answerFirst).toBeTypeOf('function'))
    await ctx.send('排队的下一条', { delivery: 'queue' })
    answerFirst!()
    await pending
    await ctx.idle()
    expect(ctx.prompts.map((prompt) => prompt.text)).toEqual(['修复这个报错', '继续', '排队的下一条'])
  })

  it.each(['codex', 'claude'] as const)('does not continue a %s turn', async (provider) => {
    const ctx = setup(provider)
    ctx.setPrompt((id, child) => {
      ctx.reply(child, { id, error: { code: -32603, message: HTTP_502 } })
    })
    await ctx.send()
    await ctx.idle()
    expect(ctx.prompts).toHaveLength(1)
    expect(ctx.notice('error').at(-1)).toMatchObject({ text: HTTP_502 })
    expect(ctx.finished).toEqual([{ failed: true, stopped: false }])
  })
})

describe('isCodexModelCapacity', () => {
  it('matches a short Codex capacity failure', () => {
    expect(isCodexModelCapacity(`  ${CODEX_CAPACITY}\n`)).toBe(true)
    expect(isCodexModelCapacity(`Error: ${CODEX_CAPACITY}`)).toBe(true)
    expect(isCodexModelCapacity('Selected model is at capacity')).toBe(true)
    expect(isCodexModelCapacity("You've hit your usage limit.")).toBe(false)
    expect(isCodexModelCapacity(`${'已经完成了一段很长的说明。'.repeat(40)}\n${CODEX_CAPACITY}`)).toBe(false)
    expect(isCodexModelCapacity(undefined)).toBe(false)
  })
})

it('finishes a Codex quota rejection even when the adapter closes during the next turn', async () => {
  const ctx = setup('codex')
  const message = "You've hit your usage limit."
  vi.mocked(killTree).mockImplementationOnce(() => {})
  let finishNext: (() => void) | undefined
  ctx.setPrompt((id, child, index) => {
    if (index > 1) {
      finishNext = () => ctx.reply(child, { id, result: { stopReason: 'end_turn' } })
      return
    }
    ctx.reply(child, { method: 'session/update', params: { sessionId: 'test-session', update: {
      sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: message }
    } } })
    ctx.reply(child, { id, error: {
      code: -32603, message: 'Internal error', data: { message, codexErrorInfo: 'usageLimitExceeded' }
    } })
  })
  await ctx.send()
  await ctx.idle()
  expect(ctx.emit).toHaveBeenCalledWith({ type: 'running', threadId: 'thread', running: false })
  expect(ctx.finished).toEqual([{ failed: true, stopped: false }])
  expect(ctx.notice('error')).toEqual([expect.objectContaining({ text: message })])
  expect(ctx.items.filter((item) => item.kind === 'result')).toMatchObject([{ isError: true, timing: { outcome: 'failed' } }])

  await ctx.send('重新发送')
  await vi.waitFor(() => expect(finishNext).toBeDefined())
  expect(ctx.children).toHaveLength(2)
  ctx.children[0].emit('close', 1)
  await new Promise<void>((resolve) => setImmediate(resolve))
  expect(ctx.manager.isRunning('thread')).toBe(true)
  finishNext!()
  await ctx.idle()
  expect(ctx.finished).toEqual([{ failed: true, stopped: false }, { failed: false, stopped: false }])
})

describe('Codex model capacity continue', () => {
  const replyWithCapacity = (ctx: ReturnType<typeof setup>) => {
    ctx.setPrompt((id, child, index) => {
      if (index === 1) {
        ctx.reply(child, { method: 'session/update', params: { sessionId: 'test-session', update: {
          sessionUpdate: 'agent_message_chunk', content: { text: CODEX_CAPACITY }
        } } })
      }
      ctx.reply(child, { id, result: { stopReason: 'end_turn' } })
    })
  }

  it('sends one 继续 on the same process when the whole reply is the capacity error', async () => {
    const ctx = setup('codex')
    replyWithCapacity(ctx)
    await ctx.send()
    await ctx.idle()
    expect(ctx.prompts.map((prompt) => prompt.text)).toEqual(['修复这个报错', '继续'])
    expect(spawnProvider).toHaveBeenCalledTimes(1)
    expect(ctx.notice('info').map((item) => item.kind === 'notice' ? item.text : '')).toEqual(['Codex 所选模型已满载，正在发送「继续」。'])
    expect(ctx.notice('error')).toEqual([])
    expect(ctx.finished.map((info) => info.failed)).toEqual([false, false])
    expect(ctx.items.filter((item) => item.kind === 'result').map((item) => item.timing?.outcome)).toEqual(['failed', 'completed'])
  })

  it('sends one 继续 when the prompt is rejected with the capacity error', async () => {
    const ctx = setup('codex')
    ctx.setPrompt((id, child, index) => {
      ctx.reply(child, index === 1
        ? { id, error: { code: -32603, message: CODEX_CAPACITY } }
        : { id, result: { stopReason: 'end_turn' } })
    })
    await ctx.send()
    await ctx.idle()
    expect(ctx.prompts.map((prompt) => prompt.text)).toEqual(['修复这个报错', '继续'])
    expect(spawnProvider).toHaveBeenCalledTimes(1)
    expect(ctx.notice('error')).toEqual([])
    expect(ctx.finished.map((info) => info.failed)).toEqual([false, false])
  })

  it('shows the error when the automatic continue fails the same way', async () => {
    const ctx = setup('codex')
    ctx.setPrompt((id, child) => {
      ctx.reply(child, { method: 'session/update', params: { sessionId: 'test-session', update: {
        sessionUpdate: 'agent_message_chunk', content: { text: CODEX_CAPACITY }
      } } })
      ctx.reply(child, { id, result: { stopReason: 'end_turn' } })
    })
    await ctx.send()
    await ctx.idle()
    expect(ctx.prompts).toHaveLength(2)
    expect(ctx.notice('error').at(-1)).toMatchObject({ text: CODEX_CAPACITY })
    expect(ctx.items.filter((item) => item.kind === 'result').at(-1)).toMatchObject({ isError: true })
    expect(ctx.finished.at(-1)?.failed).toBe(true)
  })

  it('shows the error when the continue prompt is rejected the same way', async () => {
    const ctx = setup('codex')
    ctx.setPrompt((id, child) => {
      ctx.reply(child, { id, error: { code: -32603, message: CODEX_CAPACITY } })
    })
    await ctx.send()
    await ctx.idle()
    expect(ctx.prompts.map((prompt) => prompt.text)).toEqual(['修复这个报错', '继续'])
    expect(ctx.notice('error').at(-1)).toMatchObject({ text: CODEX_CAPACITY })
    expect(ctx.finished.map((info) => info.failed)).toEqual([false, true])
  })

  it('does not continue after the user stops the turn', async () => {
    const ctx = setup('codex')
    let answer: ((id: number | string) => void) | undefined
    ctx.setPrompt((id) => {
      answer = () => {
        ctx.reply(ctx.children.at(-1)!, { method: 'session/update', params: { sessionId: 'test-session', update: {
          sessionUpdate: 'agent_message_chunk', content: { text: CODEX_CAPACITY }
        } } })
        ctx.reply(ctx.children.at(-1)!, { id, result: { stopReason: 'end_turn' } })
      }
    })
    const pending = ctx.send()
    await vi.waitFor(() => expect(answer).toBeTypeOf('function'))
    ctx.manager.stop('thread')
    answer!(1)
    await pending
    await ctx.idle()
    expect(ctx.prompts).toHaveLength(1)
    expect(ctx.notice('info').map((item) => item.kind === 'notice' ? item.text : '')).toContain('已停止')
    expect(ctx.finished).toEqual([{ failed: false, stopped: true }])
  })

  it('leaves a long reply that mentions the error alone', async () => {
    const ctx = setup('codex')
    const long = `${'已经查过日志，模型偶尔会满载。'.repeat(30)}\n${CODEX_CAPACITY}`
    ctx.setPrompt((id, child) => {
      ctx.reply(child, { method: 'session/update', params: { sessionId: 'test-session', update: {
        sessionUpdate: 'agent_message_chunk', content: { text: long }
      } } })
      ctx.reply(child, { id, result: { stopReason: 'end_turn' } })
    })
    await ctx.send()
    await ctx.idle()
    expect(ctx.prompts).toHaveLength(1)
    expect(ctx.notice('info')).toEqual([])
  })

  it('reloads a saved session when the process exits on the error', async () => {
    const ctx = setup('codex')
    ctx.setPrompt((id, child, index) => {
      if (index === 1) {
        ctx.reply(child, { id, error: { code: -32603, message: CODEX_CAPACITY } })
        Object.assign(child, { exitCode: 1 })
        child.emit('close', 1)
        return
      }
      ctx.reply(child, { id, result: { stopReason: 'end_turn' } })
    })
    await ctx.send()
    await ctx.idle()
    expect(ctx.prompts.map((prompt) => prompt.text)).toEqual(['修复这个报错', '继续'])
    expect(spawnProvider).toHaveBeenCalledTimes(2)
    expect(ctx.calls.some((call) => call.method === 'session/load')).toBe(true)
  })

  it('sends the queued message after the continue, not instead of it', async () => {
    const ctx = setup('codex')
    let answerFirst: (() => void) | undefined
    ctx.setPrompt((id, child, index) => {
      if (index === 1) {
        answerFirst = () => {
          ctx.reply(child, { method: 'session/update', params: { sessionId: 'test-session', update: {
            sessionUpdate: 'agent_message_chunk', content: { text: CODEX_CAPACITY }
          } } })
          ctx.reply(child, { id, result: { stopReason: 'end_turn' } })
        }
      } else ctx.reply(child, { id, result: { stopReason: 'end_turn' } })
    })
    const pending = ctx.send()
    await vi.waitFor(() => expect(answerFirst).toBeTypeOf('function'))
    await ctx.send('排队的下一条', { delivery: 'queue' })
    answerFirst!()
    await pending
    await ctx.idle()
    expect(ctx.prompts.map((prompt) => prompt.text)).toEqual(['修复这个报错', '继续', '排队的下一条'])
  })

  it.each(['cursor', 'claude'] as const)('does not continue a %s turn', async (provider) => {
    const ctx = setup(provider)
    ctx.setPrompt((id, child) => {
      ctx.reply(child, { method: 'session/update', params: { sessionId: 'test-session', update: {
        sessionUpdate: 'agent_message_chunk', content: { text: CODEX_CAPACITY }
      } } })
      ctx.reply(child, { id, result: { stopReason: 'end_turn' } })
    })
    await ctx.send()
    await ctx.idle()
    expect(ctx.prompts).toHaveLength(1)
    expect(ctx.notice('info')).toEqual([])
    expect(ctx.finished).toEqual([{ failed: false, stopped: false }])
  })
})


describe('short explanations are not automatic-continue failures', () => {
  const cases = [
    { provider: 'codex', text: `The message "${CODEX_CAPACITY}" means the model is busy.` },
    { provider: 'codex', text: `${CODEX_CAPACITY} This is the error you asked me to explain.` },
    { provider: 'cursor', text: `The log says ${HTTP_502}; retry the request manually.` },
    { provider: 'cursor', text: `${HTTP_503}. This means the service was unavailable.` },
    { provider: 'cursor', text: `${HTTP2_CANCEL}. I have fixed the connection handling.` },
    { provider: 'cursor', text: `${STREAM_DROPPED}. Retrying should fix it.` },
    { provider: 'cursor', text: `\`${HTTP_502}\`` }
  ] as const

  it.each(cases)('does not classify or continue $provider explanation: $text', async ({ provider, text }) => {
    expect(text.length).toBeLessThan(240)
    expect(provider === 'codex' ? isCodexModelCapacity(text) : isCursorRetriableDisconnect(text)).toBe(false)
    const ctx = setup(provider)
    ctx.setPrompt((id, child) => {
      ctx.reply(child, { method: 'session/update', params: { sessionId: 'test-session', update: {
        sessionUpdate: 'agent_message_chunk', content: { text }
      } } })
      ctx.reply(child, { id, result: { stopReason: 'end_turn' } })
    })
    await ctx.send()
    await ctx.idle()
    expect(ctx.prompts).toHaveLength(1)
    expect(ctx.notice('info')).toEqual([])
    expect(ctx.finished).toEqual([{ failed: false, stopped: false }])
  })
})


describe('provider visible-stream transport integration', () => {
  it.each(['cursor', 'codex', 'claude'] as const)('persists a useful streaming estimate for %s without billing usage', async (provider) => {
    let clock = 0
    const time = vi.spyOn(performance, 'now').mockImplementation(() => clock += 100)
    try {
      const ctx = setup(provider)
      ctx.setPrompt((id, child) => {
        for (const text of ['initial batch', 'hello', ' world']) {
          ctx.reply(child, { method: 'session/update', params: { sessionId: 'test-session', update: {
            sessionUpdate: 'agent_message_chunk',
            ...(provider === 'cursor' ? {} : { messageId: 'main-reply' }),
            content: { type: 'text', text }
          } } })
        }
        ctx.reply(child, { id, result: { stopReason: 'end_turn' } })
      })
      await ctx.send()
      await ctx.idle()
      const result = ctx.items.find((item) => item.kind === 'result')!
      expect(result.timing?.visibleStream).toEqual({ tokenizer: 'cl100k_base', tokens: 2, durationMs: 200, segments: 1, excludedSegments: 0 })
      expect(visibleOutputTps(result)).toBe(10)
    } finally { time.mockRestore() }
  })
})

function writeCursorStoreDb(dbPath: string, meta?: Record<string, unknown>, createEmptyMeta = false): void {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true })
  const db = new DatabaseSync(dbPath)
  try {
    db.exec('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT)')
    if (meta !== undefined && !createEmptyMeta) {
      const hex = Buffer.from(JSON.stringify(meta), 'utf8').toString('hex')
      db.prepare("INSERT INTO meta (key, value) VALUES ('0', ?)").run(hex)
    }
  } finally {
    db.close()
  }
}

describe('readCursorRootBlobId', () => {
  it('reads empty and committed latestRootBlobId from acp-sessions store.db', () => {
    const home = makeTempDir('cursor-home-')
    const sid = '72e7f2cf-bc26-48f5-b7ef-f9d534d95191'
    const dbPath = path.join(home, 'acp-sessions', sid, 'store.db')

    writeCursorStoreDb(dbPath, undefined, true)
    expect(readCursorRootBlobId(sid, home)).toBe('')

    fs.rmSync(dbPath)
    writeCursorStoreDb(dbPath, { agentId: sid, latestRootBlobId: '' })
    expect(readCursorRootBlobId(sid, home)).toBe('')

    fs.rmSync(dbPath)
    writeCursorStoreDb(dbPath, { agentId: sid, latestRootBlobId: 'a5fe9f4d002b' })
    expect(readCursorRootBlobId(sid, home)).toBe('a5fe9f4d002b')
  })

  it('falls back to legacy chats/<workspace>/<sessionId>/store.db', () => {
    const home = makeTempDir('cursor-home-')
    const sid = 'legacy-session-1'
    writeCursorStoreDb(path.join(home, 'chats', 'ws-hash', sid, 'store.db'), { agentId: sid, latestRootBlobId: 'deadbeef' })
    expect(readCursorRootBlobId(sid, home)).toBe('deadbeef')
  })

  it('returns undefined when store is missing, invalid, or schema changed', () => {
    const home = makeTempDir('cursor-home-')
    expect(readCursorRootBlobId('missing', home)).toBeUndefined()
    expect(readCursorRootBlobId('../escape', home)).toBeUndefined()
    expect(readCursorRootBlobId('', home)).toBeUndefined()

    const renamedSid = 'renamed-schema'
    writeCursorStoreDb(path.join(home, 'acp-sessions', renamedSid, 'store.db'), { agentId: renamedSid, headBlobId: 'abc' })
    expect(readCursorRootBlobId(renamedSid, home)).toBeUndefined()

    const corruptSid = 'corrupt-db'
    const corruptPath = path.join(home, 'acp-sessions', corruptSid, 'store.db')
    fs.mkdirSync(path.dirname(corruptPath), { recursive: true })
    fs.writeFileSync(corruptPath, 'not a sqlite file')
    expect(readCursorRootBlobId(corruptSid, home)).toBeUndefined()
  })
})

describe('decideAutoContinueMode', () => {
  it('retries only when Cursor did not commit a new checkpoint (or fallback applies)', () => {
    expect(decideAutoContinueMode({ provider: 'codex', promptSent: true, priorUserMessages: 0, hasTurnProgress: false })).toBe('continue')
    expect(decideAutoContinueMode({ provider: 'cursor', promptSent: false, priorUserMessages: 3, hasTurnProgress: false })).toBe('retry')
    expect(decideAutoContinueMode({ provider: 'cursor', promptSent: true, beforeCheckpoint: '', afterCheckpoint: '', priorUserMessages: 0, hasTurnProgress: true })).toBe('retry')
    expect(decideAutoContinueMode({ provider: 'cursor', promptSent: true, beforeCheckpoint: undefined, afterCheckpoint: '', priorUserMessages: 0, hasTurnProgress: true })).toBe('retry')
    expect(decideAutoContinueMode({ provider: 'cursor', promptSent: true, beforeCheckpoint: 'r1', afterCheckpoint: 'r1', priorUserMessages: 2, hasTurnProgress: true })).toBe('retry')
    expect(decideAutoContinueMode({ provider: 'cursor', promptSent: true, beforeCheckpoint: '', afterCheckpoint: 'r1', priorUserMessages: 0, hasTurnProgress: false })).toBe('continue')
    expect(decideAutoContinueMode({ provider: 'cursor', promptSent: true, beforeCheckpoint: 'r1', afterCheckpoint: 'r2', priorUserMessages: 2, hasTurnProgress: false })).toBe('continue')
    expect(decideAutoContinueMode({ provider: 'cursor', promptSent: true, beforeCheckpoint: undefined, afterCheckpoint: undefined, priorUserMessages: 0, hasTurnProgress: false })).toBe('retry')
    expect(decideAutoContinueMode({ provider: 'cursor', promptSent: true, beforeCheckpoint: undefined, afterCheckpoint: undefined, priorUserMessages: 0, hasTurnProgress: true })).toBe('continue')
    expect(decideAutoContinueMode({ provider: 'cursor', promptSent: true, beforeCheckpoint: undefined, afterCheckpoint: undefined, priorUserMessages: 1, hasTurnProgress: false })).toBe('continue')
  })
})

describe('Cursor uncommitted checkpoint retry', () => {
  it('retries the original prompt without duplicating user item when turn 1 drops before any checkpoint', async () => {
    let root = ''
    const ctx = setup('cursor', { checkpoint: () => root })
    ctx.setPrompt((id, child, index) => {
      if (index === 1) {
        // Reproduces session 72e7f2cf: 2 grep tools finish, then HTTP 503 arrives before any checkpoint commits.
        ctx.reply(child, { method: 'session/update', params: { sessionId: 'test-session', update: {
          sessionUpdate: 'tool_call', toolCallId: 'call-1', title: 'Grep', kind: 'search', status: 'in_progress'
        } } })
        ctx.reply(child, { method: 'session/update', params: { sessionId: 'test-session', update: {
          sessionUpdate: 'tool_call_update', toolCallId: 'call-1', status: 'completed', rawOutput: { totalMatches: 4 }
        } } })
        ctx.reply(child, { method: 'session/update', params: { sessionId: 'test-session', update: {
          sessionUpdate: 'agent_message_chunk', content: { text: `\n\n${HTTP_503}` }
        } } })
        ctx.reply(child, { id, result: { stopReason: 'end_turn' } })
        return
      }
      root = 'root-after-retry'
      ctx.reply(child, { method: 'session/update', params: { sessionId: 'test-session', update: {
        sessionUpdate: 'agent_message_chunk', content: { text: '可以在 Lua 中通过 C++ 导出接口注册 CVar。' }
      } } })
      ctx.reply(child, { id, result: { stopReason: 'end_turn' } })
    })

    await ctx.send('lua代码中可以注册CVar吗')
    await ctx.idle()

    expect(ctx.prompts.map((prompt) => prompt.text)).toEqual(['lua代码中可以注册CVar吗', 'lua代码中可以注册CVar吗'])
    expect(spawnProvider).toHaveBeenCalledTimes(1)
    expect(ctx.items.filter((item) => item.kind === 'user')).toHaveLength(1)
    expect(ctx.notice('info').map((item) => item.kind === 'notice' ? item.text : '')).toEqual(['Cursor 连接中断，正在重试上一条消息。'])
    expect(ctx.notice('error')).toEqual([])
    expect(ctx.finished.map((info) => info.failed)).toEqual([false, false])
  })

  it('uses the English retry notice when the interface language is English', async () => {
    setLanguage('en')
    try {
      const ctx = setup('cursor', { checkpoint: () => '' })
      ctx.setPrompt((id, child, index) => {
        ctx.reply(child, index === 1
          ? { id, error: { code: -32603, message: HTTP_503 } }
          : { id, result: { stopReason: 'end_turn' } })
      })
      await ctx.send('Can Lua register a CVar?')
      await ctx.idle()
      expect(ctx.prompts.map((prompt) => prompt.text)).toEqual(['Can Lua register a CVar?', 'Can Lua register a CVar?'])
      expect(ctx.notice('info').map((item) => item.kind === 'notice' ? item.text : '')).toEqual([
        'The Cursor connection dropped. Retrying the last message.'
      ])
    } finally {
      setLanguage('system', 'zh-CN')
    }
  })

  it('retries the latest turn prompt when a later turn disconnects without advancing latestRootBlobId', async () => {
    let root = ''
    const ctx = setup('cursor', { checkpoint: () => root })
    ctx.setPrompt((id, child, index) => {
      if (index === 1) {
        root = 'root-turn-1'
        ctx.reply(child, { method: 'session/update', params: { sessionId: 'test-session', update: {
          sessionUpdate: 'agent_message_chunk', content: { text: '第一轮完成' }
        } } })
        ctx.reply(child, { id, result: { stopReason: 'end_turn' } })
        return
      }
      if (index === 2) {
        // Turn 2 disconnects before committing a new root: root stays 'root-turn-1'.
        ctx.reply(child, { method: 'session/update', params: { sessionId: 'test-session', update: {
          sessionUpdate: 'agent_message_chunk', content: { text: HTTP_503 }
        } } })
        ctx.reply(child, { id, result: { stopReason: 'end_turn' } })
        return
      }
      root = 'root-turn-2'
      ctx.reply(child, { method: 'session/update', params: { sessionId: 'test-session', update: {
        sessionUpdate: 'agent_message_chunk', content: { text: '第二轮完成' }
      } } })
      ctx.reply(child, { id, result: { stopReason: 'end_turn' } })
    })

    await ctx.send('第一轮问题')
    await ctx.idle()
    await ctx.send('第二轮新问题')
    await ctx.idle()

    expect(ctx.prompts.map((prompt) => prompt.text)).toEqual(['第一轮问题', '第二轮新问题', '第二轮新问题'])
    expect(ctx.items.filter((item) => item.kind === 'user').map((item) => item.kind === 'user' ? item.text : '')).toEqual([
      '第一轮问题', '第二轮新问题'
    ])
    expect(ctx.notice('info').map((item) => item.kind === 'notice' ? item.text : '')).toEqual(['Cursor 连接中断，正在重试上一条消息。'])
  })

  it('re-sends attachments and preserves managedMessageId on uncommitted retry', async () => {
    const dataDir = makeTempDir('attachments-')
    const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
    const ctx = setup('cursor', { checkpoint: () => '', dataDir, supportsImage: true })
    const saved = attachmentsFor(ctx.store as unknown as Store).upload({ name: 'shot.png', mimeType: 'image/png', data: pngBase64 })

    ctx.setPrompt((id, child, index) => {
      if (index === 1) {
        ctx.reply(child, { id, error: { code: -32603, message: HTTP_503 } })
        return
      }
      ctx.reply(child, { id, result: { stopReason: 'end_turn' } })
    })

    await ctx.send('', { attachmentIds: [saved.id] })
    await ctx.idle()

    expect(ctx.prompts).toHaveLength(2)
    expect(ctx.prompts[0].blocks).toEqual(ctx.prompts[1].blocks)
    expect(ctx.prompts[1].blocks.some((block) => block.type === 'image')).toBe(true)
    const users = ctx.items.filter((item) => item.kind === 'user')
    expect(users).toHaveLength(1)
    expect(users[0].kind === 'user' && users[0].attachments?.map((a) => a.id)).toEqual([saved.id])
  })

  it('preserves forkContextThroughItemId on uncommitted failure and clears it once committed', async () => {
    const historyUser: Item = { id: 'hist-u1', kind: 'user', text: '旧问题', createdAt: 1 }
    const historyAssistant: Item = { id: 'hist-a1', kind: 'assistant', text: '旧回答' }
    let root = ''
    const ctx = setup('cursor', {
      checkpoint: () => root,
      initialItems: [historyUser, historyAssistant],
      threadPatch: { forkContextThroughItemId: historyAssistant.id }
    })

    ctx.setPrompt((id, child, index) => {
      if (index === 1) {
        ctx.reply(child, { method: 'session/update', params: { sessionId: 'test-session', update: {
          sessionUpdate: 'agent_message_chunk', content: { text: HTTP_503 }
        } } })
        ctx.reply(child, { id, result: { stopReason: 'end_turn' } })
        return
      }
      root = 'root-committed'
      ctx.reply(child, { id, result: { stopReason: 'end_turn' } })
    })

    await ctx.send('接着说')
    await ctx.idle()

    expect(ctx.prompts).toHaveLength(2)
    expect(ctx.prompts[0].text).toContain('旧问题')
    expect(ctx.prompts[1].text).toContain('旧问题')
    expect(ctx.prompts[1].text).toContain('接着说')
    expect(ctx.thread.forkContextThroughItemId).toBeUndefined()
  })

  it('clears forkContextThroughItemId when checkpoint advanced before disconnect so continue does not replay it', async () => {
    const historyUser: Item = { id: 'hist-u1', kind: 'user', text: '旧问题', createdAt: 1 }
    const historyAssistant: Item = { id: 'hist-a1', kind: 'assistant', text: '旧回答' }
    let root = ''
    const ctx = setup('cursor', {
      checkpoint: () => root,
      initialItems: [historyUser, historyAssistant],
      threadPatch: { forkContextThroughItemId: historyAssistant.id }
    })

    ctx.setPrompt((id, child, index) => {
      if (index === 1) {
        root = 'root-after-step-1'
        ctx.reply(child, { method: 'session/update', params: { sessionId: 'test-session', update: {
          sessionUpdate: 'agent_message_chunk', content: { text: HTTP_503 }
        } } })
        ctx.reply(child, { id, result: { stopReason: 'end_turn' } })
        return
      }
      ctx.reply(child, { id, result: { stopReason: 'end_turn' } })
    })

    await ctx.send('接着说')
    await ctx.idle()

    expect(ctx.prompts).toHaveLength(2)
    expect(ctx.prompts[0].text).toContain('旧问题')
    expect(ctx.prompts[1].text).toBe('继续')
    expect(ctx.thread.forkContextThroughItemId).toBeUndefined()
  })

  it('stops after one retry when the retried prompt fails the same way', async () => {
    const ctx = setup('cursor', { checkpoint: () => '' })
    ctx.setPrompt((id, child) => {
      ctx.reply(child, { method: 'session/update', params: { sessionId: 'test-session', update: {
        sessionUpdate: 'agent_message_chunk', content: { text: HTTP_503 }
      } } })
      ctx.reply(child, { id, result: { stopReason: 'end_turn' } })
    })

    await ctx.send('原问题')
    await ctx.idle()

    expect(ctx.prompts.map((prompt) => prompt.text)).toEqual(['原问题', '原问题'])
    expect(ctx.items.filter((item) => item.kind === 'user')).toHaveLength(1)
    expect(ctx.notice('error').at(-1)).toMatchObject({ text: HTTP_503 })
    expect(ctx.finished.map((info) => info.failed)).toEqual([false, true])
  })

  it('keeps queued messages behind an automatic retry', async () => {
    const ctx = setup('cursor', { checkpoint: () => '' })
    let finishFirst: (() => void) | undefined
    ctx.setPrompt((id, child, index) => {
      if (index === 1) finishFirst = () => ctx.reply(child, { id, error: { code: -32603, message: HTTP_503 } })
      else ctx.reply(child, { id, result: { stopReason: 'end_turn' } })
    })

    const pending = ctx.send('第一条')
    await vi.waitFor(() => expect(finishFirst).toBeTypeOf('function'))
    await ctx.send('排队的下一条', { delivery: 'queue' })
    finishFirst!()
    await pending
    await ctx.idle()

    expect(ctx.prompts.map((prompt) => prompt.text)).toEqual(['第一条', '第一条', '排队的下一条'])
  })

  it('falls back cleanly when Cursor store.db cannot be read', async () => {
    const firstTurnNoProgress = setup('cursor', { checkpoint: () => undefined })
    firstTurnNoProgress.setPrompt((id, child, index) => {
      firstTurnNoProgress.reply(child, index === 1
        ? { id, error: { code: -32603, message: HTTP_503 } }
        : { id, result: { stopReason: 'end_turn' } })
    })
    await firstTurnNoProgress.send('首轮无进度')
    await firstTurnNoProgress.idle()
    expect(firstTurnNoProgress.prompts.map((prompt) => prompt.text)).toEqual(['首轮无进度', '首轮无进度'])

    const firstTurnWithProgress = setup('cursor', { checkpoint: () => undefined })
    firstTurnWithProgress.setPrompt((id, child, index) => {
      if (index === 1) {
        firstTurnWithProgress.reply(child, { method: 'session/update', params: { sessionId: 'test-session', update: {
          sessionUpdate: 'tool_call', toolCallId: 'c1', title: 'Read', kind: 'read', status: 'in_progress'
        } } })
        firstTurnWithProgress.reply(child, { method: 'session/update', params: { sessionId: 'test-session', update: {
          sessionUpdate: 'tool_call_update', toolCallId: 'c1', status: 'completed', rawOutput: { content: 'ok' }
        } } })
        firstTurnWithProgress.reply(child, { id, error: { code: -32603, message: HTTP_503 } })
        return
      }
      firstTurnWithProgress.reply(child, { id, result: { stopReason: 'end_turn' } })
    })
    await firstTurnWithProgress.send('首轮有进度')
    await firstTurnWithProgress.idle()
    expect(firstTurnWithProgress.prompts.map((prompt) => prompt.text)).toEqual(['首轮有进度', '继续'])
  })
})
