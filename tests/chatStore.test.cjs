const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { createChatStore } = require('../computer/chatStore.cjs')

const modelSelection = {
  source: 'gguf',
  id: 'models:assistant.gguf',
  directoryId: 'models',
  name: 'assistant.gguf',
  relativePath: '',
}

async function withStore(run) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'aiya-chat-store-'))
  try {
    await run(createChatStore(directory))
  } finally {
    await fs.rm(directory, { recursive: true, force: true })
  }
}

test('creates independent durable chats and supports renaming', async () => {
  await withStore(async (store) => {
    const first = await store.create(modelSelection)
    const second = await store.create(modelSelection)
    await store.update(first.id, [
      { id: 'user-1', role: 'user', content: 'Explain local models', createdAt: 1 },
      { id: 'assistant-1', role: 'assistant', content: 'They run on your device.', createdAt: 2 },
    ], null)
    await store.rename(second.id, 'Research notes')

    const chats = await store.list()
    assert.equal(chats.length, 2)
    assert.equal(chats.find((chat) => chat.id === first.id).title, 'Explain local models')
    assert.equal(chats.find((chat) => chat.id === first.id).messageCount, 2)
    assert.equal((await store.get(first.id)).messages[1].content, 'They run on your device.')
    assert.equal((await store.get(second.id)).title, 'Research notes')
  })
})

test('truncates the selected user turn and the model history after it', async () => {
  await withStore(async (store) => {
    const chat = await store.create(modelSelection)
    const messages = [
      { id: 'user-1', role: 'user', content: 'First question', createdAt: 1 },
      { id: 'assistant-1', role: 'assistant', content: 'First answer', createdAt: 2 },
      { id: 'user-2', role: 'user', content: 'Second question', createdAt: 3 },
      { id: 'assistant-2', role: 'assistant', content: 'Second answer', createdAt: 4 },
    ]
    const history = [
      { type: 'system', text: 'Be helpful.' },
      { type: 'user', text: 'First question' },
      { type: 'model', response: 'First answer' },
      { type: 'user', text: 'Second question' },
      { type: 'model', response: 'Second answer' },
    ]
    await store.update(chat.id, messages, history)

    const truncated = await store.truncate(chat.id, 'user-2')
    assert.deepEqual(truncated.messages, messages.slice(0, 2))
    assert.deepEqual(truncated.chatHistory, history.slice(0, 3))
  })
})

test('edits an assistant response in both the saved transcript and GGUF history', async () => {
  await withStore(async (store) => {
    const chat = await store.create(modelSelection)
    const messages = [
      { id: 'user-1', role: 'user', content: 'First question', createdAt: 1 },
      { id: 'assistant-1', role: 'assistant', content: 'First answer', createdAt: 2 },
      { id: 'user-2', role: 'user', content: 'Second question', createdAt: 3 },
      { id: 'assistant-2', role: 'assistant', content: 'Second answer', createdAt: 4 },
    ]
    const history = [
      { type: 'system', text: 'Be helpful.' },
      { type: 'user', text: 'First question' },
      { type: 'model', response: 'First answer' },
      { type: 'user', text: 'Second question' },
      { type: 'model', response: 'Second answer' },
    ]
    await store.update(chat.id, messages, history)

    const updated = await store.updateMessage(chat.id, 'assistant-2', 'Edited answer')
    assert.equal(updated.messages[3].content, 'Edited answer')
    assert.equal(updated.chatHistory[4].response, 'Edited answer')
    assert.equal(updated.chatHistory[2].response, 'First answer')
  })
})

test('rejects editing a response that has no matching model history', async () => {
  await withStore(async (store) => {
    const chat = await store.create(modelSelection)
    await store.update(chat.id, [
      { id: 'user-1', role: 'user', content: 'Question', createdAt: 1 },
      { id: 'assistant-1', role: 'assistant', content: 'Answer', createdAt: 2 },
    ], [{ type: 'system', text: 'Be helpful.' }])

    await assert.rejects(() => store.updateMessage(chat.id, 'assistant-1', 'Edited'), /does not contain this response/)
    assert.equal((await store.get(chat.id)).messages[1].content, 'Answer')
  })
})

test('rejects invalid chat identifiers and titles', async () => {
  await withStore(async (store) => {
    await assert.rejects(() => store.get('../outside'), /Select a valid chat/)
    const chat = await store.create(modelSelection)
    await assert.rejects(() => store.rename(chat.id, '  '), /between 1 and 80 characters/)
    await store.remove(chat.id)
    await assert.rejects(() => store.get(chat.id), /no longer exists/)
  })
})
