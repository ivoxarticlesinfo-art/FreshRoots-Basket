import { Children, isValidElement, useState, type ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Check, Copy } from 'lucide-react'

function getNodeText(value: ReactNode): string {
  return Children.toArray(value).map((child) => {
    if (typeof child === 'string' || typeof child === 'number') return String(child)
    if (isValidElement<{ children?: ReactNode }>(child)) return getNodeText(child.props.children)
    return ''
  }).join('')
}

function looksLikeUnfencedCode(content: string): boolean {
  if (content.includes('```') || content.includes('~~~')) return false
  const lines = content.trim().split('\n')
  const codeLine = /^\s*(?:\/\/|#include\b|import\s|export\s|const\s|let\s|var\s|function\s|async\s+function|class\s|def\s|return\b|public\s|private\s|package\s|using\s|SELECT\b|INSERT\b|CREATE\b|(?:if|for|while|switch)\s*\(|<\/?[\w-]+(?:\s|>)|\w[\w$.[\]]*\s*=\s*.+[;,]?)|^\s*[{}()[\];]+\s*$/i
  if (lines.length === 1) return codeLine.test(lines[0])
  const codeLineCount = lines.filter((line) => codeLine.test(line)).length
  return codeLineCount >= Math.max(2, Math.ceil(lines.length * 0.55))
}

function CodeBlock({ code, language = 'code' }: { code: string; language?: string }) {
  const [copied, setCopied] = useState(false)
  const [copyError, setCopyError] = useState('')

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      setCopyError('')
      window.setTimeout(() => setCopied(false), 1600)
    } catch (error) {
      setCopyError(error instanceof Error ? error.message : 'Clipboard access was denied.')
    }
  }

  return (
    <div className="chat-code-block">
      <div className="chat-code-toolbar">
        <span>{language}</span>
        <button type="button" onClick={() => void copyCode()} aria-label="Copy code">
          {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre><code>{code}</code></pre>
      {copyError && <span className="chat-code-copy-error" role="alert">{copyError}</span>}
    </div>
  )
}

const markdownComponents: Components = {
  pre({ children }) {
    const codeNode = Children.toArray(children)[0]
    const languageClass = isValidElement<{ className?: string }>(codeNode)
      ? codeNode.props.className
      : undefined
    const language = languageClass?.match(/language-([\w+#.-]+)/)?.[1] ?? 'code'
    return <CodeBlock code={getNodeText(children)} language={language} />
  },
  code({ children, className, ...props }) {
    return <code className={className} {...props}>{children}</code>
  },
}

export function ChatMessageBody({ content }: { content: string }) {
  if (looksLikeUnfencedCode(content)) return <CodeBlock code={content} />

  return (
    <div className="chat-markdown-body">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
        {content}
      </ReactMarkdown>
    </div>
  )
}
