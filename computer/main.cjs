const { app, BrowserWindow, dialog, ipcMain, net, safeStorage, session, shell } = require('electron')
const { createHash, randomUUID } = require('node:crypto')
const { spawn } = require('node:child_process')
const { isIP } = require('node:net')
const fs = require('node:fs/promises')
const path = require('node:path')
const { createOllamaClient, normalizeBaseUrl } = require('./ollamaClient.cjs')
const { getNetworkAddresses } = require('./networkInfo.cjs')
const { scanModelDirectory } = require('./modelScanner.cjs')
const { getGgufLoadError } = require('./ggufCompatibility.cjs')
const { createGitHubClient, getPublicCloneUrl, validateClientId } = require('./githubClient.cjs')
const { findVisualStudioCode } = require('./codeEditor.cjs')
const { createChatStore } = require('./chatStore.cjs')

const registryName = 'model-folders.json'
const computerPermissionsName = 'computer-control-permissions.json'
const githubTokenName = 'github-token.enc'
let mainWindow
let llamaModulePromise
let llamaRuntimePromise
let activeModel
let activeGeneration
let isLoadingModel = false
let isShuttingDown = false
let chatStore
const ollamaClient = createOllamaClient((url, options) => net.fetch(url, options))
const githubClient = createGitHubClient((url, options) => net.fetch(url, options))
const lazyLoadThreshold = 4 * 1024 ** 3
let automationProcess
let automationBuffer = ''
let automationRequestId = 0
const automationRequests = new Map()
let pendingGitHubLogin
const blockedControlExecutables = new Set([
  'cmd.exe',
  'powershell.exe',
  'pwsh.exe',
  'windowsterminal.exe',
  'conhost.exe',
  'wsl.exe',
  'bash.exe',
  'sh.exe',
  'zsh.exe',
  'mintty.exe',
  'wscript.exe',
  'cscript.exe',
  'mshta.exe',
  'python.exe',
  'pythonw.exe',
  'node.exe',
  'nodew.exe',
  'ruby.exe',
  'php.exe',
])

function computerPermissionsPath() {
  return path.join(app.getPath('userData'), computerPermissionsName)
}

function githubTokenPath() {
  return path.join(app.getPath('userData'), githubTokenName)
}

async function saveGitHubToken(token) {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Secure token storage is unavailable on this Windows account. AIYA did not save your GitHub token.')
  }
  await fs.mkdir(app.getPath('userData'), { recursive: true })
  await fs.writeFile(githubTokenPath(), safeStorage.encryptString(token))
}

async function readGitHubToken() {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Secure token storage is unavailable on this Windows account.')
  }
  let encrypted
  try {
    encrypted = await fs.readFile(githubTokenPath())
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return null
    throw error
  }
  return safeStorage.decryptString(encrypted)
}

async function beginGitHubDeviceLogin(clientIdValue) {
  if (process.platform !== 'win32') throw new Error('GitHub account linking is currently available in the Windows desktop app.')
  const clientId = validateClientId(clientIdValue)
  const flow = await githubClient.startDeviceFlow(clientId)
  pendingGitHubLogin = {
    clientId,
    deviceCode: flow.deviceCode,
    expiresAt: Date.now() + flow.expiresIn * 1000,
    interval: flow.interval,
  }
  await shell.openExternal(flow.verificationUri)
  return {
    userCode: flow.userCode,
    verificationUri: flow.verificationUri,
    expiresIn: flow.expiresIn,
    interval: flow.interval,
  }
}

async function pollGitHubDeviceLogin(clientIdValue) {
  const clientId = validateClientId(clientIdValue)
  if (!pendingGitHubLogin || pendingGitHubLogin.clientId !== clientId) {
    throw new Error('Start a new GitHub sign-in before checking authorization.')
  }
  if (Date.now() >= pendingGitHubLogin.expiresAt) {
    pendingGitHubLogin = undefined
    return { status: 'expired' }
  }
  const result = await githubClient.pollDeviceFlow(clientId, pendingGitHubLogin.deviceCode)
  if (result.status === 'pending') {
    if (result.interval) pendingGitHubLogin.interval = result.interval
    return { status: 'pending', interval: pendingGitHubLogin.interval }
  }
  pendingGitHubLogin = undefined
  if (result.status !== 'authorized') return { status: result.status }
  const profile = await githubClient.getUser(result.token)
  await saveGitHubToken(result.token)
  return { status: 'authorized', profile }
}

async function getGitHubConnection() {
  const token = await readGitHubToken()
  if (!token) return { connected: false, profile: null }
  return { connected: true, profile: await githubClient.getUser(token) }
}

async function listGitHubPublicRepositories() {
  const token = await readGitHubToken()
  if (!token) throw new Error('Connect your GitHub account before loading repositories.')
  return githubClient.listPublicRepositories(token)
}

async function disconnectGitHub() {
  pendingGitHubLogin = undefined
  await fs.rm(githubTokenPath(), { force: true })
}

async function cloneGitHubPublicRepository(selection) {
  if (!await readGitHubToken()) {
    throw new Error('Connect your GitHub account before cloning a repository.')
  }
  const cloneUrl = getPublicCloneUrl(selection)

  const parentResult = await dialog.showOpenDialog(mainWindow, {
    title: 'Choose where to clone this public GitHub repository',
    properties: ['openDirectory'],
  })
  if (parentResult.canceled || parentResult.filePaths.length === 0) return null
  const parentPath = path.resolve(parentResult.filePaths[0])
  const repositoryName = selection.fullName.split('/')[1]
  const destinationPath = path.resolve(parentPath, repositoryName)
  const relativePath = path.relative(parentPath, destinationPath)
  if (relativePath !== repositoryName || relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
    throw new Error('The selected clone destination is not safe.')
  }
  let destinationExists = false
  try {
    await fs.access(destinationPath)
    destinationExists = true
  } catch (error) {
    if (!(error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT')) throw error
  }
  if (destinationExists) {
    throw new Error(`The destination "${destinationPath}" already exists. Choose another parent folder.`)
  }

  const confirmation = await dialog.showMessageBox(mainWindow, {
    type: 'question',
    title: 'Clone public repository?',
    message: `Clone ${selection.fullName} into this folder?`,
    detail: `${destinationPath}\nOnly public source files will be downloaded. AIYA will not push changes or use account credentials for the clone.`,
    buttons: ['Clone repository', 'Cancel'],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  })
  if (confirmation.response !== 0) return null

  const child = spawn('git', ['clone', '--', cloneUrl, destinationPath], {
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'Never' },
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'pipe'],
  })
  let stderr = ''
  child.stderr.setEncoding('utf8').on('data', (chunk) => {
    stderr = `${stderr}${chunk}`.slice(-6000)
  })
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error('Git clone exceeded five minutes and was stopped.'))
    }, 300000)
    child.once('error', (error) => {
      clearTimeout(timer)
      reject(new Error(`Git could not be started. Install Git for Windows and try again. ${error.message}`))
    })
    child.once('close', (code) => {
      clearTimeout(timer)
      if (code === 0) resolve()
      else reject(new Error(`Git clone failed${stderr.trim() ? `: ${stderr.trim().slice(-1500)}` : ` with exit code ${code ?? 'unknown'}`}`))
    })
  })
  return { repositoryPath: destinationPath, repositoryName: selection.fullName }
}

