import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers'

const modelId = 'onnx-community/whisper-tiny'
let transcriberPromise: Promise<AutomaticSpeechRecognitionPipeline> | undefined

interface WorkerRequest {
  id: number
  audio: Float32Array
}

interface WorkerScope {
  addEventListener(type: 'message', listener: (event: MessageEvent<WorkerRequest>) => void): void
  postMessage(message: unknown): void
}

const workerScope = self as unknown as WorkerScope

function getTranscriber(id: number) {
  if (!transcriberPromise) {
    env.allowLocalModels = false
    env.useBrowserCache = true
    transcriberPromise = pipeline('automatic-speech-recognition', modelId, {
      dtype: 'q4',
      progress_callback: (status) => {
        const info = status as { file?: string; progress?: number; status?: string }
        const progress = Number.isFinite(info.progress) ? ` ${Math.round(info.progress!)}%` : ''
        const file = info.file ? ` ${info.file}` : ''
        workerScope.postMessage({
          id,
          type: 'progress',
          message: `Downloading local speech model${file}${progress}…`,
        })
      },
    })
  }
  return transcriberPromise
}

workerScope.addEventListener('message', async ({ data }) => {
  try {
    workerScope.postMessage({ id: data.id, type: 'progress', message: 'Loading local speech model…' })
    const transcriber = await getTranscriber(data.id)
    workerScope.postMessage({ id: data.id, type: 'progress', message: 'Transcribing audio on this device…' })
    const result = await transcriber(data.audio, { chunk_length_s: 30, stride_length_s: 5 })
    const text = typeof result === 'object' && result !== null && 'text' in result
      ? result.text
      : ''
    workerScope.postMessage({ id: data.id, type: 'result', text: typeof text === 'string' ? text.trim() : '' })
  } catch (error) {
    transcriberPromise = undefined
    workerScope.postMessage({
      id: data.id,
      type: 'error',
      message: error instanceof Error ? error.message : 'Local audio transcription failed.',
    })
  }
})
