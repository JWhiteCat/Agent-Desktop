import type { Item, QuestionAnswer, ThreadMeta } from '@shared/types'
import { t } from '@shared/i18n'
import { getNextRunningThread, getNextUnreadThread, isThreadUnread } from '@shared/task-counts'
import { errorText, toast, toastError } from './feedback'
import { LAST_PROJECT_KEY } from './persistence'
import { getState, setState, type SendOptions } from './state'

export function rememberProject(projectId: string): void {
  localStorage.setItem(LAST_PROJECT_KEY, projectId)
  setState({ lastProjectId: projectId })
}

function mergeItems(current: Item[], updates: Iterable<Item>): Item[] {
  const next = current.slice()
  const index = new Map(next.map((item, i) => [item.id, i]))
  for (const item of updates) {
    const i = index.get(item.id)
    if (i === undefined) {
      index.set(item.id, next.length)
      next.push(item)
    } else next[i] = item
  }
  return next
}

const itemLoads = new Map<string, { promise: Promise<void>; updates: Map<string, Item> }>()
const staleItemIds = new Set<string>()
const readRequests = new Set<string>()
let sidebarRevealToken = 0

export async function collapseAllProjects(): Promise<void> {
  setState({ sidebarReveal: undefined })
  try {
    await window.api.collapseAllProjects()
  } catch (err) {
    toast(errorText(err), 'error')
  }
}

/** Navigate once per click; reading remains owned by openThread's foreground guards. */
export async function openNextUnreadThread(): Promise<void> {
  return openNextTaskThread('unread')
}

export async function openNextRunningThread(): Promise<void> {
  return openNextTaskThread('running')
}

async function openNextTaskThread(kind: 'running' | 'unread'): Promise<void> {
  const state = getState()
  if (state.taskNavigationPending) return
  const nextThread = kind === 'running' ? getNextRunningThread : getNextUnreadThread
  const thread = nextThread(state.app, state.view.kind === 'thread' ? state.view.id : undefined)
  if (!thread) return
  setState({
    taskNavigationPending: true,
    sidebarReveal: { threadId: thread.id, token: ++sidebarRevealToken }
  })
  try {
    const project = state.app.projects.find((project) => project.id === thread.projectId)
    const group = thread.groupId ? project?.groups?.find((item) => item.id === thread.groupId) : undefined
    const results = await Promise.allSettled([
      openThread(thread.id),
      project?.collapsed ? window.api.updateProject(project.id, { collapsed: false }) : Promise.resolve(),
      project && group?.collapsed ? window.api.updateGroup(project.id, group.id, { collapsed: false }) : Promise.resolve()
    ])
    const errors = new Set(results.flatMap((result) => result.status === 'rejected' ? [errorText(result.reason)] : []))
    for (const error of errors) toast(error, 'error')
  } finally {
    setState({ taskNavigationPending: false })
  }
}

/** Ended conversations and waiting questions are read only when displayed in the foreground. */
export async function markDisplayedThreadRead(): Promise<void> {
  const state = getState()
  if (state.view.kind !== 'thread' || !document.hasFocus() || document.visibilityState !== 'visible') return
  const id = state.view.id
  const thread = state.app.threads.find((thread) => thread.id === id)
  if (!thread || !isThreadUnread(thread, state.app) || !state.items[id] ||
    itemLoads.has(id) || staleItemIds.has(id) || readRequests.has(id)) return
  if (state.app.running.includes(id) && !state.items[id]?.some((item) => item.kind === 'question' && item.status === 'pending')) return

  readRequests.add(id)
  try {
    await window.api.updateThread(id, { unread: false })
  } catch (err) {
    toast(errorText(err), 'error')
  } finally {
    readRequests.delete(id)
  }
}

/** The history request and its live updates share one owner so a late snapshot cannot erase events. */
export function receiveItems(threadId: string, items: Item[]): void {
  const loading = itemLoads.get(threadId)
  if (loading) for (const item of items) loading.updates.set(item.id, item)
  setState((s) => {
    const current = s.items[threadId]
    if (!current) return {}
    return { items: { ...s.items, [threadId]: mergeItems(current, items) } }
  })
}

/** Apply events received during a history request after its snapshot, including the first load. */
function loadThreadItems(id: string, refresh = false): Promise<void> {
  const pending = itemLoads.get(id)
  if (pending && !refresh) return pending.promise
  staleItemIds.add(id)
  const updates = new Map<string, Item>()
  const promise = window.api.getItems(id).then((items) => {
    if (itemLoads.get(id)?.promise !== promise) return
    setState((s) => ({ items: { ...s.items, [id]: mergeItems(items, updates.values()) } }))
    staleItemIds.delete(id)
  }).finally(() => {
    if (itemLoads.get(id)?.promise === promise) itemLoads.delete(id)
  })
  itemLoads.set(id, { promise, updates })
  return promise
}

/** Reconnects must replace in-flight snapshots from the old connection too. */
export async function refreshThreadItems(): Promise<void> {
  const state = getState()
  const ids = state.app.threads
    .filter((thread) => state.items[thread.id] || itemLoads.has(thread.id) ||
      (state.view.kind === 'thread' && state.view.id === thread.id))
    .map((thread) => thread.id)
  for (const id of ids) staleItemIds.add(id)
  await Promise.all(ids.map(async (id) => {
    await loadThreadItems(id, true)
    const view = getState().view
    if (view.kind === 'thread' && view.id === id) await markDisplayedThreadRead()
  }))
}