async function openProjectInVisualStudioCode(requestedPath) {
  if (process.platform !== 'win32') throw new Error('Visual Studio Code integration is currently available on Windows only.')
  const editor = findVisualStudioCode()
  if (!editor) throw new Error('Visual Studio Code is not installed in a standard Windows location.')
  let projectPath
  if (requestedPath === undefined) {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose a project folder to open in Visual Studio Code',
      properties: ['openDirectory'],
    })
    if (result.canceled || result.filePaths.length === 0) return null
    projectPath = path.resolve(result.filePaths[0])
  } else {
    if (typeof requestedPath !== 'string' || !path.isAbsolute(requestedPath)) {
      throw new Error('Select a valid project folder to open in Visual Studio Code.')
    }
    projectPath = path.resolve(requestedPath)
    const confirmation = await dialog.showMessageBox(mainWindow, {
      type: 'question',
      title: 'Open project in Visual Studio Code?',
      message: `Open this folder in ${editor.name}?`,
      detail: projectPath,
      buttons: ['Open folder', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    })
    if (confirmation.response !== 0) return null
  }
  const metadata = await fs.stat(projectPath)
  if (!metadata.isDirectory()) throw new Error('Select a folder to open as a Visual Studio Code workspace.')
  const child = spawn(editor.executablePath, ['--new-window', projectPath], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  })
  await new Promise((resolve, reject) => {
    child.once('spawn', resolve)
    child.once('error', reject)
  })
  child.unref()
  return { projectPath, editorName: editor.name }
}

async function readComputerPermissions() {
  let contents
  try {
    contents = await fs.readFile(computerPermissionsPath(), 'utf8')
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return []
    throw error
  }
  const permissions = JSON.parse(contents)
  if (!Array.isArray(permissions) || permissions.some((permission) => (
    typeof permission !== 'object'
    || permission === null
    || typeof permission.executablePath !== 'string'
    || !path.isAbsolute(permission.executablePath)
    || typeof permission.executableName !== 'string'
    || typeof permission.allowedAt !== 'number'
  ))) {
    throw new Error('Saved app-control permissions are invalid. Remove or repair computer-control-permissions.json in AIYA app data.')
  }
  return permissions
}

async function writeComputerPermissions(permissions) {
  await fs.mkdir(app.getPath('userData'), { recursive: true })
  await fs.writeFile(computerPermissionsPath(), JSON.stringify(permissions, null, 2), 'utf8')
}

function normalizeExecutablePath(value) {
  return path.win32.normalize(value).toLowerCase()
}

function getComputerWindows() {
  if (process.platform !== 'win32') throw new Error('Application control is currently available on Windows only.')
  const { windowManager } = require('node-window-manager')
  return windowManager.getWindows()
    .filter((window) => window.processId !== process.pid && window.isVisible())
    .flatMap((window) => {
      const title = window.getTitle().trim()
      if (
        !title
        || /\b(command prompt|powershell|windows terminal|terminal|shell|console)\b/i.test(title)
        || !path.isAbsolute(window.path)
        || blockedControlExecutables.has(path.basename(window.path).toLowerCase())
      ) return []
      const bounds = window.getBounds()
      return [{
        id: window.id,
        title: title.slice(0, 160),
        executableName: path.basename(window.path),
        executablePath: window.path,
        processId: window.processId,
        bounds,
      }]
    })
    .sort((left, right) => left.title.localeCompare(right.title))
}

function resolveComputerWindow(id) {
  if (!Number.isSafeInteger(id) || id < 1) throw new Error('Select a valid running application window.')
  const window = getComputerWindows().find((candidate) => candidate.id === id)
  if (!window) throw new Error('That application window is no longer available. Refresh the list and choose it again.')
  return window
}

async function authorizeComputerWindow(window) {
  const permissions = await readComputerPermissions()
  const key = normalizeExecutablePath(window.executablePath)
  if (permissions.some((permission) => normalizeExecutablePath(permission.executablePath) === key)) return
  const result = await dialog.showMessageBox(mainWindow, {
    type: 'warning',
    title: 'Allow AIYA to control this app?',
    message: `Allow AIYA to inspect and control ${window.executableName}?`,
    detail: 'AIYA can interact only with this selected app. It will ask again before sensitive actions. You can revoke a saved permission in Settings. Do not use this for password, payment, or other sensitive windows.',
    buttons: ['Allow once', 'Always allow this app', 'Cancel'],
    defaultId: 2,
    cancelId: 2,
    noLink: true,
  })
  if (result.response === 2) throw new Error('Application control was cancelled.')
  if (result.response === 1) {
    permissions.push({
      executablePath: window.executablePath,
      executableName: window.executableName,
      allowedAt: Date.now(),
    })
    await writeComputerPermissions(permissions)
  }
}

function ensureAutomationProcess() {
  if (automationProcess && automationProcess.exitCode === null) return
  const source = require('node:fs').readFileSync(path.join(__dirname, 'windowsAutomation.ps1'), 'utf8')
  const compressed = require('node:zlib').gzipSync(Buffer.from(source, 'utf8')).toString('base64')
  const bootstrap = `$ProgressPreference='SilentlyContinue';$ErrorActionPreference='Stop';$bytes=[Convert]::FromBase64String('${compressed}');$stream=[IO.MemoryStream]::new($bytes);$gzip=[IO.Compression.GZipStream]::new($stream,[IO.Compression.CompressionMode]::Decompress);$reader=[IO.StreamReader]::new($gzip,[Text.Encoding]::UTF8);$scriptText=$reader.ReadToEnd();$reader.Dispose();Invoke-Expression $scriptText`
  const encoded = Buffer.from(bootstrap, 'utf16le').toString('base64')
  const powershellPath = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  automationBuffer = ''
  automationProcess = spawn(powershellPath, ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  })
  automationProcess.stdout.setEncoding('utf8').on('data', (chunk) => {
    automationBuffer += chunk
    let newline = automationBuffer.indexOf('\n')
    while (newline >= 0) {
      const line = automationBuffer.slice(0, newline).trim()
      automationBuffer = automationBuffer.slice(newline + 1)
      if (line) {
        try {
          const response = JSON.parse(line)
          const pending = automationRequests.get(response.id)
          if (pending) {
            clearTimeout(pending.timer)
            automationRequests.delete(response.id)
            if (response.ok) pending.resolve(response.result)
            else pending.reject(new Error(response.error || 'The Windows automation request failed.'))
          }
        } catch (error) {
          console.error('Could not parse the Windows automation response:', error)
        }
      }
      newline = automationBuffer.indexOf('\n')
    }
  })
  automationProcess.stderr.on('data', (chunk) => {
    const detail = chunk.toString().trim()
    if (detail) console.error('Windows app-control helper:', detail.slice(0, 1000))
  })
  automationProcess.on('error', (error) => rejectAutomationRequests(error))
  automationProcess.on('close', (code) => {
    automationProcess = undefined
    rejectAutomationRequests(new Error(`Windows app-control helper exited (${code ?? 'unknown status'}).`))
  })
}

