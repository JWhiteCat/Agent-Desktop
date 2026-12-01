import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLanguage } from '../src/shared/i18n'
import { DEFAULT_SETTINGS, type AppState, type Project, type ThreadMeta } from '../src/shared/types'
import { projectHandlers } from '../src/main/ipc/projects'
import { threadHandlers } from '../src/main/ipc/threads'
import type { IpcDeps } from '../src/main/ipc/deps'
import { handlersForRemote } from '../src/main/remote-runtime'
import { Store } from '../src/main/store'
import { forkThread } from '../src/main/thread-history'
import { viewFromHash, viewHash } from '../src/renderer/src/lib/view-route'
import { createWebApi } from '../src/renderer/src/lib/web-api'

const electron = vi.hoisted(() => ({ userData: '' }))
vi.mock('electron', () => ({ app: { getPath: () => electron.userData }, dialog: {} }))
vi.mock('../src/main/git', () => ({ releaseWorktrees: vi.fn() }))
vi.mock('../src/main/sessions', () => ({ DEFAULT_TITLE: '新对话', worktreeRoot: vi.fn(), titleFrom: (s: string) => s }))

describe('project subgroups store and IPC', () => {
  let store: Store

  beforeEach(() => {
    electron.userData = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-desktop-project-groups-'))
    store = new Store()
  })

  afterEach(() => {
    store.flush()
    const dir = path.resolve(electron.userData)
    if (path.dirname(dir) !== path.resolve(os.tmpdir()) || !path.basename(dir).startsWith('agent-desktop-project-groups-')) {
      throw new Error(`Unexpected test directory: ${dir}`)
    }
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('creates, renames, collapses, reorders, and persists subgroups across restarts', () => {
    const project = store.addProject(path.join(electron.userData, 'repo'), 'Repo')
    store.updateProject(project.id, { collapsed: true })

    expect(() => store.createGroup(project.id, '   ')).toThrow(/分组名称不能为空/)
    expect(() => store.createGroup('missing', 'Backend')).toThrow(/项目不存在/)

    const g1 = store.createGroup(project.id, '  Frontend  ')
    const g2 = store.createGroup(project.id, 'Backend')
    expect(g1.name).toBe('Frontend')
    expect(store.project(project.id)?.collapsed).toBe(false)

    store.updateGroup(project.id, g1.id, { name: 'UI', collapsed: true })
    store.reorderGroups(project.id, [g2.id, g1.id])
    store.flush()

    const restored = new Store()
    const restoredProject = restored.project(project.id)
    expect(restoredProject?.groups?.map((g) => ({ id: g.id, name: g.name, collapsed: g.collapsed }))).toEqual([
      { id: g2.id, name: 'Backend', collapsed: undefined },
      { id: g1.id, name: 'UI', collapsed: true }
    ])
  })

  it('moves threads between groups, clears groupId with null, and rejects invalid/cross-project groupIds', () => {
    const p1 = store.addProject(path.join(electron.userData, 'p1'), 'P1')
    const p2 = store.addProject(path.join(electron.userData, 'p2'), 'P2')
    const g1 = store.createGroup(p1.id, 'Alpha')
    const g2 = store.createGroup(p1.id, 'Beta')
    const otherGroup = store.createGroup(p2.id, 'Other')

    store.updateGroup(p1.id, g1.id, { collapsed: true })
    const thread = store.createThread({ projectId: p1.id, groupId: g1.id, title: 'Task', mode: 'agent', source: 'app' })
    expect(thread.groupId).toBe(g1.id)
    expect(store.project(p1.id)?.groups?.find((g) => g.id === g1.id)?.collapsed).toBe(false)

    const updatedAtBefore = thread.updatedAt
    store.updateThread(thread.id, { groupId: g2.id })
    expect(store.thread(thread.id)?.groupId).toBe(g2.id)
    expect(store.thread(thread.id)?.updatedAt).toBe(updatedAtBefore)

    // Cross-project or missing group IDs are ignored.
    store.updateThread(thread.id, { groupId: otherGroup.id })
    expect(store.thread(thread.id)?.groupId).toBe(g2.id)
    store.updateThread(thread.id, { groupId: 'nonexistent' })
    expect(store.thread(thread.id)?.groupId).toBe(g2.id)

    // Explicit null clears groupId back to project root (safe across JSON RPC).
    store.updateThread(thread.id, { groupId: null })
    expect(store.thread(thread.id)?.groupId).toBeUndefined()
    expect(Object.hasOwn(store.thread(thread.id)!, 'groupId')).toBe(false)
  })

  it('deletes a subgroup while moving its threads back to the project root without deleting them', () => {
    const project = store.addProject(path.join(electron.userData, 'repo'), 'Repo')
    const group = store.createGroup(project.id, 'Refactor')
    const grouped = store.createThread({ projectId: project.id, groupId: group.id, title: 'Grouped', mode: 'agent', source: 'app', updatedAt: 100 })
    const root = store.createThread({ projectId: project.id, title: 'Root', mode: 'agent', source: 'app', updatedAt: 200 })
    store.flush()

    const scheduleSave = vi.spyOn(store as unknown as { scheduleSave(): void }, 'scheduleSave')
    const broadcast = vi.fn()
    const handlers = projectHandlers({ store, broadcast, sessions: {} } as unknown as IpcDeps)

    handlers['project:removeGroup'](project.id, group.id)

    expect(scheduleSave).toHaveBeenCalledTimes(1)
    expect(broadcast).toHaveBeenCalledTimes(1)
    expect(store.project(project.id)?.groups).toBeUndefined()
    expect(store.threads).toHaveLength(2)
    expect(store.thread(grouped.id)?.groupId).toBeUndefined()
    expect(store.thread(grouped.id)?.updatedAt).toBe(100)
    expect(store.thread(root.id)?.groupId).toBeUndefined()
  })

  it('sanitizes dangling thread groupIds and invalid group entries on load', () => {
    const project = store.addProject(path.join(electron.userData, 'repo'), 'Repo')
    store.flush()
    const stateFile = path.join(store.dataDir, 'state.json')
    const raw = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
    raw.projects[0].groups = [
      { id: 'g1', name: '  Valid  ', createdAt: 10 },
      { id: 'g1', name: 'Duplicate', createdAt: 11 },
      { id: '', name: 'NoId', createdAt: 12 },
      { id: 'g2', name: '   ', createdAt: 13 }
    ]
    raw.threads = [
      { id: 't1', projectId: project.id, groupId: 'g1', title: 'Valid', mode: 'agent', createdAt: 1, updatedAt: 1, source: 'app' },
      { id: 't2', projectId: project.id, groupId: 'missing', title: 'Orphan', mode: 'agent', createdAt: 1, updatedAt: 1, source: 'app' }
    ]
    fs.writeFileSync(stateFile, JSON.stringify(raw))

    const reloaded = new Store()
    expect(reloaded.project(project.id)?.groups).toEqual([{ id: 'g1', name: 'Valid', createdAt: 10 }])
    expect(reloaded.thread('t1')?.groupId).toBe('g1')
    expect(reloaded.thread('t2')?.groupId).toBeUndefined()
  })

  it('supports IPC handlers, remote RPC exposure, thread creation in group, and fork inheritance', async () => {
    const project = store.addProject(path.join(electron.userData, 'repo'), 'Repo')
    const broadcast = vi.fn()
    const deps = {
      store,
      broadcast,
      sessions: { isRunning: () => false, dispose: vi.fn(), clearQueue: vi.fn(), forkSession: vi.fn() }
    } as unknown as IpcDeps
    const pHandlers = projectHandlers(deps)
    const tHandlers = threadHandlers(deps)
    const remote = handlersForRemote({ ...pHandlers, ...tHandlers }, () => ({
      projects: store.projects, threads: store.threads, settings: store.settings, running: []
    }))

    expect(remote['project:createGroup']).toBeTypeOf('function')
    expect(remote['project:updateGroup']).toBeTypeOf('function')
    expect(remote['project:removeGroup']).toBeTypeOf('function')
    expect(remote['project:reorderGroups']).toBeTypeOf('function')

    const group = pHandlers['project:createGroup'](project.id, 'Features') as { id: string; name: string }
    const created = tHandlers['thread:create'](project.id, 'agent', 'auto', false, 'cursor', group.id) as ThreadMeta
    expect(created.groupId).toBe(group.id)

    store.setItems(created.id, [{ id: 'u1', kind: 'user', text: 'Hello', createdAt: 1 }])
    const forked = await forkThread(
      { store, isRunning: () => false, forkSession: vi.fn(), broadcast },
      created.id
    )
    expect(forked.thread.groupId).toBe(group.id)

    tHandlers['thread:update'](created.id, { groupId: null })
    expect(store.thread(created.id)?.groupId).toBeUndefined()
  })
})

describe('web-api subgroup RPC calls', () => {
  const fetch = vi.fn()

  beforeEach(() => {
    vi.stubGlobal('location', new URL('http://192.168.1.8:8765/'))
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
    vi.stubGlobal('document', Object.assign(new EventTarget(), { hasFocus: () => false, visibilityState: 'visible' }))
    vi.stubGlobal('EventSource', class { close() {} })
    vi.stubGlobal('fetch', fetch)
    fetch.mockReset().mockResolvedValue({ json: async () => ({ ok: true, result: undefined }) })
  })

  afterEach(() => vi.unstubAllGlobals())

  it('forwards subgroup RPC methods and optional groupId on createThread', async () => {
    const api = createWebApi()
    await api.createGroup('p1', 'Docs')
    await api.updateGroup('p1', 'g1', { collapsed: true })
    await api.reorderGroups('p1', ['g2', 'g1'])
    await api.removeGroup('p1', 'g1')
    await api.createThread('p1', 'agent', 'auto', false, 'cursor', 'g2')

    expect(fetch).toHaveBeenNthCalledWith(1, expect.stringContaining('api/rpc/project%3AcreateGroup'), expect.objectContaining({
      body: JSON.stringify(['p1', 'Docs'])
    }))
    expect(fetch).toHaveBeenNthCalledWith(2, expect.stringContaining('api/rpc/project%3AupdateGroup'), expect.objectContaining({
      body: JSON.stringify(['p1', 'g1', { collapsed: true }])
    }))
    expect(fetch).toHaveBeenNthCalledWith(3, expect.stringContaining('api/rpc/project%3AreorderGroups'), expect.objectContaining({
      body: JSON.stringify(['p1', ['g2', 'g1']])
    }))
    expect(fetch).toHaveBeenNthCalledWith(4, expect.stringContaining('api/rpc/project%3AremoveGroup'), expect.objectContaining({
      body: JSON.stringify(['p1', 'g1'])
    }))
    expect(fetch).toHaveBeenNthCalledWith(5, expect.stringContaining('api/rpc/thread%3Acreate'), expect.objectContaining({
      body: JSON.stringify(['p1', 'agent', 'auto', false, 'cursor', 'g2'])
    }))
  })
})

describe('view route, task navigation, and sidebar subgroup rendering', () => {
  afterEach(() => {
    setLanguage('system', 'zh-CN')
    vi.unstubAllGlobals()
  })

  it('encodes and restores home group hashes and falls back when a group is missing', () => {
    const project: Project = {
      id: 'p1', name: 'Repo', path: '/repo', createdAt: 1,
      groups: [{ id: 'g1', name: 'Backend', createdAt: 1 }]
    }
    const app = { projects: [project], threads: [] }
    expect(viewHash({ kind: 'home', projectId: 'p1', groupId: 'g1' })).toBe('project=p1&group=g1')
    expect(viewFromHash('#project=p1&group=g1', app)).toEqual({ kind: 'home', projectId: 'p1', groupId: 'g1' })
    expect(viewFromHash('#project=p1&group=missing', app)).toEqual({ kind: 'home', projectId: 'p1' })
  })

  it('expands both collapsed project and collapsed subgroup when navigating to the next unread conversation', async () => {
    vi.resetModules()
    const storage = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key)
    })
    const api = {
      getState: vi.fn(),
      getItems: vi.fn(async () => []),
      onState: vi.fn(() => () => {}),
      onReconnect: vi.fn(() => () => {}),
      onEvent: vi.fn(() => () => {}),
      onFocusThread: vi.fn(() => () => {}),
      listModels: vi.fn(async () => []),
      updateProject: vi.fn(async () => undefined),
      updateGroup: vi.fn(async () => undefined),
      updateThread: vi.fn(async () => undefined),
      createThread: vi.fn(),
      send: vi.fn(async () => undefined)
    }
    vi.stubGlobal('window', Object.assign(new EventTarget(), { api }))
    vi.stubGlobal('document', Object.assign(new EventTarget(), { hasFocus: () => false, visibilityState: 'visible' }))
    api.getState.mockResolvedValue({
      projects: [{
        id: 'p1', name: 'Repo', path: '/repo', createdAt: 1, collapsed: true,
        groups: [{ id: 'g1', name: 'Bugs', createdAt: 1, collapsed: true }]
      }],
      threads: [{
        id: 't1', projectId: 'p1', groupId: 'g1', title: 'Fix crash',
        mode: 'agent', createdAt: 1, updatedAt: 10, source: 'app', unread: true
      }],
      settings: { ...DEFAULT_SETTINGS },
      running: []
    } satisfies AppState)

    const store = await import('../src/renderer/src/store')
    await store.initStore()
    await store.openNextUnreadThread()

    expect(api.updateProject).toHaveBeenCalledExactlyOnceWith('p1', { collapsed: false })
    expect(api.updateGroup).toHaveBeenCalledExactlyOnceWith('p1', 'g1', { collapsed: false })
    expect(store.getState().view).toEqual({ kind: 'thread', id: 't1' })
  })

  it('renders ungrouped threads before subgroups and reveals hidden subgroup targets', async () => {
    vi.resetModules()
    setLanguage('zh-CN')
    const storage = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key)
    })
    const api = {
      platform: 'win32',
      isRemote: false,
      getState: vi.fn(),
      onState: vi.fn(() => () => {}),
      onEvent: vi.fn(() => () => {}),
      onFocusThread: vi.fn(() => () => {}),
      listModels: vi.fn(async () => [])
    }
    vi.stubGlobal('window', Object.assign(new EventTarget(), { api }))
    vi.stubGlobal('document', Object.assign(new EventTarget(), { hasFocus: () => false, visibilityState: 'visible' }))

    const store = await import('../src/renderer/src/store')
    const { Sidebar } = await import('../src/renderer/src/components/Sidebar')
    const olderTarget: ThreadMeta = {
      id: 'target', projectId: 'p1', groupId: 'g1', title: 'Deep archived target',
      mode: 'agent', source: 'app', createdAt: 1, updatedAt: 0, archived: true, unread: true
    }
    store.setState({
      app: {
        projects: [{
          id: 'p1', name: 'Workspace', path: '/ws', createdAt: 1,
          groups: [
            { id: 'g1', name: 'Sprint 1', createdAt: 1, collapsed: false },
            { id: 'g2', name: 'Collapsed Group', createdAt: 2, collapsed: true }
          ]
        }],
        threads: [
          { id: 'root-1', projectId: 'p1', title: 'Root Thread', mode: 'agent', source: 'app', createdAt: 1, updatedAt: 50 },
          ...Array.from({ length: 7 }, (_, i) => ({
            id: `g1-${i}`, projectId: 'p1', groupId: 'g1', title: `Group Item ${i}`,
            mode: 'agent' as const, source: 'app' as const, createdAt: 1, updatedAt: 10 + i
          })),
          olderTarget,
          { id: 'g2-1', projectId: 'p1', groupId: 'g2', title: 'Hidden Group Thread', mode: 'agent', source: 'app', createdAt: 1, updatedAt: 40, unread: true }
        ],
        settings: { ...DEFAULT_SETTINGS, showArchived: false },
        running: []
      },
      view: { kind: 'thread', id: 'target' },
      sidebarReveal: { threadId: 'target', token: 1 }
    })

    const html = renderToStaticMarkup(createElement(Sidebar, { onOpenSettings: vi.fn(), onOpenImport: vi.fn() }))
    expect(html.indexOf('Root Thread')).toBeGreaterThan(-1)
    expect(html.indexOf('Sprint 1')).toBeGreaterThan(html.indexOf('Root Thread'))
    expect(html).toContain('Deep archived target')
    expect(html).not.toContain('Hidden Group Thread')
    // Collapsed subgroup shows unread indicator dot
    expect(html.slice(html.indexOf('Collapsed Group'))).toContain('unread-dot')

    const { Home } = await import('../src/renderer/src/components/Home')
    const homeHtml = renderToStaticMarkup(createElement(Home, { projectId: 'p1', groupId: 'g1', onOpenImport: vi.fn() }))
    expect(homeHtml).toContain('home-group-chip')
    expect(homeHtml).toContain('Sprint 1')
  })
})
