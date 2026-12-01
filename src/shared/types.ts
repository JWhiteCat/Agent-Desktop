import type { SlashCommand } from './commands'
import type { AttachmentRef } from './attachments'
export type { AttachmentRef, AttachmentUpload, AttachmentData } from './attachments'
import type { Language, LocalizedMessage } from './i18n'
import type { TokenUsage } from './model-prices'
import type { TurnQuotaSnapshot, TurnQuotaUsage, WeeklyQuotaEstimate } from './turn-quota'
import type { CodexSessionUsage, CodexThreadUsage } from './codex-account'
import type { PanelWidths } from './panel-widths'
import { DEFAULT_FONT_SIZE } from './appearance'
import { DEFAULT_SKIN, type SkinConfig } from './skins'
import { DEFAULT_THREAD_TOOLBAR_BUTTONS } from './toolbar'

export type EditorId = 'cursor' | 'vscode'
export type BuiltinToolbarAction = 'fork' | 'files' | 'vscode' | 'cursor' | 'changes'

export type ToolbarButton =
  | { id: string; visible: boolean; kind: 'builtin'; action: BuiltinToolbarAction }
  | { id: string; visible: boolean; kind: 'command'; name: string; program: string; args: string[] }

export type AgentMode = 'agent' | 'plan' | 'ask'

/** Which local CLI owns a thread. Missing values on older threads mean Cursor. */
export const CLI_PROVIDERS = ['cursor', 'codex', 'claude', 'antigravity'] as const
export type CliProvider = (typeof CLI_PROVIDERS)[number]

export function isCliProvider(value: unknown): value is CliProvider {
  return CLI_PROVIDERS.some((provider) => provider === value)
}

/** Older saved settings and threads omit the field and stay on Cursor. */
export function normalizeCliProvider(value: unknown): CliProvider {
  return isCliProvider(value) ? value : 'cursor'
}

export function threadCli(thread: { cli?: CliProvider }): CliProvider {
  return normalizeCliProvider(thread.cli)
}

export function cliTitle(cli: CliProvider): string {
  if (cli === 'codex') return 'Codex'
  if (cli === 'claude') return 'Claude'
  if (cli === 'antigravity') return 'Antigravity'
  return 'Cursor'
}

export interface ThreadGroup {
  id: string
  name: string
  createdAt: number
  collapsed?: boolean
}

export interface Project {
  id: string
  name: string
  path: string
  createdAt: number
  collapsed?: boolean
  /** Optional user-defined subgroups for organizing conversations within this project. */
  groups?: ThreadGroup[]
  /** Last Cursor model chosen in this project. Unset projects use settings.defaultModel. */
  model?: string
  /** Last Codex model chosen in this project. Unset projects use settings.codexDefaultModel. */
  codexModel?: string
  /** Last Claude model chosen in this project. Unset projects use settings.claudeDefaultModel. */
  claudeModel?: string
  antigravityModel?: string
}

export interface ThreadMeta {
  id: string
  projectId: string
  /** Optional subgroup id belonging to this thread's project. Omitted when ungrouped. */
  groupId?: string
  title: string
  /** Only explicit application-generated placeholders are localized; user and legacy titles stay literal. */
  titleKind?: 'default' | 'untitled'
  /** CLI chat/session id, used to resume with ACP `session/load`. Cursor can also resume in a terminal with `agent --resume`. */
  chatId?: string
  /** Last copied item to replay into a new session. Cleared after its first successful prompt. */
  forkContextThroughItemId?: string
  /** Which CLI created this thread. Omitted on threads saved before Codex support; those stay on Cursor. */
  cli?: CliProvider
  /** Actual working directory reported by the CLI (differs from project path for worktrees). */
  cwd?: string
  model?: string
  modelLabel?: string
  mode: AgentMode
  /** Full-access selection for this thread. Older threads use the settings default until selected or sent. */
  force?: boolean
  worktree?: boolean
  createdAt: number
  updatedAt: number
  pinned?: boolean
  archived?: boolean
  unread?: boolean
  preview?: string
  source: 'app' | 'cli'
  /** Last time local items were rebuilt from (or written alongside) the CLI chat store. */
  syncedAt?: number
}

/** Patch payload for updating thread metadata. `groupId: null` clears the subgroup cleanly over JSON RPC. */
export type ThreadUpdatePatch = Omit<Partial<ThreadMeta>, 'groupId'> & { groupId?: string | null }