function rejectAutomationRequests(error) {
  for (const pending of automationRequests.values()) {
    clearTimeout(pending.timer)
    pending.reject(error)
  }
  automationRequests.clear()
}

function runAutomation(action, windowId, details = {}) {
  ensureAutomationProcess()
  const id = String(++automationRequestId)
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      automationRequests.delete(id)
      reject(new Error('The Windows app-control request timed out.'))
    }, 15000)
    automationRequests.set(id, { resolve, reject, timer })
    try {
      automationProcess.stdin.write(`${JSON.stringify({ id, action, windowHandle: windowId, ...details })}\n`)
    } catch (error) {
      clearTimeout(timer)
      automationRequests.delete(id)
      reject(error)
    }
  })
}

async function revokeComputerPermission(executablePath) {
  if (typeof executablePath !== 'string' || !path.isAbsolute(executablePath)) {
    throw new Error('Select a valid saved app permission to revoke.')
  }
  const key = normalizeExecutablePath(executablePath)
  const permissions = await readComputerPermissions()
  await writeComputerPermissions(permissions.filter((permission) => (
    normalizeExecutablePath(permission.executablePath) !== key
  )))
}

function isLocalOllamaUrl(value) {
  const hostname = new URL(value).hostname.replace(/^\[|\]$/g, '').toLowerCase()
  return hostname === 'localhost'
    || hostname === '::1'
    || (isIP(hostname) === 4 && hostname.split('.')[0] === '127')
}

function createComputerControlTools(target, signal) {
  let actionCount = 0
  let lastInspection = []
  const inspectParameters = { type: 'object', properties: {}, required: [] }
  const clickParameters = {
    type: 'object',
    properties: { controlId: { type: 'integer', minimum: 0 } },
    required: ['controlId'],
  }
  const typeParameters = {
    type: 'object',
    properties: { text: { type: 'string', maxLength: 1000 } },
    required: ['text'],
  }
  const keyParameters = {
    type: 'object',
    properties: {
      key: { type: 'string', enum: ['Enter', 'Escape', 'Tab', 'Space', 'Backspace', 'Delete', 'Up', 'Down', 'Left', 'Right', 'Home', 'End'] },
    },
    required: ['key'],
  }
  const scrollParameters = {
    type: 'object',
    properties: {
      direction: { type: 'string', enum: ['up', 'down'] },
      steps: { type: 'integer', minimum: 1, maximum: 5 },
    },
    required: ['direction', 'steps'],
  }
  const clickAtParameters = {
    type: 'object',
    properties: {
      x: { type: 'integer', minimum: 0 },
      y: { type: 'integer', minimum: 0 },
    },
    required: ['x', 'y'],
  }
  const functions = {
    inspect_app: {
      description: 'Read the visible, accessible controls in the user-selected application window.',
      params: inspectParameters,
      handler: async () => {
        lastInspection = await runTargetAction('inspect', { limit: 80 }, false)
        return { controls: lastInspection }
      },
    },
    click_control: {
      description: 'Click a control id from the latest inspect_app result.',
      params: clickParameters,
      handler: async ({ controlId }) => {
        const control = lastInspection.find((item) => item.id === controlId)
        if (!control || !control.enabled || control.isPassword) {
          throw new Error('That control is unavailable or may contain a password. Inspect the app again.')
        }
        const riskyControl = /\b(delete|remove|send|publish|post|submit|purchase|buy|pay|overwrite|replace|confirm|save|export|share|transfer|install|uninstall|shutdown|restart|format|clear|run|execute|script|command|terminal|open|launch)\b/i.test(control.name)
        return runTargetAction('click', { controlId }, riskyControl)
      },
    },
    type_text: {
      description: 'Type ordinary text into the currently focused field in the selected app.',
      params: typeParameters,
      handler: async ({ text }) => runTargetAction('typeText', { text }, false),
    },
    press_key: {
      description: 'Press one allowed navigation or editing key in the selected app.',
      params: keyParameters,
      handler: async ({ key }) => runTargetAction('pressKey', { key }, ['Enter', 'Backspace', 'Delete'].includes(key)),
    },
    scroll_app: {
      description: 'Scroll within the selected app window.',
      params: scrollParameters,
      handler: async ({ direction, steps }) => runTargetAction('scroll', { direction, steps }, false),
    },
    click_at: {
      description: 'Click screen coordinates in the selected app. This always requires the user to confirm.',
      params: clickAtParameters,
      handler: async ({ x, y }) => runTargetAction('clickAt', { x, y }, true),
    },
  }

  async function runTargetAction(action, details, requiresConfirmation) {
    if (signal.aborted) throw new Error('Application control was stopped.')
    if (action !== 'inspect') {
      actionCount += 1
      if (actionCount > 40) throw new Error('This control task reached its 40-action limit.')
    }

    const current = resolveComputerWindow(target.id)
    if (
      current.processId !== target.processId
      || normalizeExecutablePath(current.executablePath) !== normalizeExecutablePath(target.executablePath)
    ) {
      throw new Error('The selected application changed or closed. Stop and select it again.')
    }
    if (requiresConfirmation) {
      const description = action === 'click'
        ? `click "${lastInspection.find((item) => item.id === details.controlId)?.name ?? 'the selected control'}" in ${target.executableName}`
        : `${action} in ${target.executableName}`
      const result = await dialog.showMessageBox(mainWindow, {
        type: 'warning',
        title: 'Confirm sensitive app action',
        message: `Allow AIYA to ${description}?`,
        detail: 'Confirm only if you recognize this action. This confirmation applies once.',
        buttons: ['Allow action', 'Cancel'],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
      })
      if (result.response !== 0) throw new Error('The sensitive app action was cancelled.')
    }
    if (signal.aborted) throw new Error('Application control was stopped.')

    const { windowManager } = require('node-window-manager')
    const nativeWindow = windowManager.getWindows().find((window) => (
      window.id === target.id
      && window.processId === target.processId
      && normalizeExecutablePath(window.path) === normalizeExecutablePath(target.executablePath)
    ))
    if (!nativeWindow) throw new Error('The selected application window is no longer available.')
    nativeWindow.bringToTop()
    await new Promise((resolve) => setTimeout(resolve, 120))
    if (signal.aborted) throw new Error('Application control was stopped.')
    return runAutomation(action, target.id, { ...details, processId: target.processId })
  }

  return { functions, tools: Object.entries(functions).map(([name, definition]) => ({
    type: 'function',
    function: {
      name,
      description: definition.description,
      parameters: definition.params,
    },
  })) }
}