export async function openThread(id: string): Promise<void> {
  setState({ view: { kind: 'thread', id } })
  const thread = getState().app.threads.find((t) => t.id === id)
  if (thread) rememberProject(thread.projectId)
  const state = getState()
  const idle = !state.app.running.includes(id)
  if (!state.items[id] || staleItemIds.has(id) || (thread?.source === 'cli' && idle)) {
    await loadThreadItems(id)
  }
  await markDisplayedThreadRead()
}

export async function forkThread(threadId: string, throughItemId?: string): Promise<void> {
  try {
    const result = await window.api.forkThread(threadId, throughItemId)
    const thread = result.thread
    setState((s) => ({
      app: s.app.threads.some((t) => t.id === thread.id) ? s.app : { ...s.app, threads: [...s.app.threads, thread] },
      items: { ...s.items, [thread.id]: result.items },
      view: { kind: 'thread', id: thread.id }
    }))
    rememberProject(thread.projectId)
    toast(t('已分叉为「{title}」', { title: thread.title }))
  } catch (err) {
    toast(errorText(err), 'error')
  }
}

export async function syncThreadFromCli(id: string): Promise<void> {
  try {
    const items = await window.api.syncFromCli(id)
    setState((s) => ({ items: { ...s.items, [id]: items } }))
    toast(t('已从 CLI 同步 {count} 条记录', { count: items.length }))
  } catch (err) {
    toast(errorText(err), 'error')
  }
}

export function openGrokBot(botId?: string): void {
  setState({ view: { kind: 'grokbot', botId } })
}

export function goHome(projectId?: string, groupId?: string): void {
  const state = getState()
  const pid = projectId ?? state.lastProjectId ?? state.app.projects[0]?.id
  if (pid) rememberProject(pid)
  const validGroupId = pid && groupId && state.app.projects.find((p) => p.id === pid)?.groups?.some((g) => g.id === groupId) ? groupId : undefined
  setState({ view: validGroupId ? { kind: 'home', projectId: pid, groupId: validGroupId } : { kind: 'home', projectId: pid } })
}

export async function answerQuestion(threadId: string, questionId: string, answers: QuestionAnswer[] | null): Promise<void> {
  try {
    await window.api.answerQuestion(threadId, questionId, answers)
  } catch (err) {
    toastError(err)
    throw err
  }
}

export async function sendMessage(threadId: string, prompt: string, opts: SendOptions): Promise<void> {
  const { cli, ...rest } = opts
  try {
    if (!getState().items[threadId]) {
      await loadThreadItems(threadId)
    }
    await window.api.send({ threadId, prompt, ...rest, ...(cli ? { cli } : {}) })
  } catch (err) {
    toastError(err)
    throw err
  }
}

async function queueAction(action: () => Promise<void>): Promise<void> {
  try {
    await action()
  } catch (err) {
    toastError(err)
    throw err
  }
}

export function removeQueued(threadId: string, messageId: string): Promise<void> {
  return queueAction(() => window.api.removeQueued(threadId, messageId))
}

export function reorderQueued(threadId: string, ids: string[]): Promise<void> {
  return queueAction(() => window.api.reorderQueued(threadId, ids))
}

export function sendQueuedNow(threadId: string, messageId: string): Promise<void> {
  return queueAction(() => window.api.sendQueuedNow(threadId, messageId))
}

export async function startThread(projectId: string, prompt: string, opts: SendOptions, groupId?: string): Promise<ThreadMeta> {
  const thread = groupId
    ? await window.api.createThread(projectId, opts.mode, opts.model, opts.force, opts.cli, groupId)
    : await window.api.createThread(projectId, opts.mode, opts.model, opts.force, opts.cli)
  setState((s) => ({
    app: s.app.threads.some((t) => t.id === thread.id) ? s.app : { ...s.app, threads: [...s.app.threads, thread] },
    items: { ...s.items, [thread.id]: [] }
  }))
  try {
    await sendMessage(thread.id, prompt, opts)
  } catch (err) {
    // A rejected first send keeps Home mounted with its complete draft. Only
    // delete a newly created thread when the server proves that it is empty.
    try {
      if (!(await window.api.getItems(thread.id)).length) {
        await window.api.deleteThread(thread.id)
        setState((s) => {
          const items = { ...s.items }
          delete items[thread.id]
          return { app: { ...s.app, threads: s.app.threads.filter((item) => item.id !== thread.id) }, items }
        })
      }
    } catch {
      // A disconnected client cannot prove whether the send was accepted.
    }
    throw err
  }
  rememberProject(projectId)
  setState({ view: { kind: 'thread', id: thread.id } })
  return thread
}

export async function addProjectInteractive(): Promise<string | undefined> {
  try {
    const p = await window.api.pickProject()
    if (p) {
      rememberProject(p.id)
      return p.id
    }
  } catch (err) {
    toast(errorText(err), 'error')
  }
  return undefined
}
