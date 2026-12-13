import { Capacitor, registerPlugin, type Plugin, type PluginListenerHandle } from '@capacitor/core'
import type {
  ChatEvent,
  ChatRecord,
  ChatRequest,
  ChatSummary,
  DesktopBridge,
  GitHubDeviceLogin,
  LoadedModelState,
  LocalModel,
  ModelSelection,
  OllamaModelInfo,
  OllamaNetworkAddress,
  SavedDirectory,
} from './modelLibrary'

interface AiyaAndroidPlugin extends Plugin {
  fetchCatalog(options: { url: string }): Promise<{ data: unknown }>
  getModelFolders(): Promise<{ directories: SavedDirectory[] }>
  chooseModelFolder(): Promise<{ directory: SavedDirectory | null }>
  removeModelFolder(options: { id: string }): Promise<void>
  scanModelFolder(options: { id: string; maxDepth: number }): Promise<{ models: LocalModel[] }>
  listOllamaModels(options: { url: string }): Promise<{ models: OllamaModelInfo[] }>
  getNetworkAddresses(): Promise<{ addresses: OllamaNetworkAddress[] }>
  loadModel(options: { selection: ModelSelection; chatId: string }): Promise<LoadedModelState>
  unloadModel(): Promise<void>
  getChatMessages(options: { chatId: string }): Promise<{ messages: ChatRecord['messages'] }>
  deleteChatMessages(options: { chatId: string }): Promise<void>
  truncateChat(options: { chatId: string; messageId: string }): Promise<{ messages: ChatRecord['messages'] }>
  updateChatMessage(options: {
    chatId: string
    messageId: string
    content: string
  }): Promise<{ messages: ChatRecord['messages'] }>
  saveExport(options: {
    fileName: string
    mimeType: string
    contentBase64: string
  }): Promise<{ saved: boolean }>
  sendChatMessage(options: {
    request: ChatRequest
  }): Promise<void>
  stopChat(options: { requestId: string }): Promise<void>
}

const androidPlugin = registerPlugin<AiyaAndroidPlugin>('AiyaAndroid')
const androidChatsStorageKey = 'aiya.chat-history.v1'

function isModelSelection(value: unknown): value is ModelSelection {
  if (typeof value !== 'object' || value === null) return false
  const selection = value as Record<string, unknown>
  if (selection.source === 'gguf') {
    return ['id', 'directoryId', 'name', 'relativePath'].every((key) => (
      typeof selection[key] === 'string'
    ))
  }
  return selection.source === 'ollama'
    && ['id', 'name', 'modelName', 'serverId', 'serverUrl'].every((key) => (
      typeof selection[key] === 'string'
    ))
}

function isChatSummary(value: unknown): value is ChatSummary {
  if (typeof value !== 'object' || value === null) return false
  const chat = value as Record<string, unknown>
  return typeof chat.id === 'string'
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(chat.id)
    && typeof chat.title === 'string'
    && chat.title.length > 0
    && chat.title.length <= 80
    && isModelSelection(chat.modelSelection)
    && typeof chat.modelId === 'string'
    && typeof chat.modelName === 'string'
    && (chat.source === 'gguf' || chat.source === 'ollama')
    && typeof chat.createdAt === 'number'
    && Number.isFinite(chat.createdAt)
    && typeof chat.updatedAt === 'number'
    && Number.isFinite(chat.updatedAt)
    && typeof chat.messageCount === 'number'
    && Number.isSafeInteger(chat.messageCount)
    && chat.messageCount >= 0
}

function readAndroidChats(): ChatSummary[] {
  const saved = window.localStorage.getItem(androidChatsStorageKey)
  if (saved === null) return []
  const parsed: unknown = JSON.parse(saved)
  if (
    !Array.isArray(parsed)
    || !parsed.every(isChatSummary)
  ) {
    throw new Error('Saved chat history is invalid. It was not changed.')
  }
  return parsed.filter(isChatSummary)
}

function writeAndroidChats(chats: ChatSummary[]) {
  window.localStorage.setItem(androidChatsStorageKey, JSON.stringify(chats))
}