function registryPath() {
  return path.join(app.getPath('userData'), registryName)
}

async function readFolders() {
  let contents
  try {
    contents = await fs.readFile(registryPath(), 'utf8')
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return []
    throw error
  }

  const folders = JSON.parse(contents)
  if (!Array.isArray(folders) || folders.some((folder) => (
    typeof folder !== 'object'
    || folder === null
    || typeof folder.id !== 'string'
    || typeof folder.name !== 'string'
    || typeof folder.path !== 'string'
    || typeof folder.addedAt !== 'number'
  ))) {
    throw new Error('The saved model-folder list is invalid. Remove or repair model-folders.json in AIYA app data.')
  }
  return folders
}

async function writeFolders(folders) {
  await fs.mkdir(app.getPath('userData'), { recursive: true })
  await fs.writeFile(registryPath(), JSON.stringify(folders, null, 2), 'utf8')
}

function toFolderSummary(folder) {
  return { id: folder.id, name: folder.name, addedAt: folder.addedAt }
}

async function listFolders() {
  return (await readFolders()).map(toFolderSummary)
}

async function chooseFolder() {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Choose a folder containing GGUF models',
    properties: ['openDirectory'],
  })
  if (result.canceled || result.filePaths.length === 0) return null

  const selectedPath = path.resolve(result.filePaths[0])
  const normalizedPath = path.normalize(selectedPath).toLowerCase()
  const folders = await readFolders()
  const existing = folders.find((folder) => path.normalize(folder.path).toLowerCase() === normalizedPath)
  if (existing) return toFolderSummary(existing)

  const folder = {
    id: randomUUID(),
    name: path.basename(selectedPath) || selectedPath,
    path: selectedPath,
    addedAt: Date.now(),
  }
  folders.push(folder)
  await writeFolders(folders)
  return toFolderSummary(folder)
}

async function removeFolder(id) {
  if (typeof id !== 'string' || id.length > 100) throw new Error('Invalid model-folder identifier.')
  const folders = await readFolders()
  await writeFolders(folders.filter((folder) => folder.id !== id))
}

async function scanFolder(id, maxDepth) {
  if (typeof id !== 'string' || id.length > 100) throw new Error('Invalid model-folder identifier.')
  if (!Number.isInteger(maxDepth) || maxDepth < 0 || maxDepth > 8) throw new Error('Invalid model scan depth.')

  const folders = await readFolders()
  const folder = folders.find((item) => item.id === id)
  if (!folder) throw new Error('The selected model folder is no longer registered.')
  return scanModelDirectory(folder, maxDepth)
}

async function fetchCatalog(url) {
  if (typeof url !== 'string' || url.length > 2048) throw new Error('Invalid model-catalog URL.')
  const parsedUrl = new URL(url)
  if (
    parsedUrl.protocol !== 'https:'
    || parsedUrl.hostname !== 'huggingface.co'
    || parsedUrl.port
    || parsedUrl.username
    || parsedUrl.password
    || !(parsedUrl.pathname === '/api/models' || parsedUrl.pathname.startsWith('/api/models/'))
  ) {
    throw new Error('AIYA can only request public model metadata from Hugging Face.')
  }

  const response = await net.fetch(parsedUrl)
  if (!response.ok) {
    throw new Error(`The public model catalog request failed (${response.status} ${response.statusText}).`)
  }
  return response.json()
}

async function listOllamaModels(baseUrl) {
  return ollamaClient.listModels(baseUrl)
}

function validateOllamaSelection(selection) {
  if (
    typeof selection !== 'object'
    || selection === null
    || selection.source !== 'ollama'
    || typeof selection.id !== 'string'
    || typeof selection.name !== 'string'
    || typeof selection.modelName !== 'string'
    || typeof selection.serverId !== 'string'
    || typeof selection.serverUrl !== 'string'
    || !/^[A-Za-z0-9_-]{1,100}$/.test(selection.serverId)
    || selection.modelName.length === 0
    || selection.modelName.length > 255
    || selection.name !== selection.modelName
    || selection.id !== `ollama:${selection.serverId}:${selection.modelName}`
  ) {
    throw new Error('Invalid Ollama model selection.')
  }

  return {
    id: selection.id,
    name: selection.name,
    modelName: selection.modelName,
    serverId: selection.serverId,
    serverUrl: normalizeBaseUrl(selection.serverUrl),
  }
}

function getModelPath(folder, selection) {
  if (
    typeof selection !== 'object'
    || selection === null
    || typeof selection.id !== 'string'
    || typeof selection.directoryId !== 'string'
    || typeof selection.name !== 'string'
    || typeof selection.relativePath !== 'string'
    || selection.name.length === 0
    || selection.name.includes('/')
    || selection.name.includes('\\')
    || !selection.name.toLowerCase().endsWith('.gguf')
  ) {
    throw new Error('Invalid GGUF model selection.')
  }

  const relativeParts = selection.relativePath ? selection.relativePath.split(/[\\/]/) : []
  if (relativeParts.some((part) => part.length === 0 || part === '.' || part === '..')) {
    throw new Error('Invalid model-file location.')
  }
  const relativeFilePath = [...relativeParts, selection.name].join('/')
  if (selection.id !== `${folder.id}:${relativeFilePath}`) {
    throw new Error('The model selection does not match the scanned folder.')
  }

  const modelPath = path.resolve(folder.path, ...relativeParts, selection.name)
  const containedPath = path.relative(folder.path, modelPath)
  if (
    containedPath.length === 0
    || containedPath === '..'
    || containedPath.startsWith(`..${path.sep}`)
    || path.isAbsolute(containedPath)
  ) {
    throw new Error('The selected model path is outside its registered folder.')
  }

  return modelPath
}

