import type { DragEvent } from 'react'
import type { Project, ThreadGroup } from '@shared/types'
import { useT } from '../../lib/i18n'
import { goHome } from '../../store'
import {
  IconChevronDown,
  IconChevronRight,
  IconCompose,
  IconEdit,
  IconGroup,
  IconMore,
  IconTrash,
  Spinner
} from '../icons'
import { MenuButton, type MenuEntry } from '../Menu'
import { InlineRename } from './InlineRename'

export function GroupRow(props: {
  project: Project
  group: ThreadGroup
  index: number
  total: number
  count: number
  running: boolean
  unread: boolean
  editing: boolean
  dropTarget?: boolean
  onEdit: () => void
  onEditDone: () => void
  onDragOver?: (e: DragEvent<HTMLDivElement>) => void
  onDragLeave?: (e: DragEvent<HTMLDivElement>) => void
  onDrop?: (e: DragEvent<HTMLDivElement>) => void
}) {
  const t = useT()
  const { project, group, index, total, editing } = props
  const groups = project.groups ?? []
  const move = (delta: number) => {
    const ids = groups.map((x) => x.id)
    const j = index + delta
    ;[ids[index], ids[j]] = [ids[j], ids[index]]
    void window.api.reorderGroups(project.id, ids)
  }
  const menu: MenuEntry[] = [
    { label: t('新对话'), icon: <IconCompose size={14} />, onSelect: () => goHome(project.id, group.id) },
    { label: t('重命名'), icon: <IconEdit size={14} />, onSelect: props.onEdit },
    'separator',
    { label: t('上移'), disabled: index === 0, onSelect: () => move(-1) },
    { label: t('下移'), disabled: index === total - 1, onSelect: () => move(1) },
    'separator',
    {
      label: t('删除分组'),
      icon: <IconTrash size={14} />,
      danger: true,
      onSelect: () => {
        const message = props.count > 0
          ? t('删除分组「{name}」？\n组内的 {count} 个对话将移回项目根部，不会被删除。', { name: group.name, count: props.count })
          : t('删除分组「{name}」？', { name: group.name })
        if (confirm(message)) {
          void window.api.removeGroup(project.id, group.id)
        }
      }
    }
  ]
  return (
    <div
      className={`group-row ${props.dropTarget ? 'drop-target' : ''}`}
      title={group.name}
      onClick={() => void window.api.updateGroup(project.id, group.id, { collapsed: !group.collapsed })}
      onDoubleClick={(e) => {
        e.stopPropagation()
        props.onEdit()
      }}
      onDragOver={props.onDragOver}
      onDragLeave={props.onDragLeave}
      onDrop={props.onDrop}
    >
      <span className="chev">{group.collapsed ? <IconChevronRight size={11} /> : <IconChevronDown size={11} />}</span>
      <IconGroup size={14} className="group-icon" />
      {editing ? (
        <InlineRename
          value={group.name}
          onDone={(v) => {
            if (v) void window.api.updateGroup(project.id, group.id, { name: v })
            props.onEditDone()
          }}
        />
      ) : (
        <span className="group-name">{group.name}</span>
      )}
      {group.collapsed && (props.unread ? <span className="unread-dot" /> : props.running ? <Spinner size={11} /> : null)}
      {!editing && props.count > 0 && <span className="group-count">{props.count}</span>}
      <div className="row-tools" onClick={(e) => e.stopPropagation()}>
        <button className="icon-btn tiny" title={t('在此分组中新建对话')} onClick={() => goHome(project.id, group.id)}>
          <IconCompose size={13} />
        </button>
        <MenuButton className="icon-btn tiny" items={menu} placement="bottom-end" title={t('分组操作')}>
          <IconMore size={14} />
        </MenuButton>
      </div>
    </div>
  )
}