export interface UserItem {
  id: string
  kind: 'user'
  text: string
  createdAt: number
  attachments?: AttachmentRef[]
  /** Stable across CLI synchronization and forks, unlike the display item id. */
  managedMessageId?: string
}

export interface AssistantItem {
  id: string
  kind: 'assistant'
  text: string
  /** ACP message identity; chunks with different IDs belong to separate replies. */
  messageId?: string
}

export interface ThinkingItem {
  id: string
  kind: 'thinking'
  text: string
  done: boolean
  startedAt: number
  endedAt?: number
}

export interface ToolItem {
  images?: import('./tool-images').ToolImageRef[]
  imageError?: string
  id: string
  kind: 'tool'
  callId: string
  tool: string
  args: any
  result?: any
  status: 'running' | 'success' | 'error'
  startedAt: number
  endedAt?: number
  /** Operation-owned evidence. Pending previews are displayed only after success. */
  fileChanges?: ToolFileChange[]
}

export interface ToolFileChange {
  path: string
  diff?: string
  binary?: boolean
  source: 'tool-result' | 'edit-input'
  diffOmitted?: boolean
}

export interface FileChange {
  /** Absolute working file path; diff headers can remain repository-relative. */
  path: string
  diff: string
}

export interface ResultItem {
  id: string
  kind: 'result'
  isError: boolean
  /** Saved workspace snapshot delta; can include external writers. Never agent attribution. */
  fileChanges?: FileChange[]
  durationMs?: number
  /** Client-observed prompt interval, not backend prefill/decode timing. Absent in older history. */
  timing?: {
    elapsedMs: number
    /** Prompt dispatch to first main-agent model output (thought, reply text, tool call, or plan). */
    firstTokenMs?: number
    /** Prompt dispatch to first non-whitespace assistant text; excludes thought/tool updates. */
    firstVisibleOutputMs?: number
    /** BPE-estimated visible text after each first delivery batch; no billing/reasoning tokens. */
    visibleStream?: {
      tokenizer: 'cl100k_base'
      tokens: number
      durationMs: number
      segments: number
      excludedSegments: number
    }
    outcome: 'completed' | 'cancelled' | 'failed'
  }
  /** When this turn finished. Older transcripts omit it; usage stats then use the preceding user message. */
  createdAt?: number
  /** Model id used for this turn. */
  model?: string
  /** API model id reported for this turn when `model` is a CLI alias such as Claude's `opus`; used for pricing. */
  apiModel?: string
  /** CLI that ran this turn, retained when the conversation switches CLI. */
  cli?: CliProvider
  /** Stable across a fork so the same turn is not counted twice. */
  usageId?: string
  usage?: TokenUsage
  /** False while a Codex rollout may still be receiving its final usage events. */
  usageComplete?: boolean
  /** Account quota increases observed during a Codex turn; absent when no comparable snapshots exist. */
  quotaUsage?: TurnQuotaUsage
  /** Account windows observed for this result, separate from this session's consumption. */
  quotaSnapshot?: TurnQuotaSnapshot
  /** Fixed weekly account-quota difference around this turn, separate from attributed session usage. */
  weeklyQuotaEstimate?: WeeklyQuotaEstimate
  /** Codex's own cumulative estimate for this thread when the service provides it. */
  codexThreadUsage?: CodexThreadUsage
  /** Personal-plan quota attributed by Codex to this session, never an account delta. */
  codexSessionUsage?: CodexSessionUsage
}

export interface NoticeItem {
  id: string
  kind: 'notice'
  level: 'info' | 'error'
  text: string
  /** Present only on app-authored notices, so CLI and historical text stay verbatim. */
  message?: LocalizedMessage
  /** Account verification action supplied by Antigravity for this turn. */
  verificationUrl?: string
}

export interface QuestionOption {
  id: string
  label: string
  /** Selecting this option requires feedback in QuestionAnswer.otherText. */
  requiresText?: boolean
}

export interface QuestionPrompt {
  id: string
  prompt: string
  options: QuestionOption[]
  allowMultiple?: boolean
}

export interface QuestionAnswer {
  questionId: string
  selectedOptionIds: string[]
  otherText?: string
}