async function resolveModelPath(selection) {
  if (!selection || selection.source !== 'gguf' || typeof selection.directoryId !== 'string') {
    throw new Error('Invalid GGUF model selection.')
  }
  const folders = await readFolders()
  const folder = folders.find((item) => item.id === selection.directoryId)
  if (!folder) throw new Error('The model folder is no longer registered.')

  const modelPath = getModelPath(folder, selection)
  const metadata = await fs.lstat(modelPath)
  if (!metadata.isFile() || metadata.isSymbolicLink()) {
    throw new Error('The selected model is not a regular file.')
  }
  return modelPath
}

async function getLegacyConversationKey(selection) {
  if (selection.source === 'ollama') {
    return `ollama:${selection.serverUrl}:${selection.modelName}`
  }
  const folders = await readFolders()
  const folder = folders.find((item) => item.id === selection.directoryId)
  if (!folder) return null
  return getModelPath(folder, selection)
}

function getConversationPath(modelPath) {
  const key = getConversationHash(modelPath)
  return path.join(app.getPath('userData'), 'chats', `${key}.json`)
}

function getConversationHash(modelPath) {
  return createHash('sha256')
    .update(path.normalize(modelPath).toLowerCase())
    .digest('hex')
}

function getChatStore() {
  if (!chatStore) {
    chatStore = createChatStore(path.join(app.getPath('userData'), 'conversation-history'))
  }
  return chatStore
}

function isChatAttachmentSummary(attachment) {
  return typeof attachment === 'object'
    && attachment !== null
    && typeof attachment.name === 'string'
    && attachment.name.length > 0
    && attachment.name.length <= 255
    && typeof attachment.type === 'string'
    && attachment.type.length <= 128
    && typeof attachment.size === 'number'
    && Number.isFinite(attachment.size)
    && attachment.size >= 0
    && attachment.size <= 30 * 1024 * 1024
    && ['document', 'image', 'audio', 'video', 'unsupported'].includes(attachment.kind)
    && (attachment.transcript === undefined || (
      typeof attachment.transcript === 'string'
      && attachment.transcript.length <= 12_000
    ))
    && (attachment.note === undefined || (
      typeof attachment.note === 'string'
      && attachment.note.length <= 500
    ))
}

function isChatMessage(message) {
  return typeof message === 'object'
    && message !== null
    && typeof message.id === 'string'
    && (message.role === 'user' || message.role === 'assistant')
    && typeof message.content === 'string'
    && typeof message.createdAt === 'number'
    && (message.context === undefined || (
      typeof message.context === 'string'
      && message.context.length <= 24_000
    ))
    && (message.attachments === undefined || (
      Array.isArray(message.attachments)
      && message.attachments.length <= 4
      && message.attachments.every(isChatAttachmentSummary)
    ))
}

async function readConversation(modelPath) {
  try {
    const contents = await fs.readFile(getConversationPath(modelPath), 'utf8')
    const saved = JSON.parse(contents)
    if (
      typeof saved !== 'object'
      || saved === null
      || saved.version !== 1
      || !(saved.chatHistory === null || Array.isArray(saved.chatHistory))
      || !Array.isArray(saved.messages)
      || !saved.messages.every(isChatMessage)
    ) {
      throw new Error('The saved conversation is invalid. Start a new chat to replace it.')
    }
    return saved
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
      return { version: 1, chatHistory: null, messages: [] }
    }
    throw error
  }
}

function getLegacyChatTitle(messages) {
  const firstUserMessage = messages.find((message) => message.role === 'user' && message.content.trim())
  if (!firstUserMessage) return 'New chat'
  const title = firstUserMessage.content.trim().replace(/\s+/g, ' ')
  return title.length > 60 ? `${title.slice(0, 57).trimEnd()}...` : title
}

async function createChatRecord(selection) {
  const modelSelection = selection.source === 'ollama'
    ? { ...validateOllamaSelection(selection), source: 'ollama' }
    : selection
  const legacyKey = modelSelection.source === 'ollama'
    ? `ollama:${modelSelection.serverUrl}:${modelSelection.modelName}`
    : await resolveModelPath(modelSelection)
  const summaries = await getChatStore().list()
  const hasSavedChats = summaries.some((chat) => (
    chat.modelId === modelSelection.id && chat.source === modelSelection.source
  ))
  let legacy = { legacyConversationHash: getConversationHash(legacyKey) }
  if (!hasSavedChats) {
    const saved = await readConversation(legacyKey)
    if (saved.messages.length > 0 || (Array.isArray(saved.chatHistory) && saved.chatHistory.length > 0)) {
      legacy = {
        ...legacy,
        title: getLegacyChatTitle(saved.messages),
        createdAt: Date.now(),
        updatedAt: Date.now(),
        chatHistory: saved.chatHistory,
        messages: saved.messages,
      }
    }
  }
  const record = await getChatStore().create(modelSelection, legacy)
  await fs.rm(getConversationPath(legacyKey), { force: true })
  return record
}

async function getChatRecordForModel(selection, chatId) {
  const modelSelection = selection.source === 'ollama'
    ? { ...validateOllamaSelection(selection), source: 'ollama' }
    : selection
  if (chatId !== undefined) {
    const record = await getChatStore().get(chatId)
    if (record.modelSelection.id !== modelSelection.id || record.modelSelection.source !== modelSelection.source) {
      throw new Error('That chat belongs to a different model.')
    }
    return record
  }
  const latest = (await getChatStore().list()).find((chat) => (
    chat.modelId === modelSelection.id && chat.source === modelSelection.source
  ))
  return latest ? getChatStore().get(latest.id) : createChatRecord(modelSelection)
}

function activateChatOnModel(model, record) {
  if (model.source === 'gguf') {
    if (Array.isArray(record.chatHistory)) model.session.setChatHistory(record.chatHistory)
    else model.session.resetChatHistory()
  }
  model.messages = record.messages
  model.chatId = record.id
}

function getLoadedModelState(model, record) {
  return {
    source: model.source,
    modelId: model.modelId,
    chatId: record.id,
    name: model.name,
    contextSize: model.source === 'gguf' ? model.context.contextSize : 0,
    messages: record.messages,
  }
}

async function disposeModel(model) {
  if (!model) return
  model.session.dispose({ disposeSequence: true })
  await model.context.dispose()
  await model.model.dispose()
}

async function stopActiveGeneration() {
  if (!activeGeneration) return
  activeGeneration.controller.abort()
  await activeGeneration.task
}

async function unloadModel() {
  await stopActiveGeneration()
  if (!activeModel) return
  const model = activeModel
  if (model.source === 'gguf') {
    await disposeModel(model)
  } else {
    await ollamaClient.unloadModel(model.serverUrl, model.modelName)
  }
  activeModel = undefined
}

