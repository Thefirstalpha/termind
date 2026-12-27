import React, { useMemo, useRef, useState } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Copy, Terminal } from 'lucide-react';

interface AiMarkdownProps {
  content: string;
  onInsertInTerminal?: (command: string) => void;
}

const SHELL_LANGS = new Set(['bash', 'sh', 'shell', 'zsh', 'console', 'cmd', '']);
const REMARK_PLUGINS = [remarkGfm];

const CodeBlock: React.FC<{
  language: string;
  code: string;
  onInsertInTerminal?: (command: string) => void;
}> = ({ language, code, onInsertInTerminal }) => {
  const [copied, setCopied] = useState(false);
  const cleanCode = code.replace(/\n$/, '');
  const isShellLike = SHELL_LANGS.has(language.toLowerCase()) && cleanCode.length > 0 && cleanCode.length < 2000;

  const handleCopy = async () => {
    await window.termind.clipboardWriteText(cleanCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="md-codeblock">
      <div className="md-codeblock-head">
        <span className="mono">{language || 'code'}</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {isShellLike && onInsertInTerminal && (
            <button
              type="button"
              className="md-code-btn"
              title="Insérer cette commande dans le terminal (sans exécuter)"
              onClick={() => onInsertInTerminal(cleanCode)}
            >
              <Terminal size={11} /> Terminal
            </button>
          )}
          <button
            type="button"
            className="md-code-btn"
            title="Copier le bloc de code"
            onClick={() => void handleCopy()}
          >
            {copied ? <Check size={11} color="var(--ok)" /> : <Copy size={11} />}
            {copied ? 'Copié' : 'Copier'}
          </button>
        </div>
      </div>
      <pre>
        <code>{cleanCode}</code>
      </pre>
    </div>
  );
};

const AiMarkdownInner: React.FC<AiMarkdownProps> = ({ content, onInsertInTerminal }) => {
  const insertRef = useRef(onInsertInTerminal);
  insertRef.current = onInsertInTerminal;

  // Keep component identities stable across renders so live metrics ticks never unmount <CodeBlock> and wipe user text selection
  const components = useMemo<Components>(
    () => ({
      pre({ children }) {
        return <>{children}</>;
      },
      code({ className, children, ...rest }) {
        const match = /language-([\w+-]+)/.exec(className || '');
        const text = String(children ?? '');
        const isBlock = Boolean(match) || text.includes('\n');
        if (isBlock) {
          return (
            <CodeBlock
              language={match?.[1] ?? ''}
              code={text}
              onInsertInTerminal={(cmd) => insertRef.current?.(cmd)}
            />
          );
        }
        return (
          <code className="md-inline-code" {...rest}>
            {children}
          </code>
        );
      },
      table({ children }) {
        return (
          <div className="md-table-wrap">
            <table>{children}</table>
          </div>
        );
      },
      a({ href, children }) {
        return (
          <a href={href} target="_blank" rel="noopener noreferrer">
            {children}
          </a>
        );
      },
    }),
    []
  );

  return (
    <div className="ai-markdown">
      <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={components}>
        {content}
      </ReactMarkdown>
    </div>
  );
};

export const AiMarkdown = React.memo(
  AiMarkdownInner,
  (prev, next) => prev.content === next.content
);