/** A blocking plan/agent question. The run waits until the user answers or skips. */
export interface QuestionItem {
  id: string
  kind: 'question'
  toolCallId: string
  /** App-authored questions whose presentation follows the application language. */
  purpose?: 'codex-plan-review'
  title?: string
  questions: QuestionPrompt[]
  status: 'pending' | 'answered' | 'skipped'
  answers?: QuestionAnswer[]
}

export type Item = UserItem | AssistantItem | ThinkingItem | ToolItem | ResultItem | NoticeItem | QuestionItem

export type McpTransport = 'stdio' | 'http' | 'sse'

export interface NamedValue {
  name: string
  value: string
}

/** One MCP server attached to agent sessions from Settings. */
export interface McpServerConfig {
  id: string
  name: string
  enabled: boolean
  transport: McpTransport
  command: string
  args: string[]
  env: NamedValue[]
  url: string
  headers: NamedValue[]
}

/** A user skill written to ~/.cursor/skills when enabled. */
export interface SkillConfig {
  id: string
  name: string
  description: string
  enabled: boolean
  /** Markdown body after the SKILL.md frontmatter. */
  body: string
}

/** Last explicitly selected options for one model, independent of other models and CLIs. */
export interface ModelPreference {
  context?: string
  effort?: string
  thinking: boolean
  fast: boolean
}

export interface Settings {
  /** Application language; System follows the OS or remote browser. */
  language: Language
  /** CLI used for new threads. Existing threads keep the CLI stored on them. */
  cliProvider: CliProvider
  agentPath: string
  /** Cursor user API key. Empty uses the CURSOR_API_KEY environment variable. */
  apiKey: string
  /** Codex executable. Empty auto-detects, then falls back to the adapter's bundled CLI. */
  codexPath: string
  /** Codex API key. Empty uses CODEX_API_KEY, then OPENAI_API_KEY, then ChatGPT login. */
  codexApiKey: string
  defaultModel: string
  /** Default model for new Codex threads. Empty uses the adapter's recommended model. */
  codexDefaultModel: string
  /** Cursor model group bases shown in the chat picker. Empty means show every Cursor model. */
  favoriteModels: string[]
  /** Codex model group bases shown in the chat picker. Empty means show every Codex model. */
  codexFavoriteModels: string[]
  /** Claude executable. Empty auto-detects, then falls back to the adapter's bundled CLI. */
  claudePath: string
  /** Anthropic API key. Empty uses ANTHROPIC_API_KEY, then the Claude login in ~/.claude. A key bills the API instead of a subscription. */
  claudeApiKey: string
  /** Default model for new Claude threads. Empty uses the adapter's current model. */
  claudeDefaultModel: string
  /** Claude model group bases shown in the chat picker. Empty means show every Claude model. */
  claudeFavoriteModels: string[]
  antigravityPath: string
  antigravityApiKey: string
  antigravityApiEndpoint: string
  antigravityDefaultModel: string
  antigravityFavoriteModels: string[]
  /** Model options indexed by CLI and model group base. */
  modelPreferences: Partial<Record<CliProvider, Record<string, ModelPreference>>>
  defaultMode: AgentMode
  force: boolean
  theme: 'system' | 'dark' | 'light'
  skin: SkinConfig
  skins: SkinConfig[]
  /** Installed font family name. Empty uses the system font stack. */
  fontFamily: string
  /** Application font size in pixels, from 10 to 24 in half-pixel increments. */
  fontSize: number
  sandbox: 'default' | 'enabled' | 'disabled'
  showArchived: boolean
  /** Send an OS notification when an agent run finishes. */
  notifyOnComplete: boolean
  mcpServers: McpServerConfig[]
  skills: SkillConfig[]
  /** Serve the UI on the LAN so a phone browser can control the app. */
  remoteEnabled: boolean
  remotePort: number
  /** Secret embedded in the remote link. Never sent to remote clients. */
  remoteToken: string
  /** Stable id in the public URL and the server socket name. Not a secret. */
  remoteClientId: string
  /** Grok Bot names added by hand. Merged with the Grok Bot app's cached roster. */
  grokbotBots: string[]
  /** Desktop widths of the resizable panels, in pixels. Missing panels use their default width. */
  panelWidths: Partial<PanelWidths>
  /** Ordered conversation-header actions. Custom commands are desktop-only. */
  threadToolbarButtons: ToolbarButton[]
  /** Expose the LAN server through an SSH reverse tunnel. */
  remotePublicEnabled: boolean
  /** SSH login on the public server. */
  remotePublicUser: string
  /** Public server hostname or IPv4 address, without a scheme or port. */
  remotePublicHost: string
  /** SSH daemon port used to establish the reverse tunnel. */
  remotePublicSshPort: number
  /** TCP port the shared public gateway listens on. */
  remotePublicPort: number
}

