const databaseName = 'aiya-model-library'
const objectStoreName = 'model-folders'

export type ModelDirectoryHandle = FileSystemDirectoryHandle & {
  queryPermission: (options: { mode: 'read' }) => Promise<PermissionState>
  requestPermission: (options: { mode: 'read' }) => Promise<PermissionState>
}

export interface SavedDirectory {
  id: string
  name: string
  handle?: ModelDirectoryHandle
  addedAt: number
}

export interface LocalModel {
  id: string
  directoryId: string
  directoryName: string
  name: string
  relativePath: string
  size: number
  lastModified: number
}

export interface OllamaServer {
  id: string
  name: string
  url: string
}

export interface OllamaNetworkAddress {
  interfaceName: string
  address: string
}

export interface ComputerWindow {
  id: number
  title: string
  executableName: string
  executablePath: string
  processId: number
  bounds: { x: number; y: number; width: number; height: number }
}

export interface ComputerPermission {
  executablePath: string
  executableName: string
  allowedAt: number
}

export interface GitHubProfile {
  id: number
  login: string
  name: string
  avatarUrl: string
  profileUrl: string
}

export interface GitHubRepository {
  id: number
  fullName: string
  description: string
  url: string
  cloneUrl: string
  defaultBranch: string
  pushedAt: string
  language: string
  stars: number
}

export interface GitHubDeviceLogin {
  userCode: string
  verificationUri: string
  expiresIn: number
  interval: number
}

export interface OllamaModelInfo {
  name: string
  size: number
  format: string
  family: string
  parameterSize: string
  quantizationLevel: string
}

export interface OllamaModel extends OllamaModelInfo {
  source: 'ollama'
  id: string
  modelName: string
  serverId: string
  serverName: string
  serverUrl: string
}

export type ChatModelOption = (LocalModel & { source: 'gguf' }) | OllamaModel

export type ChatAttachmentKind = 'document' | 'image' | 'audio' | 'video' | 'unsupported'

export interface ChatAttachmentSummary {
  name: string
  type: string
  size: number
  kind: ChatAttachmentKind
  transcript?: string
  note?: string
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  createdAt: number
  context?: string
  attachments?: ChatAttachmentSummary[]
}

export interface ChatSummary {
  id: string
  title: string
  modelSelection: ModelSelection
  modelId: string
  modelName: string
  source: 'gguf' | 'ollama'
  createdAt: number
  updatedAt: number
  messageCount: number
}

export interface ChatRecord extends ChatSummary {
  messages: ChatMessage[]
  chatHistory: unknown[] | null
}

export interface ChatSettings {
  temperature: number
  maxTokens: number
}

export interface ChatRequest extends ChatSettings {
  requestId: string
  chatId: string
  modelId: string
  prompt: string
  context?: string
  images?: string[]
  attachments?: ChatAttachmentSummary[]
  computerWindowId?: number
}

export interface ModelLoadProgress {
  modelId: string
  progress: number
}

export type ModelSelection =
  | ({ source: 'gguf' } & Pick<LocalModel, 'id' | 'directoryId' | 'name' | 'relativePath'>)
  | Pick<OllamaModel, 'source' | 'id' | 'name' | 'modelName' | 'serverId' | 'serverUrl'>

export interface LoadedModelState {
  source: 'gguf' | 'ollama'
  modelId: string
  chatId: string
  name: string
  contextSize: number
  loadStrategy?: 'on-demand'
  messages: ChatMessage[]
}

export type ChatEvent =
  | { type: 'token'; requestId: string; text: string }
  | { type: 'done'; requestId: string; warning?: string }
  | { type: 'stopped'; requestId: string; warning?: string }
  | { type: 'error'; requestId: string; message: string }

export interface DesktopBridge {
  getModelFolders: () => Promise<SavedDirectory[]>
  chooseModelFolder: () => Promise<SavedDirectory | null>
  removeModelFolder: (id: string) => Promise<void>
  scanModelFolder: (id: string, maxDepth: number) => Promise<LocalModel[]>
  fetchCatalog: (url: string) => Promise<unknown>
  listOllamaModels: (url: string) => Promise<OllamaModelInfo[]>
  getNetworkAddresses: () => Promise<OllamaNetworkAddress[]>
  listComputerWindows: () => Promise<ComputerWindow[]>
  getComputerPermissions: () => Promise<ComputerPermission[]>
  revokeComputerPermission: (executablePath: string) => Promise<void>
  startGitHubDeviceLogin: (clientId: string) => Promise<GitHubDeviceLogin>
  pollGitHubDeviceLogin: (clientId: string) => Promise<
    | { status: 'pending'; interval: number }
    | { status: 'expired' }
    | { status: 'denied' }
    | { status: 'authorized'; profile: GitHubProfile }
  >
  cancelGitHubDeviceLogin: () => Promise<void>
  getGitHubConnection: () => Promise<{ connected: boolean; profile: GitHubProfile | null }>
  listGitHubPublicRepositories: () => Promise<GitHubRepository[]>
  cloneGitHubPublicRepository: (repository: Pick<GitHubRepository, 'fullName' | 'cloneUrl'>) => Promise<
    { repositoryPath: string; repositoryName: string } | null
  >
  disconnectGitHub: () => Promise<void>
  openGitHubSignup: () => Promise<void>
  openGitHubDeveloperSettings: () => Promise<void>
  getVisualStudioCodeStatus: () => Promise<{ name: string; executablePath: string } | null>
  openProjectInVisualStudioCode: (projectPath?: string) => Promise<{ projectPath: string; editorName: string } | null>
  listChats: () => Promise<ChatSummary[]>
  getChat: (chatId: string) => Promise<ChatRecord>
  createChat: (selection: ModelSelection) => Promise<ChatSummary>
  renameChat: (chatId: string, title: string) => Promise<ChatSummary>
  deleteChat: (chatId: string) => Promise<void>
  truncateChat: (chatId: string, messageId: string) => Promise<ChatRecord>
  updateChatMessage: (chatId: string, messageId: string, content: string) => Promise<ChatRecord>
  saveExport: (options: { fileName: string; mimeType: string; contentBase64: string }) => Promise<boolean>
  loadModel: (selection: ModelSelection, chatId?: string) => Promise<LoadedModelState>
  unloadModel: () => Promise<void>
  clearChat: (chatId: string) => Promise<void>
  sendChatMessage: (request: ChatRequest) => void
  stopChat: (requestId: string) => void
  onChatEvent: (listener: (event: ChatEvent) => void) => () => void
  onModelLoadProgress?: (listener: (progress: ModelLoadProgress) => void) => () => void
}

