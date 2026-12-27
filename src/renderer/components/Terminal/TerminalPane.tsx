import React, { useEffect, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { SearchAddon } from '@xterm/addon-search';
import '@xterm/xterm/css/xterm.css';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';

interface TerminalPaneProps {
  sessionId: string;
  terminalId: string;
  visible: boolean;
  fontSize?: number;
}

export const TerminalPane: React.FC<TerminalPaneProps> = ({
  sessionId,
  terminalId,
  visible,
  fontSize = 13.5,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const searchRef = useRef<SearchAddon | null>(null);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const term = new Terminal({
      cursorBlink: true,
      cursorStyle: 'bar',
      fontSize,
      fontFamily: "'Cascadia Code', 'JetBrains Mono', 'Fira Code', Consolas, monospace",
      lineHeight: 1.25,
      scrollback: 6000,
      allowProposedApi: true,
      theme: {
        background: '#070b11',
        foreground: '#e2e8f0',
        cursor: '#22d3ee',
        cursorAccent: '#070b11',
        selectionBackground: 'rgba(34, 211, 238, 0.28)',
        black: '#0f172a',
        red: '#fb7185',
        green: '#34d399',
        yellow: '#fbbf24',
        blue: '#38bdf8',
        magenta: '#c084fc',
        cyan: '#22d3ee',
        white: '#e2e8f0',
        brightBlack: '#475569',
        brightRed: '#fda4af',
        brightGreen: '#6ee7b7',
        brightYellow: '#fde68a',
        brightBlue: '#7dd3fc',
        brightMagenta: '#d8b4fe',
        brightCyan: '#67e8f9',
        brightWhite: '#f8fafc',
      },
    });

    const fit = new FitAddon();
    const search = new SearchAddon();
    term.loadAddon(fit);
    term.loadAddon(search);
    term.loadAddon(new WebLinksAddon());
    term.open(el);

    termRef.current = term;
    fitRef.current = fit;
    searchRef.current = search;

    const safeFit = () => {
      try {
        if (el.clientWidth > 30 && el.clientHeight > 30) {
          fit.fit();
          void window.termind.resizeTerminal(sessionId, terminalId, term.cols, term.rows);
        }
      } catch {
        // ignore layout transition
      }
    };

    requestAnimationFrame(safeFit);

    const dataDisposable = term.onData((data) => {
      void window.termind.writeTerminal(sessionId, terminalId, data);
    });

    term.attachCustomKeyEventHandler((ev) => {
      if (ev.type === 'keydown') {
        const k = ev.key.toLowerCase();
        // Let Termind global shortcuts (AI, Logs, Macros, Ctrl+Alt+* custom macros) bubble cleanly without sending escape codes to bash
        if (ev.ctrlKey && ev.shiftKey && (k === 'a' || k === 'l' || k === 'm')) {
          return false;
        }
        if (ev.ctrlKey && ev.altKey && !['control', 'alt', 'shift', 'meta'].includes(k)) {
          return false;
        }
        if (ev.ctrlKey && ev.shiftKey && k === 'f') {
          setSearchOpen((prev) => !prev);
          setTimeout(() => searchInputRef.current?.focus(), 20);
          return false;
        }
        if (ev.ctrlKey && ev.shiftKey && k === 'c') {
          const sel = term.getSelection();
          if (sel) void navigator.clipboard.writeText(sel);
          return false;
        }
        if (ev.ctrlKey && ev.shiftKey && k === 'v') {
          void navigator.clipboard.readText().then((txt) => {
            if (txt) void window.termind.writeTerminal(sessionId, terminalId, txt);
          });
          return false;
        }
      }
      return true;
    });

    const unsubData = window.termind.onTerminalData((ev) => {
      if (ev.sessionId === sessionId && ev.terminalId === terminalId) {
        term.write(ev.data);
      }
    });

    const unsubExit = window.termind.onTerminalExit((ev) => {
      if (ev.sessionId === sessionId && ev.terminalId === terminalId) {
        term.writeln('\r\n\x1b[90m[Session terminal terminée]\x1b[0m');
      }
    });

    const observer = new ResizeObserver(() => safeFit());
    observer.observe(el);

    return () => {
      observer.disconnect();
      unsubData();
      unsubExit();
      dataDisposable.dispose();
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
      searchRef.current = null;
    };
  }, [sessionId, terminalId]);

  useEffect(() => {
    if (termRef.current) {
      termRef.current.options.fontSize = fontSize;
      try {
        fitRef.current?.fit();
      } catch {
        // ignore
      }
    }
  }, [fontSize]);

  useEffect(() => {
    if (visible && fitRef.current && termRef.current) {
      requestAnimationFrame(() => {
        try {
          fitRef.current?.fit();
          termRef.current?.focus();
          if (termRef.current) {
            void window.termind.resizeTerminal(
              sessionId,
              terminalId,
              termRef.current.cols,
              termRef.current.rows
            );
          }
        } catch {
          // ignore
        }
      });
    }
  }, [visible, sessionId, terminalId]);

  return (
    <div
      style={{
        display: visible ? 'block' : 'none',
        width: '100%',
        height: '100%',
        position: 'relative',
      }}
    >
      {searchOpen && (
        <div className="terminal-search-bar">
          <Search size={13} color="var(--text-muted)" />
          <input
            ref={searchInputRef}
            className="input-box"
            style={{ width: 190, height: 24, fontSize: 12 }}
            placeholder="Rechercher dans le terminal..."
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              searchRef.current?.findNext(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                if (e.shiftKey) searchRef.current?.findPrevious(searchQuery);
                else searchRef.current?.findNext(searchQuery);
              } else if (e.key === 'Escape') {
                setSearchOpen(false);
                termRef.current?.focus();
              }
            }}
          />
          <button
            type="button"
            className="icon-btn"
            style={{ width: 22, height: 22 }}
            onClick={() => searchRef.current?.findPrevious(searchQuery)}
            title="Précédent"
          >
            <ChevronUp size={13} />
          </button>
          <button
            type="button"
            className="icon-btn"
            style={{ width: 22, height: 22 }}
            onClick={() => searchRef.current?.findNext(searchQuery)}
            title="Suivant"
          >
            <ChevronDown size={13} />
          </button>
          <button
            type="button"
            className="icon-btn"
            style={{ width: 22, height: 22 }}
            onClick={() => {
              setSearchOpen(false);
              termRef.current?.focus();
            }}
            title="Fermer"
          >
            <X size={13} />
          </button>
        </div>
      )}
      <div ref={containerRef} className="terminal-instance" />
    </div>
  );
};