export type PublicLinkStatus = 'off' | 'connecting' | 'up' | 'error'

export interface RemoteInfo {
  enabled: boolean
  running: boolean
  port: number
  /** LAN links, plus the public link once the tunnel is up. Token included. */
  urls: string[]
  error?: string
  errorMessage?: LocalizedMessage
  publicStatus: PublicLinkStatus
  /** Set while the tunnel is up. Also present in `urls`. */
  publicUrl?: string
  publicError?: string
  publicErrorMessage?: LocalizedMessage
}

export interface AppState {
  /** Desktop OS locale shared with remote clients for the System preference. */
  systemLocale?: string
  projects: Project[]
  threads: ThreadMeta[]
  settings: Settings
  running: string[]
  /** Running conversations whose current turn launched a CLI process. Reused sessions are omitted. */
  starting?: string[]
  /** Running conversations with a live question or permission decision awaiting input. */
  waitingForInput?: string[]
  /** Follow-up messages waiting for the current turn, keyed by thread id. Threads with an empty queue are omitted. */
  queued?: Record<string, MessageQueue>
}

/**
 * How a send behaves while the conversation is active. `queue` waits for the current turn;
 * `now` stops the current turn and sends ahead of the queue. Idle conversations send right away.
 */
export type SendDelivery = 'queue' | 'now'

export interface SendRequest {
  threadId: string
  prompt: string
  attachmentIds?: string[]
  model: string
  mode: AgentMode
  force: boolean
  worktree?: boolean
  /** CLI chosen in the composer. When it differs from the thread, the next message starts a new session. */
  cli?: CliProvider
  delivery?: SendDelivery
}

export interface QueuedMessage {
  id: string
  prompt: string
  attachments: AttachmentRef[]
  model: string
  mode: AgentMode
  force: boolean
  cli?: CliProvider
  /** Sent as soon as the stopped turn ends, even though stopping pauses the rest of the queue. */
  immediate?: boolean
  createdAt: number
}

export interface MessageQueue {
  items: QueuedMessage[]
  /** Set after a stop, a failed turn, or a failed dispatch; the queue waits for the user. */
  paused?: boolean
  /** A Plan turn produced a plan; the queue resumes after the next Agent turn finishes normally. */
  waitingForPlan?: boolean
  error?: string
}

/** Options used to resume a session so its slash commands can be listed. */
export interface PrepareRequest {
  model: string
  mode: AgentMode
  force: boolean
}

export interface ModelInfo {
  id: string
  label: string
  /** Flat CLI slug when `id` is a parameterized variant such as `name[context=1m,effort=high]`. */
  legacySlug?: string
}

export interface CliSession {
  chatId: string
  cli: CliProvider
  title: string
  /** Marks a missing CLI title without guessing from the title text. */
  titleKind?: 'default' | 'untitled'
  cwd: string
  createdAt: number
  updatedAt: number
  imported: boolean
}

export interface CliInfo {
  found: boolean
  path?: string
  version?: string
  status?: string
  authStatus?: 'authenticated' | 'required' | 'api-key' | 'unknown'
  hasApiKey?: boolean
  source?: 'external' | 'managed'
  /** The adapter package is used rather than a CLI on PATH. */
  bundled?: boolean
}

export interface CliInstallStatus {
  source?: 'external' | 'managed'
  unavailable?: 'invalid-path' | 'platform'
  phase?: 'downloading' | 'verifying' | 'installing'
  received?: number
  total?: number
  error?: string
}

export interface GitDiff {
  isRepo: boolean
  branch?: string
  status: string
  diff: string
  error?: string
}

/** A bot from the Grok Bot desktop app's roster, or a name added by hand in Settings. */
export interface GrokBotInfo {
  /** Roster id, or `manual:<name>` for a name that only exists in Settings. */
  id: string
  name: string
  description: string
  color: string
  lastText: string
  lastActivityAt: number
  /** Added in Settings and missing from the Grok Bot app's cached roster. */
  manual?: boolean
}

