import { Document, HeadingLevel, Packer, Paragraph } from 'docx'
import pdfMake from 'pdfmake/build/pdfmake'
import pdfFonts from 'pdfmake/build/vfs_fonts'
import type { PdfDocumentDefinition } from 'pdfmake/build/pdfmake'

export type AssistantExportFormat = 'txt' | 'docx' | 'pdf' | 'png'

export interface PreparedChatExport {
  fileName: string
  mimeType: string
  contentBase64: string
}

const exportMimeTypes: Record<AssistantExportFormat, string> = {
  txt: 'text/plain',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf',
  png: 'image/png',
}

pdfMake.addVirtualFileSystem(pdfFonts)

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunkSize = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize))
  }
  return btoa(binary)
}

function safeBaseName(value: string) {
  const cleaned = value
    .normalize('NFKC')
    .replace(/[<>:"/\\|?*]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '')
    .split('')
    .filter((character) => character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127)
    .join('')
  const baseName = Array.from(cleaned).slice(0, 80).join('')
  return baseName || 'AIYA-response'
}

function createPdf(content: string): Promise<string> {
  const definition: PdfDocumentDefinition = {
    content: content.split(/\r?\n/).map((text) => ({
      text: text || ' ',
      margin: [0, 0, 0, 5],
    })),
    defaultStyle: { font: 'Roboto', fontSize: 11, lineHeight: 1.25 },
    pageMargins: [56, 56, 56, 56],
  }
  return new Promise((resolve, reject) => {
    try {
      pdfMake.createPdf(definition).getBase64(resolve)
    } catch (error) {
      reject(error)
    }
  })
}

function wrapText(context: CanvasRenderingContext2D, text: string, maxWidth: number) {
  const words = text.split(/\s+/)
  const lines: string[] = []
  let line = ''
  for (const word of words) {
    if (context.measureText(word).width > maxWidth) {
      if (line) {
        lines.push(line)
        line = ''
      }
      let longWordLine = ''
      for (const character of word) {
        const candidate = longWordLine + character
        if (context.measureText(candidate).width > maxWidth && longWordLine) {
          lines.push(longWordLine)
          longWordLine = character
        } else {
          longWordLine = candidate
        }
      }
      line = longWordLine
      continue
    }
    const candidate = line ? `${line} ${word}` : word
    if (context.measureText(candidate).width <= maxWidth || !line) {
      line = candidate
    } else {
      lines.push(line)
      line = word
    }
  }
  lines.push(line)
  return lines
}

async function createPng(content: string): Promise<string> {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  if (!context) throw new Error('PNG export is not available in this app window.')
  const width = 1200
  const margin = 72
  const lineHeight = 32
  const maxLines = 850
  const maxTextWidth = width - margin * 2
  const outputLines: string[] = []
  context.font = '22px Inter, Arial, sans-serif'
  for (const sourceLine of content.split(/\r?\n/)) {
    outputLines.push(...wrapText(context, sourceLine, maxTextWidth))
    if (outputLines.length > maxLines) {
      throw new Error('This response is too long for a single PNG. Export it as PDF, Word, or text instead.')
    }
  }
  canvas.width = width
  canvas.height = Math.max(420, margin * 2 + lineHeight * outputLines.length + 76)
  const drawContext = canvas.getContext('2d')
  if (!drawContext) throw new Error('PNG export is not available in this app window.')
  drawContext.fillStyle = '#ffffff'
  drawContext.fillRect(0, 0, canvas.width, canvas.height)
  drawContext.fillStyle = '#26323b'
  drawContext.font = '600 26px Inter, Arial, sans-serif'
  drawContext.fillText('AIYA response', margin, margin + 6)
  drawContext.font = '22px Inter, Arial, sans-serif'
  outputLines.forEach((line, index) => {
    drawContext.fillText(line, margin, margin + 62 + lineHeight * index)
  })
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) resolve(result)
      else reject(new Error('The response could not be rendered as a PNG.'))
    }, 'image/png')
  })
  return toBase64(new Uint8Array(await blob.arrayBuffer()))
}

export async function prepareChatExport(
  content: string,
  title: string,
  format: AssistantExportFormat,
): Promise<PreparedChatExport> {
  if (content.length === 0 || content.length > 1_000_000) {
    throw new Error('Responses must contain between 1 and 1,000,000 characters to export.')
  }

  let contentBase64: string
  switch (format) {
    case 'txt':
      contentBase64 = toBase64(new TextEncoder().encode(content))
      break
    case 'docx': {
      const document = new Document({
        sections: [{
          children: [
            new Paragraph({ text: 'AIYA response', heading: HeadingLevel.HEADING_1 }),
            ...content.split(/\r?\n/).map((text) => new Paragraph({ text })),
          ],
        }],
      })
      contentBase64 = await Packer.toBase64String(document)
      break
    }
    case 'pdf':
      contentBase64 = await createPdf(content)
      break
    case 'png':
      contentBase64 = await createPng(content)
      break
  }
  return {
    fileName: `${safeBaseName(title)}.${format}`,
    mimeType: exportMimeTypes[format],
    contentBase64,
  }
}