async function loadOllamaModel(selection, chatId) {
  if (isLoadingModel) throw new Error('A model is already loading.')
  isLoadingModel = true

  try {
    const selected = { ...validateOllamaSelection(selection), source: 'ollama' }
    const conversation = await getChatRecordForModel(selected, chatId)
    if (activeModel?.source === 'ollama' && activeModel.modelId === selected.id) {
      activateChatOnModel(activeModel, conversation)
      return getLoadedModelState(activeModel, conversation)
    }

    if (activeModel?.source === 'gguf') await unloadModel()
    await ollamaClient.preloadModel(selected.serverUrl, selected.modelName)

    activeModel = {
      source: 'ollama',
      modelId: selected.id,
      name: selected.name,
      modelName: selected.modelName,
      serverId: selected.serverId,
      serverUrl: selected.serverUrl,
      chatId: conversation.id,
      conversationKey: `ollama:${selected.serverUrl}:${selected.modelName}`,
      messages: conversation.messages,
    }
    return getLoadedModelState(activeModel, conversation)
  } finally {
    isLoadingModel = false
  }
}

async function loadModel(selection, chatId) {
  if (activeGeneration) throw new Error('Stop the current response before loading or switching chats.')
  if (selection?.source === 'ollama') return loadOllamaModel(selection, chatId)
  return loadGgufModel(selection, chatId)
}

async function loadGgufModel(selection, chatId) {
  if (isLoadingModel) throw new Error('A model is already loading.')
  isLoadingModel = true
  let model
  let context
  let session

  try {
    const modelPath = await resolveModelPath(selection)
    const modelId = selection.id
    const conversation = await getChatRecordForModel(selection, chatId)
    if (activeModel?.source === 'gguf' && activeModel.modelId === modelId) {
      activateChatOnModel(activeModel, conversation)
      return getLoadedModelState(activeModel, conversation)
    }

    if (!llamaModulePromise) {
      llamaModulePromise = import('node-llama-cpp').catch((error) => {
        llamaModulePromise = undefined
        throw error
      })
    }
    const llamaModule = await llamaModulePromise
    const fileInfo = await llamaModule.readGgufFileInfo(modelPath, {
      readTensorInfo: true,
      logWarnings: false,
    })
    const compatibilityError = getGgufLoadError(fileInfo)
    if (compatibilityError) throw new Error(compatibilityError)
    const modelPartPaths = [...new Set(
      (fileInfo.sourceData ?? [])
        .flatMap((source) => source.type === 'path' ? [source.path] : []),
    )]
    const modelPaths = modelPartPaths.length > 0 ? modelPartPaths : [modelPath]
    const modelPartSizes = await Promise.all(modelPaths.map(async (modelPartPath) => (
      (await fs.stat(modelPartPath)).size
    )))
    const useOnDemandLoading = process.platform === 'win32'
      && modelPartSizes.reduce((total, size) => total + size, 0) >= lazyLoadThreshold

    await unloadModel()
    if (!llamaRuntimePromise) {
      llamaRuntimePromise = llamaModule.getLlama({ gpu: 'auto' }).catch((error) => {
        llamaRuntimePromise = undefined
        throw error
      })
    }
    const llama = await llamaRuntimePromise
    model = await llama.loadModel({
      modelPath,
      ...(useOnDemandLoading ? { useMmap: true, lazyMode: true } : {}),
      onLoadProgress: (progress) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('model:load-progress', { modelId, progress })
        }
      },
    })
    context = await model.createContext({ contextSize: 4096 })
    session = new llamaModule.LlamaChatSession({
      contextSequence: context.getSequence(),
      systemPrompt: 'You are a helpful assistant.',
    })

    if (Array.isArray(conversation.chatHistory)) session.setChatHistory(conversation.chatHistory)
    activeModel = {
      source: 'gguf',
      modelId,
      name: selection.name,
      modelPath,
      model,
      context,
      session,
      chatId: conversation.id,
      messages: conversation.messages,
    }
    return {
      ...getLoadedModelState(activeModel, conversation),
      ...(useOnDemandLoading ? { loadStrategy: 'on-demand' } : {}),
    }
  } catch (error) {
    if (session) session.dispose({ disposeSequence: true })
    if (context) await context.dispose()
    if (model) await model.dispose()
    throw error
  } finally {
    isLoadingModel = false
  }
}

async function listChats() {
  return getChatStore().list()
}

async function getChat(chatId) {
  const record = await getChatStore().get(chatId)
  return {
    ...getChatStore().toSummary(record),
    messages: record.messages,
    chatHistory: record.chatHistory,
  }
}

async function createChat(selection) {
  const record = await createChatRecord(selection)
  return getChatStore().toSummary(record)
}

async function renameChat(chatId, title) {
  const record = await getChatStore().rename(chatId, title)
  return getChatStore().toSummary(record)
}

async function deleteChat(chatId) {
  if (activeGeneration && activeModel?.chatId === chatId) {
    throw new Error('Stop the current response before deleting this chat.')
  }
  const record = await getChatStore().get(chatId)
  const legacyKey = record.legacyConversationHash
    ? null
    : await getLegacyConversationKey(record.modelSelection)
  if (activeModel?.chatId === chatId) {
    if (activeModel.source === 'gguf') activeModel.session.resetChatHistory()
    activeModel.messages = []
    activeModel.chatId = undefined
  }
  if (record.legacyConversationHash) {
    await fs.rm(path.join(app.getPath('userData'), 'chats', `${record.legacyConversationHash}.json`), { force: true })
  } else if (legacyKey) {
    await fs.rm(getConversationPath(legacyKey), { force: true })
  }
  await getChatStore().remove(chatId)
}

async function truncateChat(chatId, messageId) {
  if (activeGeneration && activeModel?.chatId === chatId) {
    throw new Error('Stop the current response before editing or deleting a message.')
  }
  const record = await getChatStore().truncate(chatId, messageId)
  if (activeModel?.chatId === chatId) activateChatOnModel(activeModel, record)
  return {
    ...getChatStore().toSummary(record),
    messages: record.messages,
    chatHistory: record.chatHistory,
  }
}

async function updateChatMessage(chatId, messageId, content) {
  if (isLoadingModel) {
    throw new Error('Wait for the selected model to finish loading before editing a response.')
  }
  if (activeGeneration && activeModel?.chatId === chatId) {
    throw new Error('Stop the current response before editing a message.')
  }
  const record = await getChatStore().updateMessage(chatId, messageId, content)
  if (activeModel?.chatId === chatId) activateChatOnModel(activeModel, record)
  return {
    ...getChatStore().toSummary(record),
    messages: record.messages,
    chatHistory: record.chatHistory,
  }
}

