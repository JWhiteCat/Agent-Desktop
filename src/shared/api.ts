import type { ToolImageData, ToolImageRef } from './tool-images'
import type {
  AgentEvent,
  AgentMode,
  AppCliPathStatus,
  AppState,
  CliInfo,
  CliInstallStatus,
  CliProvider,
  CliSession,
  EditorId,
  GitDiff,
  GrokBotCachedChat,
  GrokBotHistory,
  GrokBotInfo,
  GrokBotList,
  GrokBotMessage,
  GrokBotPoll,
  Item,
  ModelInfo,
  Project,
  QuestionAnswer,
  RemoteInfo,
  PrepareRequest,
  SendRequest,
  Settings,
  ThreadGroup,
  ThreadMeta,
  ThreadUpdatePatch
} from './types'
import type { SlashCommand } from './commands'
import type { SkinConfig, SkinSource, WallpaperEntry } from './skins'
import type { LocalMcpReport, LocalMcpSaveRequest, LocalSkillContent, LocalSkillReport, LocalSkillSaveRequest } from './local-config'
import type { ProviderQuota, QuotaReport } from './quota'
import type { UsageReport, UsageWindow } from './usage'
import type { AttachmentData, AttachmentRef, AttachmentUpload } from './attachments'

export interface ForkResult {
  thread: ThreadMeta
  items: Item[]
}