function getAndroidChat(chats: ChatSummary[], chatId: string) {
  const chat = chats.find((item) => item.id === chatId)
  if (!chat) throw new Error('That chat no longer exists.')
  return chat
}

function touchAndroidChat(chatId: string, prompt: string) {
  const chats = readAndroidChats()
  getAndroidChat(chats, chatId)
  const title = prompt.trim().replace(/\s+/g, ' ')
  writeAndroidChats(chats.map((item) => item.id === chatId
    ? {
      ...item,
      title: item.title === 'New chat' && title
        ? title.length > 60 ? `${title.slice(0, 57).trimEnd()}...` : title
        : item.title,
      messageCount: item.messageCount + 2,
      updatedAt: Date.now(),
    }
    : item))
}

export function installAndroidBridge() {
  if (Capacitor.getPlatform() !== 'android') return

  const listeners = new Set<(event: ChatEvent) => void>()
  let pluginListener: PluginListenerHandle | undefined
  let bridgeActive = true

  function reportBridgeError(error: unknown) {
    const message = error instanceof Error ? error.message : 'The Android model bridge reported an error.'
    window.dispatchEvent(new CustomEvent('aiya:bridge-error', { detail: message }))
  }

  function publish(event: ChatEvent) {
    for (const listener of listeners) listener(event)
  }

  void androidPlugin.addListener('chatEvent', publish).then(async (handle) => {
    if (!bridgeActive) {
      await handle.remove()
      return
    }
    pluginListener = handle
  }).catch(reportBridgeError)

  async function deleteAndroidChat(chatId: string) {
    const chats = readAndroidChats()
    getAndroidChat(chats, chatId)
    await androidPlugin.deleteChatMessages({ chatId })
    writeAndroidChats(chats.filter((item) => item.id !== chatId))
  }

  const bridge: DesktopBridge = {
    getModelFolders: async () => (await androidPlugin.getModelFolders()).directories,
    chooseModelFolder: async () => (await androidPlugin.chooseModelFolder()).directory,
    removeModelFolder: async (id) => androidPlugin.removeModelFolder({ id }),
    scanModelFolder: async (id, maxDepth) => (
      await androidPlugin.scanModelFolder({ id, maxDepth })
    ).models,
    fetchCatalog: async (url) => (await androidPlugin.fetchCatalog({ url })).data,
    listOllamaModels: async (url) => (await androidPlugin.listOllamaModels({ url })).models,
    getNetworkAddresses: async () => (await androidPlugin.getNetworkAddresses()).addresses,
    listComputerWindows: async () => {
      throw new Error('Application control is currently available in the Windows desktop app only.')
    },
    getComputerPermissions: async () => {
      throw new Error('Saved app permissions are available in the Windows desktop app only.')
    },
    revokeComputerPermission: async () => {
      throw new Error('Saved app permissions can be revoked in the Windows desktop app only.')
    },
    startGitHubDeviceLogin: async (): Promise<GitHubDeviceLogin> => {
      throw new Error('GitHub account linking is currently available in the Windows desktop app only.')
    },
    pollGitHubDeviceLogin: async () => {
      throw new Error('GitHub account linking is currently available in the Windows desktop app only.')
    },
    cancelGitHubDeviceLogin: async () => {
      throw new Error('GitHub account linking is currently available in the Windows desktop app only.')
    },
    getGitHubConnection: async () => ({ connected: false, profile: null }),
    listGitHubPublicRepositories: async () => {
      throw new Error('GitHub repositories are available in the Windows desktop app only.')
    },
    cloneGitHubPublicRepository: async () => {
      throw new Error('GitHub repository cloning is available in the Windows desktop app only.')
    },
    disconnectGitHub: async () => {
      throw new Error('GitHub account linking is currently available in the Windows desktop app only.')
    },
    openGitHubSignup: async () => {
      throw new Error('GitHub sign-up is available in the Windows desktop app only.')
    },
    openGitHubDeveloperSettings: async () => {
      throw new Error('GitHub OAuth app setup is available in the Windows desktop app only.')
    },
    getVisualStudioCodeStatus: async () => null,
    openProjectInVisualStudioCode: async () => {
      throw new Error('Visual Studio Code integration is available in the Windows desktop app only.')
    },
    listChats: async () => readAndroidChats().sort((left, right) => right.updatedAt - left.updatedAt),
    getChat: async (chatId) => {
      const summary = getAndroidChat(readAndroidChats(), chatId)
      const { messages } = await androidPlugin.getChatMessages({ chatId })
      return { ...summary, messages, chatHistory: null }
    },
    createChat: async (selection) => {
      const chats = readAndroidChats()
      const now = Date.now()
      const chat: ChatSummary = {
        id: crypto.randomUUID(),
        title: 'New chat',
        modelSelection: selection,
        modelId: selection.id,
        modelName: selection.name,
        source: selection.source,
        createdAt: now,
        updatedAt: now,
        messageCount: 0,
      }
      writeAndroidChats([chat, ...chats])
      return chat
    },
    renameChat: async (chatId, title) => {
      const normalizedTitle = title.trim()
      if (normalizedTitle.length === 0 || normalizedTitle.length > 80) {
        throw new Error('Chat titles must be between 1 and 80 characters.')
      }
      const chats = readAndroidChats()
      const chat = getAndroidChat(chats, chatId)
      const renamed = { ...chat, title: normalizedTitle, updatedAt: Date.now() }
      writeAndroidChats(chats.map((item) => item.id === chatId ? renamed : item))
      return renamed
    },
    deleteChat: deleteAndroidChat,
    truncateChat: async (chatId, messageId) => {
      const chats = readAndroidChats()
      const summary = getAndroidChat(chats, chatId)
      const { messages } = await androidPlugin.truncateChat({ chatId, messageId })
      const updated = { ...summary, messageCount: messages.length, updatedAt: Date.now() }
      writeAndroidChats(chats.map((item) => item.id === chatId ? updated : item))
      return { ...updated, messages, chatHistory: null }
    },
    updateChatMessage: async (chatId, messageId, content) => {
      const chats = readAndroidChats()
      const summary = getAndroidChat(chats, chatId)
      const { messages } = await androidPlugin.updateChatMessage({ chatId, messageId, content })
      const updated = { ...summary, updatedAt: Date.now() }
      writeAndroidChats(chats.map((item) => item.id === chatId ? updated : item))
      return { ...updated, messages, chatHistory: null }
    },
    saveExport: async (options) => (await androidPlugin.saveExport(options)).saved,
    loadModel: (selection, chatId) => {
      if (!chatId) return Promise.reject(new Error('Select a chat before loading a model.'))
      return androidPlugin.loadModel({ selection, chatId })
    },
    unloadModel: () => androidPlugin.unloadModel(),
    clearChat: deleteAndroidChat,
    sendChatMessage: (request) => {
      try {
        touchAndroidChat(request.chatId, request.prompt)
      } catch (error) {
        publish({
          type: 'error',
          requestId: request.requestId,
          message: error instanceof Error ? error.message : 'The chat history could not be updated.',
        })
        return
      }
      void androidPlugin.sendChatMessage({ request }).catch((error: unknown) => {
        publish({
          type: 'error',
          requestId: request.requestId,
          message: error instanceof Error ? error.message : 'The chat request could not be started.',
        })
      })
    },
    stopChat: (requestId) => {
      void androidPlugin.stopChat({ requestId }).catch((error: unknown) => {
        publish({
          type: 'error',
          requestId,
          message: error instanceof Error ? error.message : 'The chat request could not be stopped.',
        })
      })
    },
    onChatEvent: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }

  window.aiyaDesktop = bridge

  return () => {
    bridgeActive = false
    listeners.clear()
    if (pluginListener) void pluginListener.remove().catch(reportBridgeError)
    if (window.aiyaDesktop === bridge) delete window.aiyaDesktop
  }
}
