const assert = require('node:assert/strict')
const test = require('node:test')
const { createOllamaClient, normalizeBaseUrl } = require('../computer/ollamaClient.cjs')

test('normalizes Ollama server origins and rejects unsafe URL shapes', () => {
  assert.equal(normalizeBaseUrl(' http://127.0.0.1:11434/ '), 'http://127.0.0.1:11434')
  assert.equal(normalizeBaseUrl('https://models.example.test'), 'https://models.example.test')
  assert.throws(() => normalizeBaseUrl('file:///models'), /HTTP or HTTPS/)
  assert.throws(() => normalizeBaseUrl('http://user:pass@localhost:11434'), /without a path, query, or credentials/)
  assert.throws(() => normalizeBaseUrl('http://localhost:11434/api'), /without a path, query, or credentials/)
})

test('lists and normalizes models returned by the Ollama tags API', async () => {
  let requestedUrl
  const client = createOllamaClient(async (url) => {
    requestedUrl = url.toString()
    return new Response(JSON.stringify({
      models: [
        {
          name: 'qwen3.5:0.8b',
          size: 1322069277,
          details: {
            format: 'gguf',
            family: 'qwen35',
            parameter_size: '752.39M',
            quantization_level: 'Q8_0',
          },
        },
        { name: '', size: -1 },
        null,
      ],
    }), { status: 200 })
  })

  assert.deepEqual(await client.listModels('http://127.0.0.1:11434'), [{
    name: 'qwen3.5:0.8b',
    size: 1322069277,
    format: 'gguf',
    family: 'qwen35',
    parameterSize: '752.39M',
    quantizationLevel: 'Q8_0',
  }])
  assert.equal(requestedUrl, 'http://127.0.0.1:11434/api/tags')
})

test('streams Ollama chat chunks and forwards generation options', async () => {
  let requestBody
  const chunks = [
    '{"message":{"content":"Hel',
    'lo"},"done":false}\n{"message":{"content":"!"},"done":true}\n',
  ]
  const client = createOllamaClient(async (_url, options) => {
    requestBody = JSON.parse(options.body)
    return new Response(new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk))
        controller.close()
      },
    }), { status: 200 })
  })
  const tokens = []

  const result = await client.chat({
    baseUrl: 'http://localhost:11434',
    modelName: 'qwen3.5:0.8b',
    messages: [{ role: 'user', content: 'Say hello' }],
    temperature: 0.4,
    maxTokens: 256,
    signal: new AbortController().signal,
    onToken: (token) => tokens.push(token),
  })

  assert.equal(result, 'Hello!')
  assert.deepEqual(tokens, ['Hello', '!'])
  assert.equal(requestBody.model, 'qwen3.5:0.8b')
  assert.equal(requestBody.options.temperature, 0.4)
  assert.equal(requestBody.options.num_predict, 256)
  assert.equal(requestBody.stream, true)
})

test('preserves image attachments in the Ollama chat message payload', async () => {
  let requestBody
  const image = 'aGVsbG8='
  const client = createOllamaClient(async (_url, options) => {
    requestBody = JSON.parse(options.body)
    return new Response('{"message":{"content":"I see an image"},"done":true}\n', { status: 200 })
  })

  await client.chat({
    baseUrl: 'http://localhost:11434',
    modelName: 'llava:latest',
    messages: [{ role: 'user', content: 'Describe this', images: [image] }],
    temperature: 0.4,
    maxTokens: 256,
    signal: new AbortController().signal,
    onToken: () => {},
  })

  assert.deepEqual(requestBody.messages, [
    { role: 'user', content: 'Describe this', images: [image] },
  ])
})

test('runs Ollama app-control tool calls locally and returns the final response', async () => {
  const requests = []
  const outputs = []
  const client = createOllamaClient(async (_url, options) => {
    const body = JSON.parse(options.body)
    requests.push(body)
    if (requests.length === 1) {
      return new Response(JSON.stringify({
        message: {
          role: 'assistant',
          content: '',
          tool_calls: [{
            function: { name: 'inspect_app', arguments: {} },
          }],
        },
      }), { status: 200 })
    }
    return new Response(JSON.stringify({
      message: { role: 'assistant', content: 'The app is ready.' },
    }), { status: 200 })
  })

  const result = await client.chat({
    baseUrl: 'http://localhost:11434',
    modelName: 'qwen3.5:0.8b',
    messages: [{ role: 'user', content: 'Inspect the selected app.' }],
    temperature: 0.4,
    maxTokens: 256,
    signal: new AbortController().signal,
    onToken: (token) => outputs.push(token),
    tools: [{ type: 'function', function: { name: 'inspect_app' } }],
    onToolCall: async (name, args) => {
      assert.equal(name, 'inspect_app')
      assert.deepEqual(args, {})
      return { controls: [{ name: 'Save' }] }
    },
  })

  assert.equal(result, 'The app is ready.')
  assert.deepEqual(outputs, ['The app is ready.'])
  assert.equal(requests[0].stream, false)
  assert.equal(requests[0].tools[0].function.name, 'inspect_app')
  assert.deepEqual(requests[1].messages.slice(-2), [
    { role: 'assistant', content: '', tool_calls: [{ function: { name: 'inspect_app', arguments: {} } }] },
    { role: 'tool', tool_name: 'inspect_app', content: JSON.stringify({ controls: [{ name: 'Save' }] }) },
  ])
})

test('preloads and unloads selected Ollama models', async () => {
  const calls = []
  const client = createOllamaClient(async (url, options) => {
    calls.push({ url: url.toString(), body: JSON.parse(options.body) })
    return new Response(JSON.stringify({ done: true }), { status: 200 })
  })

  await client.preloadModel('http://localhost:11434', 'gemma2:2b')
  await client.unloadModel('http://localhost:11434', 'gemma2:2b')

  assert.deepEqual(calls, [
    {
      url: 'http://localhost:11434/api/chat',
      body: { model: 'gemma2:2b', stream: false, keep_alive: '5m' },
    },
    {
      url: 'http://localhost:11434/api/generate',
      body: { model: 'gemma2:2b', stream: false, keep_alive: 0 },
    },
  ])
})

test('reports Ollama API and streamed model errors', async () => {
  const httpFailure = createOllamaClient(async () => new Response(
    JSON.stringify({ error: 'model not found' }),
    { status: 404 },
  ))
  await assert.rejects(httpFailure.listModels('http://localhost:11434'), /HTTP 404: model not found/)

  const chatFailure = createOllamaClient(async () => new Response(
    '{"error":"model requires more memory"}\n',
    { status: 200 },
  ))
  await assert.rejects(chatFailure.chat({
    baseUrl: 'http://localhost:11434',
    modelName: 'large-model',
    messages: [{ role: 'user', content: 'Hello' }],
    temperature: 0.7,
    maxTokens: 128,
    signal: new AbortController().signal,
    onToken: () => {},
  }), /model requires more memory/)
})