async function saveExport({ fileName, mimeType, contentBase64 }) {
  const exportTypes = {
    txt: { name: 'Plain text', mimeType: 'text/plain' },
    docx: {
      name: 'Word document',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    },
    pdf: { name: 'PDF document', mimeType: 'application/pdf' },
    png: { name: 'PNG image', mimeType: 'image/png' },
  }
  if (
    typeof fileName !== 'string'
    || path.basename(fileName) !== fileName
    || typeof contentBase64 !== 'string'
    || contentBase64.length === 0
    || contentBase64.length > 28_000_000
    || !/^[A-Za-z0-9+/]+={0,2}$/.test(contentBase64)
  ) {
    throw new Error('The export file is invalid or too large to save.')
  }
  const extension = path.extname(fileName).slice(1).toLowerCase()
  const exportType = exportTypes[extension]
  if (!exportType || mimeType !== exportType.mimeType) {
    throw new Error('Choose a supported export format.')
  }
  const contents = Buffer.from(contentBase64, 'base64')
  if (contents.length === 0 || contents.length > 20 * 1024 * 1024) {
    throw new Error('Export files must be smaller than 20 MB.')
  }
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    defaultPath: fileName,
    filters: [{ name: exportType.name, extensions: [extension] }],
  })
  if (canceled || !filePath) return false
  await fs.writeFile(filePath, contents)
  return true
}

function sendChatEvent(sender, event) {
  if (!sender.isDestroyed()) sender.send('chat:event', event)
}

async function generateReply(sender, request) {
  if (
    typeof request !== 'object'
    || request === null
    || typeof request.requestId !== 'string'
    || request.requestId.length > 100
    || typeof request.chatId !== 'string'
    || typeof request.modelId !== 'string'
    || typeof request.prompt !== 'string'
  ) {
    return
  }

  if (
    !Number.isInteger(request.maxTokens)
    || request.maxTokens < 128
    || request.maxTokens > 2048
    || typeof request.temperature !== 'number'
    || !Number.isFinite(request.temperature)
    || request.temperature < 0
    || request.temperature > 2
  ) {
    sendChatEvent(sender, {
      type: 'error',
      requestId: request.requestId,
      message: 'Chat settings are out of range. Choose 128–2,048 response tokens and a temperature from 0 to 2.',
    })
    return
  }

  if (!activeModel || activeModel.modelId !== request.modelId || activeModel.chatId !== request.chatId) {
    sendChatEvent(sender, {
      type: 'error',
      requestId: request.requestId,
      message: 'Load the selected model before sending a message.',
    })
    return
  }
  if (activeGeneration) {
    sendChatEvent(sender, {
      type: 'error',
      requestId: request.requestId,
      message: 'Wait for the current response to finish or stop it first.',
    })
    return
  }

  const prompt = request.prompt.trim()
  const model = activeModel
  const context = request.context ?? ''
  const images = request.images ?? []
  const attachments = request.attachments ?? []
  const computerWindowId = request.computerWindowId
  if (computerWindowId !== undefined && (!Number.isSafeInteger(computerWindowId) || computerWindowId < 1)) {
    sendChatEvent(sender, {
      type: 'error',
      requestId: request.requestId,
      message: 'Select a valid running application window.',
    })
    return
  }
  if (
    prompt.length === 0
    || prompt.length > 16000
    || typeof context !== 'string'
    || context.length > 24000
    || !Array.isArray(images)
    || images.length > 4
    || !images.every((image) => (
      typeof image === 'string'
      && image.length > 0
      && image.length <= 4_000_000
      && /^[A-Za-z0-9+/]+={0,2}$/.test(image)
    ))
    || images.reduce((total, image) => total + image.length, 0) > 12_000_000
    || !Array.isArray(attachments)
    || attachments.length > 4
    || !attachments.every(isChatAttachmentSummary)
  ) {
    sendChatEvent(sender, {
      type: 'error',
      requestId: request.requestId,
      message: 'The message or its attachments exceed AIYA’s supported limits.',
    })
    return
  }
  if (model.source === 'gguf' && images.length > 0) {
    sendChatEvent(sender, {
      type: 'error',
      requestId: request.requestId,
      message: 'This local GGUF chat does not support image input. Switch to an Ollama vision model to analyze images.',
    })
    return
  }

  const controller = new AbortController()
  const generation = { requestId: request.requestId, controller, task: Promise.resolve() }
  activeGeneration = generation
  generation.task = (async () => {
    try {
      let control
      if (computerWindowId !== undefined) {
        if (process.platform !== 'win32') throw new Error('Application control is currently available on Windows only.')
        if (model.source === 'ollama' && !isLocalOllamaUrl(model.serverUrl)) {
          throw new Error('Computer control is available only with a local GGUF model or Ollama running on this PC. Remote servers will not receive app screenshots or control actions.')
        }
        const target = resolveComputerWindow(computerWindowId)
        await authorizeComputerWindow(target)
        control = createComputerControlTools(target, controller.signal)
      }
      const userMessage = {
        id: `${request.requestId}:user`,
        role: 'user',
        content: prompt,
        createdAt: Date.now(),
        ...(context ? { context } : {}),
        ...(attachments.length ? { attachments } : {}),
      }
      const basePrompt = context ? `${prompt}\n\n${context}` : prompt
      const promptWithContext = control
        ? `${basePrompt}\n\nYou may control only the application the user selected. First inspect its controls. Use only the provided app tools; do not request credentials or attempt actions outside that app. AIYA will pause for confirmation before sensitive actions. Verify the result by inspecting the app afterward.`
        : basePrompt
      const onToken = (text) => sendChatEvent(sender, {
        type: 'token',
        requestId: request.requestId,
        text,
      })
      const response = model.source === 'ollama'
        ? await ollamaClient.chat({
          baseUrl: model.serverUrl,
          modelName: model.modelName,
          messages: [
            ...model.messages.map(({ role, content, context: messageContext }) => ({
              role,
              content: messageContext ? `${content}\n\n${messageContext}` : content,
            })),
            { role: 'user', content: promptWithContext, ...(images.length ? { images } : {}) },
          ],
          temperature: request.temperature,
          maxTokens: request.maxTokens,
          signal: controller.signal,
          onToken,
          ...(control ? { tools: control.tools, onToolCall: async (name, args) => {
            const tool = control.functions[name]
            if (!tool || typeof args !== 'object' || args === null) throw new Error('The model requested an invalid app-control tool call.')
            return tool.handler(args)
          } } : {}),
        })
        : control
          ? (await model.session.promptWithMeta(promptWithContext, {
            functions: control.functions,
            maxParallelFunctionCalls: 1,
            maxTokens: request.maxTokens,
            temperature: request.temperature,
            signal: controller.signal,
            stopOnAbortSignal: true,
            onTextChunk: onToken,
          })).responseText
          : await model.session.prompt(promptWithContext, {
          maxTokens: request.maxTokens,
          temperature: request.temperature,
          signal: controller.signal,
          stopOnAbortSignal: true,
          onTextChunk: onToken,
        })
      const assistantMessage = {
        id: request.requestId,
        role: 'assistant',
        content: response,
        createdAt: Date.now(),
      }
      const messages = [...model.messages, userMessage, assistantMessage]
      model.messages = messages
      let warning
      try {
        const chatHistory = model.source === 'gguf' ? model.session.getChatHistory() : null
        await getChatStore().update(model.chatId, messages, chatHistory)
      } catch (error) {
        warning = error instanceof Error ? `The reply was generated, but chat history could not be saved: ${error.message}` : 'The reply was generated, but chat history could not be saved.'
      }
      sendChatEvent(sender, {
        type: controller.signal.aborted ? 'stopped' : 'done',
        requestId: request.requestId,
        ...(warning ? { warning } : {}),
      })
    } catch (error) {
      if (controller.signal.aborted) {
        sendChatEvent(sender, { type: 'stopped', requestId: request.requestId })
      } else {
        sendChatEvent(sender, {
          type: 'error',
          requestId: request.requestId,
          message: error instanceof Error ? error.message : 'The local model could not generate a response.',
        })
      }
    } finally {
      if (activeGeneration === generation) activeGeneration = undefined
    }
  })()
  await generation.task
}

