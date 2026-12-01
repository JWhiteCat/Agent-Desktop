import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { DesktopApi } from '@shared/api'

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_e: IpcRendererEvent, payload: T): void => cb(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

// A notification can open a new window before the renderer has loaded its state.
let pendingFocus: string | undefined
const focusListeners = new Set<(id: string) => void>()
if (process.isMainFrame) subscribe<string>('thread:focus', (id) => {
  if (!focusListeners.size) pendingFocus = id
  else for (const listener of focusListeners) listener(id)
})

const api: DesktopApi = {
  platform: process.platform,
  isRemote: false,
  getState: () => ipcRenderer.invoke('state:get'),
  pickProject: () => ipcRenderer.invoke('project:pick'),
  addProject: (p) => ipcRenderer.invoke('project:add', p),
  updateProject: (id, patch) => ipcRenderer.invoke('project:update', id, patch),
  removeProject: (id) => ipcRenderer.invoke('project:remove', id),
  reorderProjects: (ids) => ipcRenderer.invoke('project:reorder', ids),
  collapseAllProjects: () => ipcRenderer.invoke('project:collapseAll'),
  createGroup: (projectId, name) => ipcRenderer.invoke('project:createGroup', projectId, name),
  updateGroup: (projectId, groupId, patch) => ipcRenderer.invoke('project:updateGroup', projectId, groupId, patch),
  removeGroup: (projectId, groupId) => ipcRenderer.invoke('project:removeGroup', projectId, groupId),
  reorderGroups: (projectId, ids) => ipcRenderer.invoke('project:reorderGroups', projectId, ids),
  createThread: (projectId, mode, model, force, cli, groupId) => ipcRenderer.invoke('thread:create', projectId, mode, model, force, cli, groupId),
  updateThread: (id, patch) => ipcRenderer.invoke('thread:update', id, patch),
  deleteThread: (id) => ipcRenderer.invoke('thread:delete', id),
  forkThread: (id, throughItemId) => ipcRenderer.invoke('thread:fork', id, throughItemId),
  getItems: (id) => ipcRenderer.invoke('thread:items', id),
  syncFromCli: (id) => ipcRenderer.invoke('thread:syncFromCli', id),
  send: (req) => ipcRenderer.invoke('agent:send', req),
  uploadAttachment: (req) => ipcRenderer.invoke('attachment:upload', req),
  readAttachment: (id) => ipcRenderer.invoke('attachment:read', id),
  prepareToolImages: (threadId, itemId) => ipcRenderer.invoke('tool-image:list', threadId, itemId),
  readToolImage: (threadId, itemId, imageId) => ipcRenderer.invoke('tool-image:read', threadId, itemId, imageId),
  copyToolImage: (threadId, itemId, imageId, png) => ipcRenderer.invoke('tool-image:copy', threadId, itemId, imageId, png),
  openAttachment: (id) => ipcRenderer.invoke('attachment:open', id),
  prepareCommands: (threadId, opts) => ipcRenderer.invoke('agent:prepare', threadId, opts),
  stop: (id) => ipcRenderer.invoke('agent:stop', id),
  removeQueued: (threadId, messageId) => ipcRenderer.invoke('agent:queueRemove', threadId, messageId),
  reorderQueued: (threadId, ids) => ipcRenderer.invoke('agent:queueReorder', threadId, ids),
  sendQueuedNow: (threadId, messageId) => ipcRenderer.invoke('agent:queueSendNow', threadId, messageId),
  answerQuestion: (threadId, questionId, answers) => ipcRenderer.invoke('agent:answerQuestion', threadId, questionId, answers),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),
  skinPickSource: (directory) => ipcRenderer.invoke('skin:pick', directory),
  skinScanWallpapers: (manual) => ipcRenderer.invoke('skin:scan', manual),
  skinSource: (id) => ipcRenderer.invoke('skin:source', id),
  skinSave: (skin) => ipcRenderer.invoke('skin:save', skin),
  skinDelete: (id) => ipcRenderer.invoke('skin:delete', id),
  usageSummary: (period, cli) => ipcRenderer.invoke('usage:summary', period, cli),
  usageQuotas: () => ipcRenderer.invoke('usage:quotas'),
  usageQuota: (provider) => ipcRenderer.invoke('usage:quota', provider),
  consumeCodexReset: (creditId) => ipcRenderer.invoke('usage:consumeCodexReset', creditId),
  listModels: (refresh, provider) => ipcRenderer.invoke('cli:models', refresh, provider),
  cliInfo: (provider, refresh) => ipcRenderer.invoke('cli:info', provider, refresh),
  login: (provider) => ipcRenderer.invoke('cli:login', provider),
  cliInstallStatus: (provider) => ipcRenderer.invoke('cli:installStatus', provider),
  installCli: (provider) => ipcRenderer.invoke('cli:install', provider),
  updateCli: (provider) => ipcRenderer.invoke('cli:update', provider),
  appCliPathStatus: () => ipcRenderer.invoke('app-cli:status'),
  installAppCliToPath: () => ipcRenderer.invoke('app-cli:install'),
  uninstallAppCliFromPath: () => ipcRenderer.invoke('app-cli:uninstall'),
  scanCliSessions: () => ipcRenderer.invoke('cli:scan'),
  importCliSessions: (ids) => ipcRenderer.invoke('cli:import', ids),
  gitDiff: (cwd) => ipcRenderer.invoke('git:diff', cwd),
  openPath: (p) => ipcRenderer.invoke('shell:openPath', p),
  openSkillsDir: () => ipcRenderer.invoke('shell:openSkills'),
  localMcpList: () => ipcRenderer.invoke('local:mcpList'),
  localMcpSave: (req) => ipcRenderer.invoke('local:mcpSave', req),
  localMcpToggle: (id, enabled, hash) => ipcRenderer.invoke('local:mcpToggle', id, enabled, hash),
  localMcpDelete: (id, hash) => ipcRenderer.invoke('local:mcpDelete', id, hash),
  localSkillList: () => ipcRenderer.invoke('local:skillList'),
  localSkillCommands: (projectId, threadId) => ipcRenderer.invoke('local:skillCommands', projectId, threadId),
  localSkillRead: (id) => ipcRenderer.invoke('local:skillRead', id),
  localSkillSave: (req) => ipcRenderer.invoke('local:skillSave', req),
  localSkillToggle: (id, enabled) => ipcRenderer.invoke('local:skillToggle', id, enabled),
  localSkillDelete: (id) => ipcRenderer.invoke('local:skillDelete', id),
  openInEditor: (p, editor) => editor === undefined ? ipcRenderer.invoke('shell:openInEditor', p) : ipcRenderer.invoke('shell:openInEditor', p, editor),
  runToolbarCommand: (buttonId, threadId) => ipcRenderer.invoke('shell:runToolbarCommand', buttonId, threadId),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  grokbotList: () => ipcRenderer.invoke('grokbot:list'),
  grokbotHistory: (name) => ipcRenderer.invoke('grokbot:history', name),
  grokbotCached: (name) => ipcRenderer.invoke('grokbot:cached', name),
  grokbotPoll: (name, cursor, sessionId) => ipcRenderer.invoke('grokbot:poll', name, cursor, sessionId),
  grokbotSend: (name, text) => ipcRenderer.invoke('grokbot:send', name, text),
  grokbotInterrupt: (name) => ipcRenderer.invoke('grokbot:interrupt', name),
  grokbotCreate: (name) => ipcRenderer.invoke('grokbot:create', name),
  grokbotAttachments: (name, messages) => ipcRenderer.invoke('grokbot:attachments', name, messages),
  grokbotAttachmentData: (sha256) => ipcRenderer.invoke('grokbot:attachmentData', sha256),
  grokbotSaveAttachment: (sha256) => ipcRenderer.invoke('grokbot:attachmentSave', sha256),
  grokbotRevealAttachment: (sha256) => ipcRenderer.invoke('grokbot:attachmentReveal', sha256),
  remoteInfo: () => ipcRenderer.invoke('remote:info'),
  resetRemoteToken: () => ipcRenderer.invoke('remote:resetToken'),
  onEvent: (cb) => subscribe('agent:event', cb),
  onState: (cb) => subscribe('state:changed', cb),
  onFocusThread: (cb) => {
    focusListeners.add(cb)
    if (pendingFocus !== undefined) {
      const id = pendingFocus
      pendingFocus = undefined
      cb(id)
    }
    return () => { focusListeners.delete(cb) }
  }
}

if (process.isMainFrame) contextBridge.exposeInMainWorld('api', api)
