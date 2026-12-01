import { useT } from '../lib/i18n'
import { forwardRef, useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import type { Project, ThreadGroup, ThreadMeta } from '@shared/types'
import { displayThreadTitle } from '@shared/thread-title'
import { getTaskCounts, isThreadUnread } from '@shared/task-counts'
import {
  addProjectInteractive,
  collapseAllProjects,
  errorText,
  goHome,
  openGrokBot,
  openNextRunningThread,
  openNextUnreadThread,
  toast,
  useStore
} from '../store'
import {
  IconArchive,
  IconBot,
  IconChevronRight,
  IconCompose,
  IconGroup,
  IconImport,
  IconMore,
  IconPlus,
  IconSearch,
  IconSettings,
  IconX
} from './icons'
import { MenuButton } from './Menu'
import { ResizeHandle } from './ResizeHandle'
import { TaskCounts } from './TaskCounts'
import { GroupRow } from './sidebar/GroupRow'
import { InlineRename } from './sidebar/InlineRename'
import { ProjectRow } from './sidebar/ProjectRow'
import { ThreadRow } from './sidebar/ThreadRow'

const COLLAPSED_LIMIT = 6

interface Props {
  onOpenSettings: () => void
  onOpenImport: () => void
}

function sortThreads(threads: ThreadMeta[]): ThreadMeta[] {
  return threads.slice().sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updatedAt - a.updatedAt)
}

