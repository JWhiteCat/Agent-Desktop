import { useSyncExternalStore } from 'react'
import { setLanguage } from '@shared/i18n'
import type { CommandCache, SlashCommand } from '@shared/commands'
import type { SkinConfig } from '@shared/skins'
import type { AgentMode, AppState, CliProvider, Item, ModelInfo, SendDelivery } from '@shared/types'
import { syncRemoteViewIfEnabled } from '../lib/view-route'
import { readCommandCache } from './persistence'
import { pruneDrafts } from './drafts'

export type View = { kind: 'home'; projectId?: string; groupId?: string } | { kind: 'thread'; id: string } | { kind: 'grokbot'; botId?: string }

export interface UIState {
  skinPreview?: SkinConfig
  app: AppState
  items: Record<string, Item[] | undefined>
  commandsByThread: Record<string, SlashCommand[] | undefined>
  /** Last slash-command list announced by each CLI. Shared by new conversations. */
  commandsByCli: CommandCache
  /** `.agents` skills keyed by `skillCommandsKey`. */
  skillCommands: Record<string, SlashCommand[] | undefined>
  view: View
  models: ModelInfo[]
  modelsByCli: Record<CliProvider, ModelInfo[]>
  modelErrorByCli: Record<CliProvider, string>
  toast?: { id: number; text: string; level: 'info' | 'error' }
  lastProjectId?: string
  taskNavigationPending?: boolean
  /** A navigation request, retained while its target is open so a remounted sidebar can reveal it. */
  sidebarReveal?: { threadId: string; token: number }
}

export interface SendOptions {
  model: string
  mode: AgentMode
  force: boolean
  worktree?: boolean
  cli?: CliProvider
  attachmentIds?: string[]
  /** Set only while the conversation is running. */
  delivery?: SendDelivery
}

type Listener = () => void

let state: UIState = {
  app: { projects: [], threads: [], settings: {} as AppState['settings'], running: [] },
  items: {},
  commandsByThread: {},
  commandsByCli: readCommandCache(),
  skillCommands: {},
  view: { kind: 'home' },
  models: [{ id: 'auto', label: 'Auto' }],
  modelsByCli: { cursor: [{ id: 'auto', label: 'Auto' }], codex: [], claude: [], antigravity: [] },
  modelErrorByCli: { cursor: '', codex: '', claude: '', antigravity: '' }
}
const listeners = new Set<Listener>()

export function getState(): UIState {
  return state
}

export function setState(patch: Partial<UIState> | ((s: UIState) => Partial<UIState>)): void {
  const prevView = state.view
  const next = typeof patch === 'function' ? patch(state) : patch
  state = { ...state, ...next }
  if (next.view && state.sidebarReveal &&
    (next.view.kind !== 'thread' || next.view.id !== state.sidebarReveal.threadId)) {
    state = { ...state, sidebarReveal: undefined }
  }
  if (next.app) {
    pruneDrafts(next.app)
    setLanguage(next.app.settings.language, next.app.systemLocale ?? (typeof navigator === 'undefined' ? undefined : navigator.language))
  }
  if (next.view) syncRemoteViewIfEnabled(prevView, state.view)
  for (const l of listeners) l()
}

export function useStore<T>(selector: (s: UIState) => T): T {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => selector(state),
    () => selector(state)
  )
}
