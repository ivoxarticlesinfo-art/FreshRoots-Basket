const sampleRate = 16_000
const worker = new Worker(new URL('./speechWorker.ts', import.meta.url), { type: 'module' })
let requestId = 0
const pending = new Map<number, {
  resolve: (text: string) => void
  reject: (error: Error) => void
  onProgress?: (message: string) => void
}>()

worker.addEventListener('message', (event: MessageEvent<{
  id: number
  type: 'progress' | 'result' | 'error'
  message?: string
  text?: string
}>) => {
  const request = pending.get(event.data.id)
  if (!request) return

  if (event.data.type === 'progress') {
    request.onProgress?.(event.data.message ?? 'Preparing offline speech recognition…')
    return
  }

  pending.delete(event.data.id)
  if (event.data.type === 'error') {
    request.reject(new Error(event.data.message ?? 'The audio could not be transcribed.'))
  } else {
    request.resolve(event.data.text ?? '')
  }
})

worker.addEventListener('error', (event) => {
  const error = new Error(event.message || 'The offline speech recognizer could not start.')
  for (const request of pending.values()) request.reject(error)
  pending.clear()
})

export async function transcribeAudioFile(
  file: File,
  onProgress?: (message: string) => void,
): Promise<string> {
  const AudioContextConstructor = window.AudioContext
  if (!AudioContextConstructor || typeof OfflineAudioContext === 'undefined') {
    throw new Error('Audio transcription is not supported on this device.')
  }

  const audioContext = new AudioContextConstructor()
  let audioBuffer: AudioBuffer
  try {
    audioBuffer = await audioContext.decodeAudioData(await file.arrayBuffer())
  } catch (error) {
    throw new Error(error instanceof Error
      ? `AIYA could not decode "${file.name}": ${error.message}`
      : `AIYA could not decode "${file.name}".`)
  } finally {
    await audioContext.close()
  }

  if (audioBuffer.duration > 600) {
    throw new Error('Voice recordings must be 10 minutes or shorter for local transcription.')
  }

  const frameCount = Math.ceil(audioBuffer.duration * sampleRate)
  const offlineContext = new OfflineAudioContext(1, frameCount, sampleRate)
  const source = offlineContext.createBufferSource()
  source.buffer = audioBuffer
  source.connect(offlineContext.destination)
  source.start()
  const resampled = await offlineContext.startRendering()
  const audio = resampled.getChannelData(0).slice()

  const id = ++requestId
  const result = new Promise<string>((resolve, reject) => {
    pending.set(id, { resolve, reject, onProgress })
  })
  worker.postMessage({ id, audio }, [audio.buffer])
  return result
}