function isAllowedExternalUrl(url) {
  try {
    const parsedUrl = new URL(url)
    return parsedUrl.protocol === 'https:'
      && ['huggingface.co', 'github.com', 'www.github.com'].includes(parsedUrl.hostname)
  } catch {
    return false
  }
}

function registerHandlers() {
  ipcMain.handle('model-folders:list', listFolders)
  ipcMain.handle('model-folders:choose', chooseFolder)
  ipcMain.handle('model-folders:remove', (_event, id) => removeFolder(id))
  ipcMain.handle('model-folders:scan', (_event, id, maxDepth) => scanFolder(id, maxDepth))
  ipcMain.handle('catalog:fetch', (_event, url) => fetchCatalog(url))
  ipcMain.handle('ollama:list-models', (_event, url) => listOllamaModels(url))
  ipcMain.handle('network:list-addresses', () => getNetworkAddresses())
  ipcMain.handle('computer:list-windows', () => getComputerWindows())
  ipcMain.handle('computer:list-permissions', () => readComputerPermissions())
  ipcMain.handle('computer:revoke-permission', (_event, executablePath) => revokeComputerPermission(executablePath))
  ipcMain.handle('github:start-device-login', (_event, clientId) => beginGitHubDeviceLogin(clientId))
  ipcMain.handle('github:poll-device-login', (_event, clientId) => pollGitHubDeviceLogin(clientId))
  ipcMain.handle('github:cancel-device-login', () => { pendingGitHubLogin = undefined })
  ipcMain.handle('github:get-connection', () => getGitHubConnection())
  ipcMain.handle('github:list-public-repositories', () => listGitHubPublicRepositories())
  ipcMain.handle('github:clone-public-repository', (_event, repository) => cloneGitHubPublicRepository(repository))
  ipcMain.handle('github:disconnect', () => disconnectGitHub())
  ipcMain.handle('github:open-signup', () => shell.openExternal('https://github.com/signup'))
  ipcMain.handle('github:open-developer-settings', () => shell.openExternal('https://github.com/settings/developers'))
  ipcMain.handle('vscode:get-status', () => findVisualStudioCode())
  ipcMain.handle('vscode:open-project', (_event, projectPath) => openProjectInVisualStudioCode(projectPath))
  ipcMain.handle('chats:list', () => listChats())
  ipcMain.handle('chats:get', (_event, chatId) => getChat(chatId))
  ipcMain.handle('chats:create', (_event, selection) => createChat(selection))
  ipcMain.handle('chats:rename', (_event, chatId, title) => renameChat(chatId, title))
  ipcMain.handle('chats:delete', (_event, chatId) => deleteChat(chatId))
  ipcMain.handle('chats:truncate', (_event, chatId, messageId) => truncateChat(chatId, messageId))
  ipcMain.handle('chats:update-message', (_event, chatId, messageId, content) => updateChatMessage(chatId, messageId, content))
  ipcMain.handle('exports:save', (_event, options) => saveExport(options))
  ipcMain.handle('inference:load-model', (_event, selection, chatId) => loadModel(selection, chatId))
  ipcMain.handle('inference:unload-model', () => unloadModel())
  ipcMain.on('chat:send', (event, request) => { void generateReply(event.sender, request) })
  ipcMain.on('chat:stop', (_event, requestId) => {
    if (activeGeneration && activeGeneration.requestId === requestId) activeGeneration.controller.abort()
  })
}

function configureMediaPermissions() {
  session.defaultSession.setPermissionCheckHandler((webContents, permission, _origin, details) => (
    webContents === mainWindow?.webContents
    && permission === 'media'
    && details.isMainFrame
    && (details.mediaType === 'audio' || details.mediaType === 'video')
  ))
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const request = details
    const mediaTypes = permission === 'media' && 'mediaTypes' in request ? request.mediaTypes ?? [] : []
    callback(
      webContents === mainWindow?.webContents
      && permission === 'media'
      && request.isMainFrame
      && mediaTypes.length > 0
      && mediaTypes.every((type) => type === 'audio' || type === 'video'),
    )
  })
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 900,
    minWidth: 820,
    minHeight: 620,
    backgroundColor: '#f7f8fa',
    icon: path.join(__dirname, '..', 'web', 'dist', 'iaiya.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url)) {
      void shell.openExternal(url).catch((error) => console.error('Could not open model page:', error))
    }
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url !== mainWindow.webContents.getURL()) event.preventDefault()
  })
  void mainWindow.loadFile(path.join(__dirname, '..', 'web', 'dist', 'index.html')).catch((error) => {
    console.error('AIYA failed to load its application window:', error)
    dialog.showErrorBox('AIYA could not start', 'The application files could not be loaded.')
  })
}

app.whenReady().then(() => {
  app.setAppUserModelId('com.aiya.desktop')
  configureMediaPermissions()
  registerHandlers()
  createMainWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', (event) => {
  if (isShuttingDown || !activeModel) return
  event.preventDefault()
  isShuttingDown = true
  void unloadModel().then(
    () => app.quit(),
    (error) => {
      console.error('Could not unload the local model cleanly:', error)
      app.exit(1)
    },
  )
})

app.on('will-quit', () => {
  if (automationProcess) automationProcess.kill()
  automationProcess = undefined
  rejectAutomationRequests(new Error('AIYA is shutting down.'))
})