export interface DesktopApi {
  platform: NodeJS.Platform | 'web'
  /** True in a phone browser connected over the LAN. */
  isRemote: boolean
  getState(): Promise<AppState>
  pickProject(): Promise<Project | null>
  addProject(path: string): Promise<Project>
  updateProject(id: string, patch: Partial<Project>): Promise<void>
  removeProject(id: string): Promise<void>
  reorderProjects(ids: string[]): Promise<void>
  collapseAllProjects(): Promise<void>
  createGroup(projectId: string, name: string): Promise<ThreadGroup>
  updateGroup(projectId: string, groupId: string, patch: Partial<Pick<ThreadGroup, 'name' | 'collapsed'>>): Promise<void>
  removeGroup(projectId: string, groupId: string): Promise<void>
  reorderGroups(projectId: string, ids: string[]): Promise<void>
  createThread(projectId: string, mode: AgentMode, model: string, force?: boolean, cli?: CliProvider, groupId?: string): Promise<ThreadMeta>
  updateThread(id: string, patch: ThreadUpdatePatch): Promise<void>
  deleteThread(id: string): Promise<void>
  /** Copies the conversation. `throughItemId` keeps messages only through that item. */
  forkThread(id: string, throughItemId?: string): Promise<ForkResult>
  getItems(threadId: string): Promise<Item[]>
  syncFromCli(threadId: string): Promise<Item[]>
  send(req: SendRequest): Promise<void>
  uploadAttachment(req: AttachmentUpload): Promise<AttachmentRef>
  readAttachment(id: string): Promise<AttachmentData>
  prepareToolImages(threadId: string, itemId: string): Promise<{ images: ToolImageRef[]; error?: string; retryable?: boolean }>
  readToolImage(threadId: string, itemId: string, imageId: string): Promise<ToolImageData>
  copyToolImage(threadId: string, itemId: string, imageId: string, png: string): Promise<void>
  /** Opens a managed attachment in its desktop application. */
  openAttachment(id: string): Promise<void>
  /** Loads slash commands for a thread that already has a CLI session. */
  prepareCommands(threadId: string, opts: PrepareRequest): Promise<SlashCommand[]>
  stop(threadId: string): Promise<void>
  removeQueued(threadId: string, messageId: string): Promise<void>
  /** `ids` is the full new order; ids no longer queued are ignored. */
  reorderQueued(threadId: string, ids: string[]): Promise<void>
  /** Stops the current turn when one is running and sends this queued message next. */
  sendQueuedNow(threadId: string, messageId: string): Promise<void>
  /** `null` skips the question. */
  answerQuestion(threadId: string, questionId: string, answers: QuestionAnswer[] | null): Promise<void>
  updateSettings(patch: Partial<Settings>): Promise<Settings>
  skinPickSource(directory?: boolean): Promise<SkinSource | null>
  skinScanWallpapers(manual?: boolean): Promise<WallpaperEntry[] | null>
  skinSource(id: string): Promise<SkinSource>
  skinSave(skin: SkinConfig): Promise<SkinConfig>
  skinDelete(id: string): Promise<void>
  usageSummary(period: UsageWindow, cli?: CliProvider): Promise<UsageReport>
  usageQuotas(): Promise<QuotaReport>
  usageQuota(provider: ProviderQuota['provider']): Promise<ProviderQuota>
  /** Redeems one Codex reset card. The caller must already have confirmed. */
  consumeCodexReset(creditId: string): Promise<void>
  listModels(refresh?: boolean, provider?: CliProvider): Promise<ModelInfo[]>
  /** Reuses persisted detection results unless refresh is true or the configuration changed. */
  cliInfo(provider?: CliProvider, refresh?: boolean): Promise<CliInfo>
  login(provider?: CliProvider): Promise<string>
  cliInstallStatus(provider: CliProvider): Promise<CliInstallStatus>
  installCli(provider: CliProvider): Promise<void>
  updateCli(provider: CliProvider): Promise<string>
  /** Desktop only: inspects whether `agent-desktop` / `agd` are installed on PATH. */
  appCliPathStatus(): Promise<AppCliPathStatus>
  /** Desktop only: registers `agent-desktop` and `agd` on the user's PATH. */
  installAppCliToPath(): Promise<AppCliPathStatus>
  /** Desktop only: removes `agent-desktop` and `agd` from the user's PATH. */
  uninstallAppCliFromPath(): Promise<AppCliPathStatus>
  scanCliSessions(): Promise<CliSession[]>
  importCliSessions(chatIds: string[]): Promise<number>
  gitDiff(cwd: string): Promise<GitDiff>
  openPath(path: string): Promise<void>
  openSkillsDir(): Promise<void>
  /** MCP servers in the CLIs' own config files, including disabled ones held by this app. */
  localMcpList(): Promise<LocalMcpReport>
  localMcpSave(req: LocalMcpSaveRequest): Promise<void>
  localMcpToggle(id: string, enabled: boolean, fileHash?: string): Promise<void>
  localMcpDelete(id: string, fileHash?: string): Promise<void>
  /** Skills in user, project, built-in, and plugin directories. */
  localSkillList(): Promise<LocalSkillReport>
  /** `.agents` skills for the project, or for the thread's working directory, as slash commands. */
  localSkillCommands(projectId: string, threadId?: string): Promise<SlashCommand[]>
  localSkillRead(id: string): Promise<LocalSkillContent>
  localSkillSave(req: LocalSkillSaveRequest): Promise<void>
  localSkillToggle(id: string, enabled: boolean): Promise<void>
  /** Moves the skill directory to the trash. */
  localSkillDelete(id: string): Promise<void>
  openInEditor(path: string, editor?: EditorId): Promise<boolean>
  /** Desktop only: runs a saved visible command for the current conversation in a new terminal. */
  runToolbarCommand(buttonId: string, threadId: string): Promise<void>
  openExternal(url: string): Promise<void>
  /** Bots cached by the Grok Bot desktop app on the desktop host, plus names added in Settings. */
  grokbotList(): Promise<GrokBotList>
  /** Messages saved on the desktop host from an earlier visit, without a network request. */
  grokbotCached(name: string): Promise<GrokBotCachedChat | null>
  grokbotHistory(name: string): Promise<GrokBotHistory>
  /** Entries after `cursor`. Passing the shown `sessionId` lets the host reload when the bot behind the name changed. */
  grokbotPoll(name: string, cursor: string, sessionId?: string): Promise<GrokBotPoll>
  grokbotSend(name: string, text: string): Promise<void>
  grokbotInterrupt(name: string): Promise<void>
  /** Opens the bot of this name, creating it when the account has none, and adds it to the Settings list. */
  grokbotCreate(name: string): Promise<GrokBotInfo>
  /** Looks again in the Grok Bot app's local cache for files of these messages. */
  grokbotAttachments(name: string, messages: GrokBotMessage[]): Promise<GrokBotMessage[]>
  /** Bytes of a cached bot file seen in a transcript. */
  grokbotAttachmentData(sha256: string): Promise<AttachmentData>
  /** Desktop only: save dialog. Resolves to the saved path, or empty when cancelled. */
  grokbotSaveAttachment(sha256: string): Promise<string>
  /** Desktop only: shows the cached file in the file manager. */
  grokbotRevealAttachment(sha256: string): Promise<void>
  remoteInfo(): Promise<RemoteInfo>
  /** Issues a new token; links handed out earlier stop working. */
  resetRemoteToken(): Promise<RemoteInfo>
  onEvent(cb: (ev: AgentEvent) => void): () => void
  onState(cb: (state: AppState) => void): () => void
  /** Remote transports announce reconnects so cached conversation history can be refreshed. */
  onReconnect?(cb: () => void): () => void
  onFocusThread(cb: (threadId: string) => void): () => void
}
