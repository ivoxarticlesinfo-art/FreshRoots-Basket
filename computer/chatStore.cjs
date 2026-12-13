const fs = require('node:fs/promises')
const path = require('node:path')
const { randomUUID } = require('node:crypto')

const chatIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function isChatId(value) {
  return typeof value === 'string' && chatIdPattern.test(value)
}

function validateModelSelection(model) {
  if (!model || typeof model !== 'object' || (model.source !== 'gguf' && model.source !== 'ollama')) {
    throw new Error('Choose a valid model for this chat.')
  }
  const required = model.source === 'gguf'
    ? ['id', 'directoryId', 'name']
    : ['id', 'name', 'modelName', 'serverId', 'serverUrl']
  if (required.some((key) => typeof model[key] !== 'string' || model[key].length === 0 || model[key].length > 4096)) {
    throw new Error('The selected model details are invalid.')
  }
  if (model.source === 'gguf' && model.relativePath !== undefined && typeof model.relativePath !== 'string') {
    throw new Error('The selected model location is invalid.')
  }
  return structuredClone(model)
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

function validateRecord(record) {
  if (
    typeof record !== 'object'
    || record === null
    || record.version !== 1
    || !isChatId(record.id)
    || typeof record.title !== 'string'
    || record.title.length === 0
    || record.title.length > 80
    || typeof record.titleCustomized !== 'boolean'
    || typeof record.createdAt !== 'number'
    || typeof record.updatedAt !== 'number'
    || !Array.isArray(record.messages)
    || !record.messages.every(isChatMessage)
    || !(record.chatHistory === null || Array.isArray(record.chatHistory))
    || (record.legacyConversationHash !== undefined && (
      typeof record.legacyConversationHash !== 'string'
      || !/^[0-9a-f]{64}$/i.test(record.legacyConversationHash)
    ))
  ) {
    throw new Error('The saved chat is invalid. It was not changed.')
  }
  const modelSelection = validateModelSelection(record.modelSelection)
  return { ...record, modelSelection }
}

function truncateSerializedHistory(history, keepUserTurns) {
  if (!Array.isArray(history)) return null
  let userTurns = 0
  for (let index = 0; index < history.length; index += 1) {
    if (history[index]?.type !== 'user') continue
    if (userTurns === keepUserTurns) return history.slice(0, index)
    userTurns += 1
  }
  return history
}

function updateSerializedResponse(history, assistantTurnIndex, content) {
  if (!Array.isArray(history)) return null
  let userTurns = -1
  let responseIndex = -1
  for (let index = 0; index < history.length; index += 1) {
    const item = history[index]
    if (item?.type === 'user') {
      userTurns += 1
      if (userTurns > assistantTurnIndex) break
    } else if (
      userTurns === assistantTurnIndex
      && item?.type === 'model'
      && typeof item.response === 'string'
    ) {
      responseIndex = index
    }
  }
  if (responseIndex === -1) {
    throw new Error('The saved model history does not contain this response, so it was not edited.')
  }
  const updated = [...history]
  updated[responseIndex] = { ...updated[responseIndex], response: content }
  return updated
}

function getAutomaticTitle(messages) {
  const firstUserMessage = messages.find((message) => message.role === 'user' && message.content.trim())
  if (!firstUserMessage) return ''
  const title = firstUserMessage.content.trim().replace(/\s+/g, ' ')
  return title.length > 60 ? `${title.slice(0, 57).trimEnd()}...` : title
}

function createChatStore(directoryPath) {
  function getFilePath(id) {
    if (!isChatId(id)) throw new Error('Select a valid chat.')
    return path.join(directoryPath, `${id}.json`)
  }

  async function write(record) {
    const filePath = getFilePath(record.id)
    await fs.mkdir(directoryPath, { recursive: true })
    const temporaryPath = `${filePath}.${randomUUID()}.tmp`
    try {
      await fs.writeFile(temporaryPath, JSON.stringify(record), 'utf8')
      await fs.rename(temporaryPath, filePath)
    } finally {
      await fs.rm(temporaryPath, { force: true })
    }
    return record
  }

  async function get(id) {
    let contents
    try {
      const filePath = getFilePath(id)
      const stat = await fs.stat(filePath)
      if (stat.size > 100 * 1024 * 1024) throw new Error('The saved chat exceeds the supported size limit.')
      contents = await fs.readFile(filePath, 'utf8')
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
        throw new Error('That chat no longer exists.')
      }
      throw error
    }
    return validateRecord(JSON.parse(contents))
  }

  function toSummary(record) {
    return {
      id: record.id,
      title: record.title,
      modelSelection: structuredClone(record.modelSelection),
      modelId: record.modelSelection.id,
      modelName: record.modelSelection.name,
      source: record.modelSelection.source,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      messageCount: record.messages.length,
    }
  }

  async function list() {
    let entries
    try {
      entries = await fs.readdir(directoryPath, { withFileTypes: true })
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return []
      throw error
    }
    const chats = []
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue
      const id = entry.name.slice(0, -5)
      if (!isChatId(id)) continue
      chats.push(toSummary(await get(id)))
    }
    return chats.sort((left, right) => right.updatedAt - left.updatedAt)
  }

  async function create(modelSelection, legacy) {
    const model = validateModelSelection(modelSelection)
    const now = Date.now()
    const id = randomUUID()
    const messages = legacy?.messages ?? []
    const title = legacy?.title ?? 'New chat'
    const record = validateRecord({
      version: 1,
      id,
      title: title.slice(0, 80),
      titleCustomized: false,
      modelSelection: model,
      createdAt: legacy?.createdAt ?? now,
      updatedAt: legacy?.updatedAt ?? now,
      chatHistory: legacy?.chatHistory ?? null,
      ...(legacy?.legacyConversationHash
        ? { legacyConversationHash: legacy.legacyConversationHash }
        : {}),
      messages,
    })
    await write(record)
    return record
  }

  async function rename(id, value) {
    if (typeof value !== 'string') throw new Error('Enter a chat title.')
    const title = value.trim()
    if (title.length === 0 || title.length > 80) throw new Error('Chat titles must be between 1 and 80 characters.')
    const record = await get(id)
    record.title = title
    record.titleCustomized = true
    record.updatedAt = Date.now()
    await write(record)
    return record
  }

  async function update(id, messages, chatHistory) {
    if (!Array.isArray(messages) || !messages.every(isChatMessage)) {
      throw new Error('The updated chat messages are invalid.')
    }
    if (!(chatHistory === null || Array.isArray(chatHistory))) throw new Error('The model chat history is invalid.')
    const record = await get(id)
    record.messages = messages
    record.chatHistory = chatHistory
    if (!record.titleCustomized && record.title === 'New chat') {
      record.title = getAutomaticTitle(messages) || record.title
    }
    record.updatedAt = Date.now()
    await write(record)
    return record
  }

  async function truncate(id, messageId) {
    const record = await get(id)
    const messageIndex = record.messages.findIndex((message) => message.id === messageId)
    if (messageIndex === -1 || record.messages[messageIndex].role !== 'user') {
      throw new Error('Select a user message to edit or delete.')
    }
    const keepUserTurns = record.messages
      .slice(0, messageIndex)
      .filter((message) => message.role === 'user')
      .length
    record.messages = record.messages.slice(0, messageIndex)
    record.chatHistory = truncateSerializedHistory(record.chatHistory, keepUserTurns)
    record.updatedAt = Date.now()
    await write(record)
    return record
  }

  async function updateMessage(id, messageId, content) {
    if (typeof content !== 'string' || content.length === 0 || content.length > 1_000_000) {
      throw new Error('Edited responses must contain between 1 and 1,000,000 characters.')
    }
    const record = await get(id)
    const messageIndex = record.messages.findIndex((message) => message.id === messageId)
    if (messageIndex === -1 || record.messages[messageIndex].role !== 'assistant') {
      throw new Error('Select an assistant response to edit.')
    }
    if (record.source === 'gguf' && !Array.isArray(record.chatHistory)) {
      throw new Error('This saved GGUF chat has no editable model history. Export the response or start a new chat instead.')
    }
    const assistantTurnIndex = record.messages
      .slice(0, messageIndex)
      .filter((message) => message.role === 'user')
      .length - 1
    const chatHistory = Array.isArray(record.chatHistory)
      ? updateSerializedResponse(record.chatHistory, assistantTurnIndex, content)
      : null
    record.messages[messageIndex] = { ...record.messages[messageIndex], content }
    record.chatHistory = chatHistory
    record.updatedAt = Date.now()
    await write(record)
    return record
  }

  async function remove(id) {
    await fs.rm(getFilePath(id), { force: true })
  }

  return { create, get, list, remove, rename, truncate, update, updateMessage, toSummary }
}

module.exports = { createChatStore, isChatId }
