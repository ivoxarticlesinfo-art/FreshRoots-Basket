function normalizeBaseUrl(value) {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > 2048) {
    throw new Error('Enter an Ollama server address.')
  }

  let url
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

function getErrorDetail(responseText) {
  if (!responseText) return ''

  try {
    const parsed = JSON.parse(responseText)
    if (typeof parsed.error === 'string') return parsed.error.slice(0, 500)
  } catch {
    return responseText.slice(0, 500)
  }

  return responseText.slice(0, 500)
}

function createOllamaClient(fetchImpl) {
  if (typeof fetchImpl !== 'function') throw new TypeError('An HTTP fetch implementation is required.')

  async function request(baseUrl, pathname, options = {}) {
    const base = normalizeBaseUrl(baseUrl)
    const controller = options.signal ? undefined : new AbortController()
    const signal = options.signal ?? controller.signal
    const timeoutMs = options.timeoutMs ?? 10000
    const fetchOptions = { ...options, signal }
    delete fetchOptions.timeoutMs
    const timeout = controller ? setTimeout(() => controller.abort(), timeoutMs) : undefined

    let response
    try {
      response = await fetchImpl(new URL(pathname, `${base}/`), fetchOptions)
    } catch (error) {
      if (controller?.signal.aborted) {
        throw new Error(`Connecting to Ollama at ${base} timed out.`)
      }
      if (signal.aborted) throw error
      const detail = error instanceof Error ? ` ${error.message}` : ''
      throw new Error(`Could not connect to Ollama at ${base}.${detail}`)
    } finally {
      if (timeout) clearTimeout(timeout)
    }

    if (!response.ok) {
      const detail = getErrorDetail(await response.text())
      throw new Error(`Ollama at ${base} returned HTTP ${response.status}${detail ? `: ${detail}` : '.'}`)
    }
    return response
  }

  async function listModels(baseUrl) {
    const response = await request(baseUrl, '/api/tags')
    let payload
    try {
      payload = await response.json()
    } catch {
      throw new Error('Ollama returned an invalid model list.')
    }

    if (typeof payload !== 'object' || payload === null || !Array.isArray(payload.models)) {
      throw new Error('Ollama returned an invalid model list.')
    }

    return payload.models.flatMap((model) => {
      if (typeof model !== 'object' || model === null) return []
      const name = typeof model.name === 'string' ? model.name : model.model
      if (typeof name !== 'string' || name.trim().length === 0) return []
      const details = typeof model.details === 'object' && model.details !== null ? model.details : {}
      return [{
        name,
        size: Number.isFinite(model.size) && model.size >= 0 ? model.size : 0,
        format: typeof details.format === 'string' ? details.format : '',
        family: typeof details.family === 'string' ? details.family : '',
        parameterSize: typeof details.parameter_size === 'string' ? details.parameter_size : '',
        quantizationLevel: typeof details.quantization_level === 'string' ? details.quantization_level : '',
      }]
    })
  }

  async function preloadModel(baseUrl, modelName) {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 300000)
    try {
      const response = await request(baseUrl, '/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: modelName, stream: false, keep_alive: '5m' }),
        signal: controller.signal,
      })
      let payload
      try {
        payload = await response.json()
      } catch {
        throw new Error('Ollama could not confirm that the model was loaded.')
      }
      if (typeof payload.error === 'string') throw new Error(payload.error)
    } catch (error) {
      if (controller.signal.aborted) {
        throw new Error(`Ollama did not finish loading "${modelName}" within five minutes.`)
      }
      throw error
    } finally {
      clearTimeout(timeout)
    }
  }

  async function unloadModel(baseUrl, modelName) {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 30000)
    try {
      const response = await request(baseUrl, '/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: modelName, stream: false, keep_alive: 0 }),
        signal: controller.signal,
      })
      let payload
      try {
        payload = await response.json()
      } catch {
        throw new Error('Ollama could not confirm that the model was unloaded.')
      }
      if (typeof payload.error === 'string') throw new Error(payload.error)
    } catch (error) {
      if (controller.signal.aborted) {
        throw new Error(`Ollama did not finish unloading "${modelName}" within 30 seconds.`)
      }
      throw error
    } finally {
      clearTimeout(timeout)
    }
  }

  async function chat({ baseUrl, modelName, messages, temperature, maxTokens, signal, onToken, tools, onToolCall }) {
    if (tools) {
      if (!Array.isArray(tools) || typeof onToolCall !== 'function') {
        throw new Error('Ollama app-control tools are not configured correctly.')
      }
      let toolMessages = [...messages]
      for (let turn = 0; turn < 8; turn += 1) {
        const response = await request(baseUrl, '/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: modelName,
            messages: toolMessages,
            tools,
            stream: false,
            keep_alive: '5m',
            options: { temperature, num_predict: maxTokens },
          }),
          signal,
        })
        let payload
        try {
          payload = await response.json()
        } catch {
          throw new Error('Ollama returned an invalid tool-call response.')
        }
        if (!payload || typeof payload !== 'object') {
          throw new Error('Ollama returned an invalid tool-call response.')
        }
        if (typeof payload.error === 'string') throw new Error(payload.error)
        const message = payload.message
        if (
          !message
          || typeof message !== 'object'
          || (message.content !== undefined && typeof message.content !== 'string')
        ) {
          throw new Error('Ollama returned an invalid tool-call response.')
        }
        const content = message.content ?? ''
        const calls = message.tool_calls ?? []
        if (!Array.isArray(calls)) throw new Error('Ollama returned an invalid tool-call list.')
        if (calls.length === 0) {
          if (content) onToken(content)
          return content
        }
        toolMessages.push(message)
        for (const call of calls) {
          const name = call?.function?.name
          const args = call?.function?.arguments
          if (
            typeof name !== 'string'
            || !args
            || typeof args !== 'object'
            || Array.isArray(args)
          ) {
            throw new Error('Ollama returned an invalid app-control tool call.')
          }
          const result = await onToolCall(name, args)
          toolMessages.push({
            role: 'tool',
            tool_name: name,
            content: JSON.stringify(result),
          })
        }
      }
      throw new Error('Ollama exceeded the eight-step app-control tool limit.')
    }

    const response = await request(baseUrl, '/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: modelName,
        messages,
        stream: true,
        keep_alive: '5m',
        options: { temperature, num_predict: maxTokens },
      }),
      signal,
    })

    if (!response.body) throw new Error('Ollama returned an empty chat response.')
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let text = ''

    function consumeLine(line) {
      if (!line.trim()) return
      let event
      try {
        event = JSON.parse(line)
      } catch {
        throw new Error('Ollama returned an invalid chat response.')
      }

      if (typeof event.error === 'string') throw new Error(event.error)
      const token = event.message?.content
      if (typeof token === 'string' && token.length > 0) {
        text += token
        onToken(token)
      }
    }

    try {
      while (true) {
        const { done, value } = await reader.read()
        buffer += decoder.decode(value, { stream: !done })
        let newlineIndex = buffer.indexOf('\n')
        while (newlineIndex >= 0) {
          consumeLine(buffer.slice(0, newlineIndex))
          buffer = buffer.slice(newlineIndex + 1)
          newlineIndex = buffer.indexOf('\n')
        }
        if (done) break
      }
      consumeLine(buffer)
      return text
    } catch (error) {
      try {
        await reader.cancel()
      } catch (cancelError) {
        console.error('Could not stop the Ollama chat response stream:', cancelError)
      }
      throw error
    } finally {
      reader.releaseLock()
    }
  }

  return { listModels, preloadModel, unloadModel, chat }
}

module.exports = { createOllamaClient, normalizeBaseUrl }