export interface GrokBotList {
  bots: GrokBotInfo[]
  /** Why the list is empty: no Grok Bot app data, no cached roster, or an unreadable roster. */
  reason?: 'no-app' | 'no-roster' | 'unreadable'
  /** False when neither Settings nor CURSOR_API_KEY provides a Cursor API key. */
  hasApiKey?: boolean
}

/**
 * A file the bot delivered. The public API omits files; they come from the Grok Bot
 * desktop app's undocumented local cache on the desktop host.
 */
export interface GrokBotAttachment {
  /** SHA-256 of the bytes, taken from the content-addressed file name. Empty when unknown. */
  sha256: string
  name: string
  mimeType: string
  /** Images (including SVG) are previewed through `<img>`. */
  kind: 'image' | 'file'
  alt?: string
  width?: number
  height?: number
  /** The bytes were found in the Grok Bot app's attachment cache. */
  available: boolean
  size?: number
}

export interface GrokBotMessage {
  seq: string
  updatedSeq: string
  role: 'user' | 'bot'
  /** Empty for deliveries without text, such as files. */
  text: string
  createdAtMs: number
  /** Set once the local cache had this entry; an empty list means it carried no files. */
  attachments?: GrokBotAttachment[]
  /** Message type from the local cache when the delivery is neither text nor a file (for example `widget`). */
  localType?: string
}

export interface GrokBotTurn {
  idle: boolean
  inFlight: boolean
  queued: number
}

export interface GrokBotHistory {
  messages: GrokBotMessage[]
  cursor: string
  turn: GrokBotTurn
  /** API session the messages belong to. A different id means another bot or account behind the name. */
  sessionId?: string
  /** The saved cursor could not be continued; `messages` is the full transcript and replaces the cached one. */
  reset?: boolean
}

/** Messages saved on the desktop host from an earlier visit; continue with a poll from `cursor`. */
export interface GrokBotCachedChat extends GrokBotHistory {
  /** Older messages were dropped to bound the cache; load the full history to show them. */
  truncated?: boolean
}

/** Messages added or updated after the cursor. */
export type GrokBotPoll = GrokBotHistory

export interface AppCliPathStatus {
  commands: string[]
  supported: boolean
  state: 'installed' | 'not-installed' | 'stale' | 'unsupported'
  targetPath?: string
  sourcePath?: string
  inPath: boolean
  isPortable?: boolean
  pathSnippet?: string
  error?: string
}

export type AgentEvent =
  | { type: 'items'; threadId: string; items: Item[] }
  | { type: 'running'; threadId: string; running: boolean }
  | { type: 'commands'; threadId: string; commands: SlashCommand[] }

export const DEFAULT_SETTINGS: Settings = {
  language: 'system',
  cliProvider: 'cursor',
  agentPath: '',
  apiKey: '',
  codexPath: '',
  codexApiKey: '',
  claudePath: '',
  claudeApiKey: '',
  defaultModel: 'auto',
  codexDefaultModel: '',
  claudeDefaultModel: '',
  favoriteModels: [],
  codexFavoriteModels: [],
  claudeFavoriteModels: [],
  antigravityPath: '',
  antigravityApiKey: '',
  antigravityApiEndpoint: '',
  antigravityDefaultModel: '',
  antigravityFavoriteModels: [],
  modelPreferences: {},
  defaultMode: 'agent',
  force: false,
  theme: 'system',
  skin: DEFAULT_SKIN,
  skins: [],
  fontFamily: '',
  fontSize: DEFAULT_FONT_SIZE,
  sandbox: 'default',
  showArchived: false,
  notifyOnComplete: true,
  mcpServers: [],
  skills: [],
  remoteEnabled: false,
  remotePort: 8765,
  remoteToken: '',
  remoteClientId: '',
  grokbotBots: [],
  panelWidths: {},
  threadToolbarButtons: DEFAULT_THREAD_TOOLBAR_BUTTONS.map((button) => ({ ...button })),
  remotePublicEnabled: false,
  remotePublicUser: 'root',
  remotePublicHost: '43.167.166.239',
  remotePublicSshPort: 22,
  remotePublicPort: 8765
}
