declare module 'pdfmake/build/pdfmake' {
  export interface PdfDocumentDefinition {
    content: Array<{ text: string; margin: [number, number, number, number] }>
    defaultStyle: { font: string; fontSize: number; lineHeight: number }
    pageMargins: [number, number, number, number]
  }

  const pdfMake: {
    addVirtualFileSystem: (vfs: Record<string, string>) => void
    createPdf: (definition: PdfDocumentDefinition) => {
      getBase64: (callback: (base64: string) => void) => void
    }
  }

  export default pdfMake
}

declare module 'pdfmake/build/vfs_fonts' {
  const virtualFileSystem: Record<string, string>
  export default virtualFileSystem
}
