import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { ChatAttachmentKind, ChatAttachmentSummary } from './modelLibrary'

GlobalWorkerOptions.workerSrc = pdfWorkerUrl

const maxFileSize = 30 * 1024 * 1024
const maxAttachmentTextLength = 12_000
const imageMaxDimension = 1440
const imageExtensions = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'heic', 'heif', 'tif', 'tiff'])
const audioExtensions = new Set(['mp3', 'wav', 'm4a', 'aac', 'ogg', 'oga', 'flac', 'opus'])
const videoExtensions = new Set(['mp4', 'mov', 'm4v', 'avi', 'mkv', 'mpeg', 'mpg', '3gp', 'webm'])
const textExtensions = new Set([
  'txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'xml', 'html', 'htm',
  'yaml', 'yml', 'log', 'js', 'jsx', 'ts', 'tsx', 'css', 'scss', 'sql',
  'py', 'java', 'c', 'h', 'cpp', 'hpp', 'rs', 'go', 'sh', 'ps1',
])

export interface PreparedChatAttachment extends ChatAttachmentSummary {
  id: string
  file: File
  text?: string
  imageBase64?: string
  previewUrl?: string
}

function getExtension(name: string) {
  const dot = name.lastIndexOf('.')
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : ''
}

function truncateText(text: string) {
  const normalized = text.replaceAll('\0', '').trim()
  if (normalized.length <= maxAttachmentTextLength) return normalized
  return `${normalized.slice(0, maxAttachmentTextLength)}\n[Attachment text truncated.]`
}

async function extractPdfText(file: File) {
  const loadingTask = getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
  const pdf = await loadingTask.promise
  try {
    if (pdf.numPages > 100) {
      throw new Error('PDFs must contain 100 pages or fewer for chat analysis.')
    }

    const pages: string[] = []
    let remaining = maxAttachmentTextLength
    for (let pageNumber = 1; pageNumber <= pdf.numPages && remaining > 0; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber)
      const content = await page.getTextContent()
      const pageText = content.items
        .flatMap((item) => ('str' in item && typeof item.str === 'string' ? [item.str] : []))
        .join(' ')
        .trim()
      if (!pageText) continue
      pages.push(pageText.slice(0, remaining))
      remaining -= pageText.length
    }

    const extracted = pages.join('\n\n')
    return extracted
      ? truncateText(extracted)
      : ''
  } finally {
    await loadingTask.destroy()
  }
}

function readDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error ?? new Error('The image could not be prepared.'))
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('The image could not be prepared.'))
        return
      }
      resolve(reader.result)
    }
    reader.readAsDataURL(blob)
  })
}

async function prepareImage(file: File) {
  const bitmap = await createImageBitmap(file)
  try {
    const scale = Math.min(1, imageMaxDimension / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('The image could not be prepared on this device.')
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const imageBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob)
        else reject(new Error('The image could not be prepared on this device.'))
      }, 'image/jpeg', 0.82)
    })
    const dataUrl = await readDataUrl(imageBlob)
    return dataUrl.slice(dataUrl.indexOf(',') + 1)
  } finally {
    bitmap.close()
  }
}

export async function prepareChatAttachment(file: File): Promise<PreparedChatAttachment> {
  if (file.size === 0) throw new Error(`${file.name} is empty.`)
  if (file.size > maxFileSize) {
    throw new Error(`${file.name} is larger than the 30 MB chat attachment limit.`)
  }

  const extension = getExtension(file.name)
  const mimeType = file.type || 'application/octet-stream'
  const base = {
    id: crypto.randomUUID(),
    file,
    name: file.name,
    type: mimeType,
    size: file.size,
  }

  if (mimeType.startsWith('image/') || imageExtensions.has(extension)) {
    return {
      ...base,
      kind: 'image',
      imageBase64: await prepareImage(file),
      previewUrl: URL.createObjectURL(file),
    }
  }

  if (mimeType === 'application/pdf' || extension === 'pdf') {
    const text = await extractPdfText(file)
    return {
      ...base,
      kind: 'document',
      text,
      note: text ? undefined : 'No selectable text was found; scanned-page OCR is not available yet.',
    }
  }

  if (mimeType.startsWith('audio/') || audioExtensions.has(extension)) {
    return { ...base, kind: 'audio' }
  }

  if (mimeType.startsWith('video/') || videoExtensions.has(extension)) {
    return {
      ...base,
      kind: 'video',
      note: 'Video analysis is not available yet. Attach an image or audio recording instead.',
    }
  }

  if (mimeType.startsWith('text/') || textExtensions.has(extension)) {
    const text = truncateText(await file.text())
    return {
      ...base,
      kind: 'document',
      text,
      note: text ? undefined : 'This file did not contain readable text.',
    }
  }

  return {
    ...base,
    kind: 'unsupported',
    note: 'AIYA can attach this file, but cannot extract its content yet.',
  }
}

export function getAttachmentContext(attachment: PreparedChatAttachment) {
  if (attachment.text) {
    return `Attachment "${attachment.name}":\n${attachment.text}`
  }
  if (attachment.transcript) {
    return `Audio transcript from "${attachment.name}":\n${attachment.transcript}`
  }
  if (attachment.note) {
    return `Attachment "${attachment.name}" was not analyzed: ${attachment.note}`
  }
  return ''
}

export function toAttachmentSummary(attachment: PreparedChatAttachment): ChatAttachmentSummary {
  return {
    name: attachment.name,
    type: attachment.type,
    size: attachment.size,
    kind: attachment.kind,
    ...(attachment.transcript ? { transcript: attachment.transcript } : {}),
    ...(attachment.note ? { note: attachment.note } : {}),
  }
}

export function getAttachmentKindLabel(kind: ChatAttachmentKind) {
  switch (kind) {
    case 'document': return 'Document'
    case 'image': return 'Image'
    case 'audio': return 'Audio'
    case 'video': return 'Video'
    case 'unsupported': return 'Unsupported'
  }
}