export function normalizeOllamaBaseUrl(value: string): string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > 2048) {
    throw new Error('Enter an Ollama server address.')
  }

  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    throw new Error('Enter a complete server address such as http://127.0.0.1:11434.')
  }

  if (
    (url.protocol !== 'http:' && url.protocol !== 'https:')
    || !url.hostname
    || url.username
    || url.password
    || (url.pathname !== '' && url.pathname !== '/')
    || url.search
    || url.hash
  ) {
    throw new Error('Use an HTTP or HTTPS Ollama server address without a path, query, or credentials.')
  }

  return url.origin
}

declare global {
  interface Window {
    aiyaDesktop?: DesktopBridge
  }
}

function isDirectoryHandle(handle: FileSystemHandle): handle is ModelDirectoryHandle {
  return handle.kind === 'directory'
    && 'queryPermission' in handle
    && typeof handle.queryPermission === 'function'
    && 'requestPermission' in handle
    && typeof handle.requestPermission === 'function'
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1)
    request.onupgradeneeded = () => {
      const database = request.result
      if (!database.objectStoreNames.contains(objectStoreName)) {
        database.createObjectStore(objectStoreName, { keyPath: 'id' })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('The local model library could not be opened.'))
  })
}

async function withObjectStore<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(objectStoreName, mode)
    const request = action(transaction.objectStore(objectStoreName))
    request.onerror = () => reject(request.error ?? new Error('The local model library could not be updated.'))
    transaction.onabort = () => reject(transaction.error ?? new Error('The local model library transaction was aborted.'))
    transaction.oncomplete = () => {
      database.close()
      resolve(request.result)
    }
    transaction.onerror = () => reject(transaction.error ?? new Error('The local model library transaction failed.'))
  })
}

export async function getSavedDirectories(): Promise<SavedDirectory[]> {
  if (window.aiyaDesktop) return window.aiyaDesktop.getModelFolders()
  return withObjectStore('readonly', (store) => store.getAll())
}

export async function chooseDirectory(): Promise<SavedDirectory | null> {
  if (window.aiyaDesktop) return window.aiyaDesktop.chooseModelFolder()

  const pickerWindow = window as Window & {
    showDirectoryPicker?: (options: { mode: 'read' }) => Promise<ModelDirectoryHandle>
  }
  if (!pickerWindow.showDirectoryPicker) {
    throw new Error('Folder access is not available in this browser. Open AIYA on a supported device to select a model folder.')
  }

  const handle = await pickerWindow.showDirectoryPicker({ mode: 'read' })
  return saveDirectory(handle)
}

export async function saveDirectory(handle: ModelDirectoryHandle): Promise<SavedDirectory> {
  const directory: SavedDirectory = {
    id: crypto.randomUUID(),
    name: handle.name,
    handle,
    addedAt: Date.now(),
  }
  await withObjectStore('readwrite', (store) => store.add(directory))
  return directory
}

export async function removeSavedDirectory(id: string): Promise<void> {
  if (window.aiyaDesktop) return window.aiyaDesktop.removeModelFolder(id)
  await withObjectStore('readwrite', (store) => store.delete(id))
}

export async function scanDirectory(
  directory: SavedDirectory,
  maxDepth: number,
): Promise<LocalModel[]> {
  if (window.aiyaDesktop) return window.aiyaDesktop.scanModelFolder(directory.id, maxDepth)
  if (!directory.handle) throw new Error(`Folder access for "${directory.name}" is unavailable.`)

  const models: LocalModel[] = []

  async function walk(folder: ModelDirectoryHandle, relativePath: string, depth: number) {
    for await (const entry of folder.values()) {
      if (entry.kind === 'file' && entry.name.toLowerCase().endsWith('.gguf')) {
        const file = await entry.getFile()
        const path = relativePath ? `${relativePath}/${entry.name}` : entry.name
        models.push({
          id: `${directory.id}:${path}`,
          directoryId: directory.id,
          directoryName: directory.name,
          name: entry.name,
          relativePath,
          size: file.size,
          lastModified: file.lastModified,
        })
      } else if (entry.kind === 'directory' && depth < maxDepth && !entry.name.startsWith('.')) {
        if (!isDirectoryHandle(entry)) {
          throw new Error(`Folder access is unavailable for "${entry.name}".`)
        }
        const path = relativePath ? `${relativePath}/${entry.name}` : entry.name
        await walk(entry, path, depth + 1)
      }
    }
  }

  await walk(directory.handle, '', 0)
  return models
}