export const Sidebar = forwardRef<HTMLInputElement, Props>(function Sidebar({ onOpenSettings, onOpenImport }, searchRef) {
  const t = useT()
  const app = useStore((s) => s.app)
  const projects = app.projects
  const threads = app.threads
  const running = app.running
  const waitingForInput = app.waitingForInput
  const showArchived = app.settings.showArchived
  const view = useStore((s) => s.view)
  const sidebarReveal = useStore((s) => s.sidebarReveal)
  const taskNavigationPending = useStore((s) => s.taskNavigationPending)
  const activeId = view.kind === 'thread' ? view.id : undefined
  const reveal = sidebarReveal?.threadId === activeId ? sidebarReveal : undefined
  const revealThread = reveal ? threads.find((thread) => thread.id === reveal.threadId) : undefined
  const revealProject = projects.find((project) => project.id === revealThread?.projectId)
  const revealGroup = revealProject?.groups?.find((group) => group.id === revealThread?.groupId)
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [creatingGroupFor, setCreatingGroupFor] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [collapsing, setCollapsing] = useState(false)
  const [draggingThread, setDraggingThread] = useState<{ id: string; projectId: string; groupId?: string } | null>(null)
  const [dropTarget, setDropTarget] = useState<{ projectId: string; groupId: string | null } | null>(null)
  const revealedRow = useRef<HTMLDivElement>(null)
  const scrolledReveal = useRef<number | undefined>(undefined)
  const [, tick] = useState(0)

  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 60_000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!revealThread || !reveal) return
    setQuery('')
  }, [reveal?.token, revealThread?.projectId, revealThread?.groupId])

  useEffect(() => {
    if (!reveal || query.trim() || scrolledReveal.current === reveal.token || !revealedRow.current) return
    revealedRow.current.scrollIntoView({ block: 'nearest' })
    scrolledReveal.current = reveal.token
  }, [reveal?.token, revealProject?.collapsed, revealGroup?.collapsed, expanded, query])

  const runningSet = useMemo(() => new Set(running), [running])
  const taskCounts = useMemo(() => getTaskCounts({ threads, running, waitingForInput }), [threads, running, waitingForInput])
  const visible = useMemo(
    () => threads.filter((thread) => showArchived || !thread.archived || thread.id === revealThread?.id),
    [threads, showArchived, revealThread?.id]
  )

  const projectGroupsMap = useMemo(() => {
    const map = new Map<string, Set<string>>()
    for (const project of projects) {
      if (project.groups?.length) map.set(project.id, new Set(project.groups.map((g) => g.id)))
    }
    return map
  }, [projects])

  const { ungroupedByProject, byGroupKey, allVisibleByProject } = useMemo(() => {
    const ungrouped = new Map<string, ThreadMeta[]>()
    const grouped = new Map<string, ThreadMeta[]>()
    const allVisible = new Map<string, ThreadMeta[]>()
    for (const thread of visible) {
      const projectAll = allVisible.get(thread.projectId) ?? []
      projectAll.push(thread)
      allVisible.set(thread.projectId, projectAll)

      const validGroups = projectGroupsMap.get(thread.projectId)
      if (thread.groupId && validGroups?.has(thread.groupId)) {
        const key = `${thread.projectId}:${thread.groupId}`
        const arr = grouped.get(key) ?? []
        arr.push(thread)
        grouped.set(key, arr)
      } else {
        const arr = ungrouped.get(thread.projectId) ?? []
        arr.push(thread)
        ungrouped.set(thread.projectId, arr)
      }
    }
    for (const [k, v] of ungrouped) ungrouped.set(k, sortThreads(v))
    for (const [k, v] of grouped) grouped.set(k, sortThreads(v))
    return { ungroupedByProject: ungrouped, byGroupKey: grouped, allVisibleByProject: allVisible }
  }, [visible, projectGroupsMap])

  const { totalCountByProject, totalCountByGroup } = useMemo(() => {
    const byProj = new Map<string, number>()
    const byGrp = new Map<string, number>()
    for (const thread of threads) {
      byProj.set(thread.projectId, (byProj.get(thread.projectId) ?? 0) + 1)
      if (thread.groupId && projectGroupsMap.get(thread.projectId)?.has(thread.groupId)) {
        const key = `${thread.projectId}:${thread.groupId}`
        byGrp.set(key, (byGrp.get(key) ?? 0) + 1)
      }
    }
    return { totalCountByProject: byProj, totalCountByGroup: byGrp }
  }, [threads, projectGroupsMap])

  const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects])

  const groupNameByKey = useMemo(() => {
    const map = new Map<string, string>()
    for (const project of projects) {
      for (const group of project.groups ?? []) {
        map.set(`${project.id}:${group.id}`, group.name)
      }
    }
    return map
  }, [projects])

  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return null
    return sortThreads(threads).filter((thread) => {
      const pName = projectById.get(thread.projectId)?.name ?? ''
      const gName = thread.groupId ? (groupNameByKey.get(`${thread.projectId}:${thread.groupId}`) ?? '') : ''
      return (
        displayThreadTitle(thread, t).toLowerCase().includes(q) ||
        (thread.preview ?? '').toLowerCase().includes(q) ||
        pName.toLowerCase().includes(q) ||
        gName.toLowerCase().includes(q)
      )
    })
  }, [query, threads, projectById, groupNameByKey, t])

  const canDropOn = (projectId: string, targetGroupId: string | null): boolean => {
    if (!draggingThread || draggingThread.projectId !== projectId) return false
    return (draggingThread.groupId ?? null) !== targetGroupId
  }

  const makeDropHandlers = (projectId: string, targetGroupId: string | null) => ({
    onDragOver: (e: DragEvent<HTMLDivElement>) => {
      if (!canDropOn(projectId, targetGroupId)) return
      e.preventDefault()
      e.stopPropagation()
      e.dataTransfer.dropEffect = 'move'
      setDropTarget((prev) =>
        prev?.projectId === projectId && prev.groupId === targetGroupId ? prev : { projectId, groupId: targetGroupId }
      )
    },
    onDragLeave: (e: DragEvent<HTMLDivElement>) => {
      if (e.currentTarget.contains(e.relatedTarget as Node | null)) return
      setDropTarget((prev) =>
        prev?.projectId === projectId && prev.groupId === targetGroupId ? null : prev
      )
    },
    onDrop: (e: DragEvent<HTMLDivElement>) => {
      if (!canDropOn(projectId, targetGroupId) || !draggingThread) return
      e.preventDefault()
      e.stopPropagation()
      const threadId = draggingThread.id
      setDraggingThread(null)
      setDropTarget(null)
      void window.api.updateThread(threadId, { groupId: targetGroupId }).catch((err) => toast(errorText(err), 'error'))
    }
  })

  const startCreateGroup = (project: Project) => {
    if (project.collapsed) void window.api.updateProject(project.id, { collapsed: false })
    setCreatingGroupFor(project.id)
  }

  const renderThread = (thread: ThreadMeta, opts?: { showProject?: string; groups?: ThreadGroup[]; draggable?: boolean }) => {
    const editKey = `thread:${thread.id}`
    const draggable = opts?.draggable ?? false
    return (
      <ThreadRow
        key={thread.id}
        thread={thread}
        active={thread.id === activeId}
        running={runningSet.has(thread.id)}
        editing={editing === editKey}
        projectName={opts?.showProject}
        groups={opts?.groups}
        dragging={draggingThread?.id === thread.id}
        rowRef={thread.id === revealThread?.id ? revealedRow : undefined}
        onEdit={() => setEditing(editKey)}
        onEditDone={() => setEditing(null)}
        onDragStart={
          draggable
            ? (e) => {
                e.dataTransfer.effectAllowed = 'move'
                e.dataTransfer.setData('text/plain', thread.id)
                setDraggingThread({ id: thread.id, projectId: thread.projectId, groupId: thread.groupId })
              }
            : undefined
        }
        onDragEnd={
          draggable
            ? () => {
                setDraggingThread(null)
                setDropTarget(null)
              }
            : undefined
        }
      />
    )
  }

  return (
    <aside className="sidebar">
      <div className="sidebar-top drag" />
      <div className="sidebar-actions">
        <button className="nav-btn nav-primary" onClick={() => goHome()}>
          <IconCompose />
          <span>{t('新对话')}</span>
          <kbd>{window.api.platform === 'darwin' ? '⌘N' : 'Ctrl+N'}</kbd>
        </button>
        <div className="search-box">
          <IconSearch size={14} />
          <input
            ref={searchRef}
            value={query}
            placeholder={t('搜索对话')}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
          />
          {query && (
            <button className="icon-btn tiny" title={t('清空搜索')} onClick={() => setQuery('')}>
              <IconX size={12} />
            </button>
          )}
        </div>
      </div>

      <div className="sidebar-scroll">
        {!results && (
          <button className={`nav-btn grokbot-entry ${view.kind === 'grokbot' ? 'active' : ''}`} onClick={() => openGrokBot()}>
            <IconBot />
            <span>Grok Bot</span>
          </button>
        )}
        {results ? (
          <div className="section">
            <div className="section-title">
              <span>{t('搜索结果 · {count}', { count: results.length })}</span>
            </div>
            {results.length === 0 && <div className="empty-hint">{t('没有匹配的对话')}</div>}
            {results.map((thread) => {
              const p = projectById.get(thread.projectId)
              const gName = thread.groupId ? groupNameByKey.get(`${thread.projectId}:${thread.groupId}`) : undefined
              const label = p ? (gName ? `${p.name} / ${gName}` : p.name) : undefined
              return renderThread(thread, { showProject: label, groups: p?.groups, draggable: false })
            })}
          </div>
        ) : (
          <div className="section">
            <div className="section-title">
              <span>{t('项目')}</span>
              <div className="section-tools">
                <button
                  type="button"
                  className="icon-btn tiny"
                  title={t('全部折叠')}
                  aria-label={t('全部折叠')}
                  disabled={collapsing || taskNavigationPending || projects.every((project) => project.collapsed)}
                  onClick={() => {
                    setCollapsing(true)
                    void collapseAllProjects().finally(() => setCollapsing(false))
                  }}
                >
                  <IconChevronRight size={14} />
                </button>
                <MenuButton
                  className="icon-btn tiny"
                  title={t('更多')}
                  placement="bottom-end"
                  items={[
                    { label: t('导入 Cursor CLI 历史会话…'), icon: <IconImport size={14} />, onSelect: onOpenImport },
                    {
                      label: t('显示已归档对话'),
                      icon: <IconArchive size={14} />,
                      checked: showArchived,
                      onSelect: () => window.api.updateSettings({ showArchived: !showArchived })
                    }
                  ]}
                >
                  <IconMore size={14} />
                </MenuButton>
                <button className="icon-btn tiny" title={t('添加项目')} onClick={() => addProjectInteractive().then((id) => id && goHome(id))}>
                  <IconPlus size={14} />
                </button>
              </div>
            </div>
            {projects.length === 0 && (
              <div className="empty-hint">
                {t('还没有项目。')}
                <button className="link-btn" onClick={() => addProjectInteractive().then((id) => id && goHome(id))}>
                  {t('添加项目文件夹')}
                </button>
                <span> {t('或')} </span>
                <button className="link-btn" onClick={onOpenImport}>
                  {t('导入 CLI 历史')}
                </button>
              </div>
            )}
            {projects.map((p, i) => {
              const groups = p.groups ?? []
              const ungrouped = ungroupedByProject.get(p.id) ?? []
              const allVisible = allVisibleByProject.get(p.id) ?? []
              const isExpanded = !!expanded[p.id]
              const shownUngrouped = isExpanded ? ungrouped : ungrouped.slice(0, COLLAPSED_LIMIT)
              if (
                !isExpanded &&
                revealThread?.projectId === p.id &&
                !revealGroup &&
                !shownUngrouped.includes(revealThread)
              ) {
                shownUngrouped.push(revealThread)
              }
              const anyRunning = allVisible.some((thread) => runningSet.has(thread.id))
              const rootDropHandlers = makeDropHandlers(p.id, null)
              const isRootDropTarget = dropTarget?.projectId === p.id && dropTarget.groupId === null
              const isCreatingHere = creatingGroupFor === p.id
              return (
                <div key={p.id} className="project">
                  <ProjectRow
                    project={p}
                    index={i}
                    total={projects.length}
                    count={totalCountByProject.get(p.id) ?? 0}
                    running={anyRunning}
                    editing={editing === `project:${p.id}`}
                    dropTarget={isRootDropTarget}
                    onEdit={() => setEditing(`project:${p.id}`)}
                    onEditDone={() => setEditing(null)}
                    onCreateGroup={() => startCreateGroup(p)}
                    {...rootDropHandlers}
                  />
                  {!p.collapsed && (
                    <div className="project-threads">
                      {ungrouped.length === 0 && groups.length === 0 && !isCreatingHere && (
                        <div className="empty-hint small">{t('暂无对话')}</div>
                      )}
                      {(ungrouped.length > 0 || (draggingThread?.projectId === p.id && !!draggingThread.groupId)) && (
                        <div
                          className={`project-ungrouped ${isRootDropTarget ? 'drop-target' : ''}`}
                          {...rootDropHandlers}
                        >
                          {shownUngrouped.map((thread) => renderThread(thread, { groups, draggable: true }))}
                          {(isExpanded ? ungrouped.length > COLLAPSED_LIMIT : ungrouped.length > shownUngrouped.length) && (
                            <button className="show-more" onClick={() => setExpanded((e) => ({ ...e, [p.id]: !isExpanded }))}>
                              {isExpanded ? t('收起') : t('显示更多（{count}）', { count: ungrouped.length - shownUngrouped.length })}
                            </button>
                          )}
                        </div>
                      )}
                      {groups.map((group, gi) => {
                        const groupKey = `${p.id}:${group.id}`
                        const groupThreads = byGroupKey.get(groupKey) ?? []
                        const groupExpanded = !!expanded[groupKey]
                        const shownGroupThreads = groupExpanded ? groupThreads : groupThreads.slice(0, COLLAPSED_LIMIT)
                        if (
                          !groupExpanded &&
                          revealThread?.projectId === p.id &&
                          revealGroup?.id === group.id &&
                          !shownGroupThreads.includes(revealThread)
                        ) {
                          shownGroupThreads.push(revealThread)
                        }
                        const groupRunning = groupThreads.some((thread) => runningSet.has(thread.id))
                        const groupUnread = groupThreads.some((thread) => isThreadUnread(thread, app))
                        const groupDropHandlers = makeDropHandlers(p.id, group.id)
                        const isGroupDropTarget = dropTarget?.projectId === p.id && dropTarget.groupId === group.id
                        return (
                          <div
                            key={group.id}
                            className={`thread-group ${isGroupDropTarget ? 'drop-target' : ''}`}
                            {...groupDropHandlers}
                          >
                            <GroupRow
                              project={p}
                              group={group}
                              index={gi}
                              total={groups.length}
                              count={totalCountByGroup.get(groupKey) ?? 0}
                              running={groupRunning}
                              unread={groupUnread}
                              editing={editing === `group:${group.id}`}
                              dropTarget={isGroupDropTarget}
                              onEdit={() => setEditing(`group:${group.id}`)}
                              onEditDone={() => setEditing(null)}
                            />
                            {!group.collapsed && (
                              <div className="group-threads">
                                {groupThreads.length === 0 && <div className="empty-hint small">{t('暂无对话')}</div>}
                                {shownGroupThreads.map((thread) => renderThread(thread, { groups, draggable: true }))}
                                {(groupExpanded ? groupThreads.length > COLLAPSED_LIMIT : groupThreads.length > shownGroupThreads.length) && (
                                  <button className="show-more" onClick={() => setExpanded((e) => ({ ...e, [groupKey]: !groupExpanded }))}>
                                    {groupExpanded ? t('收起') : t('显示更多（{count}）', { count: groupThreads.length - shownGroupThreads.length })}
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        )
                      })}
                      {isCreatingHere && (
                        <div className="group-row group-create-row">
                          <span className="chev"><IconChevronRight size={11} /></span>
                          <IconGroup size={14} className="group-icon" />
                          <InlineRename
                            value=""
                            placeholder={t('分组名称')}
                            onDone={(name) => {
                              setCreatingGroupFor(null)
                              if (name) {
                                void window.api.createGroup(p.id, name).catch((err) => toast(errorText(err), 'error'))
                              }
                            }}
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      <div className="sidebar-bottom">
        <TaskCounts
          counts={taskCounts}
          onOpenRunning={() => void openNextRunningThread()}
          onOpenUnread={() => void openNextUnreadThread()}
          navigationPending={taskNavigationPending || collapsing}
        />
        <button className="nav-btn" onClick={onOpenSettings}>
          <IconSettings />
          <span>{t('设置')}</span>
        </button>
      </div>
      <ResizeHandle panel="sidebar" label={t('调整侧边栏宽度')} />
    </aside>
  )
})
