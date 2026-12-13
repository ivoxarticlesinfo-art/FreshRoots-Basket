const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('aiyaDesktop', Object.freeze({
  getModelFolders: () => ipcRenderer.invoke('model-folders:list'),
  chooseModelFolder: () => ipcRenderer.invoke('model-folders:choose'),
  removeModelFolder: (id) => ipcRenderer.invoke('model-folders:remove', id),
  scanModelFolder: (id, maxDepth) => ipcRenderer.invoke('model-folders:scan', id, maxDepth),
  fetchCatalog: (url) => ipcRenderer.invoke('catalog:fetch', url),
  listOllamaModels: (url) => ipcRenderer.invoke('ollama:list-models', url),
  getNetworkAddresses: () => ipcRenderer.invoke('network:list-addresses'),
  listComputerWindows: () => ipcRenderer.invoke('computer:list-windows'),
  getComputerPermissions: () => ipcRenderer.invoke('computer:list-permissions'),
  revokeComputerPermission: (executablePath) => ipcRenderer.invoke('computer:revoke-permission', executablePath),
  startGitHubDeviceLogin: (clientId) => ipcRenderer.invoke('github:start-device-login', clientId),
  pollGitHubDeviceLogin: (clientId) => ipcRenderer.invoke('github:poll-device-login', clientId),
  cancelGitHubDeviceLogin: () => ipcRenderer.invoke('github:cancel-device-login'),
  getGitHubConnection: () => ipcRenderer.invoke('github:get-connection'),
  listGitHubPublicRepositories: () => ipcRenderer.invoke('github:list-public-repositories'),
  cloneGitHubPublicRepository: (repository) => ipcRenderer.invoke('github:clone-public-repository', repository),
  disconnectGitHub: () => ipcRenderer.invoke('github:disconnect'),
  openGitHubSignup: () => ipcRenderer.invoke('github:open-signup'),
  openGitHubDeveloperSettings: () => ipcRenderer.invoke('github:open-developer-settings'),
  getVisualStudioCodeStatus: () => ipcRenderer.invoke('vscode:get-status'),
  openProjectInVisualStudioCode: (projectPath) => ipcRenderer.invoke('vscode:open-project', projectPath),
  listChats: () => ipcRenderer.invoke('chats:list'),
  getChat: (chatId) => ipcRenderer.invoke('chats:get', chatId),
  createChat: (selection) => ipcRenderer.invoke('chats:create', selection),
  renameChat: (chatId, title) => ipcRenderer.invoke('chats:rename', chatId, title),
  deleteChat: (chatId) => ipcRenderer.invoke('chats:delete', chatId),
  truncateChat: (chatId, messageId) => ipcRenderer.invoke('chats:truncate', chatId, messageId),
  updateChatMessage: (chatId, messageId, content) => ipcRenderer.invoke('chats:update-message', chatId, messageId, content),
  saveExport: (options) => ipcRenderer.invoke('exports:save', options),
  loadModel: (selection, chatId) => ipcRenderer.invoke('inference:load-model', selection, chatId),
  unloadModel: () => ipcRenderer.invoke('inference:unload-model'),
  clearChat: (chatId) => ipcRenderer.invoke('chats:delete', chatId),
  sendChatMessage: (request) => ipcRenderer.send('chat:send', request),
  stopChat: (requestId) => ipcRenderer.send('chat:stop', requestId),
  onChatEvent: (listener) => {
    const handler = (_event, message) => listener(message)
    ipcRenderer.on('chat:event', handler)
    return () => ipcRenderer.removeListener('chat:event', handler)
  },
  onModelLoadProgress: (listener) => {
    const handler = (_event, progress) => listener(progress)
    ipcRenderer.on('model:load-progress', handler)
    return () => ipcRenderer.removeListener('model:load-progress', handler)
  },
}))
