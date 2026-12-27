import React, { useEffect, useRef, useState } from 'react';
import { EditorState, type Extension } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import { StreamLanguage, bracketMatching, indentOnInput } from '@codemirror/language';
import { oneDark } from '@codemirror/theme-one-dark';
import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { python } from '@codemirror/lang-python';
import { yaml } from '@codemirror/lang-yaml';
import { xml } from '@codemirror/lang-xml';
import { css } from '@codemirror/lang-css';
import { sql } from '@codemirror/lang-sql';
import { markdown } from '@codemirror/lang-markdown';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import { nginx } from '@codemirror/legacy-modes/mode/nginx';
import { dockerFile } from '@codemirror/legacy-modes/mode/dockerfile';
import { properties } from '@codemirror/legacy-modes/mode/properties';
import { toml } from '@codemirror/legacy-modes/mode/toml';
import { Check, Loader2, RefreshCw, Save } from 'lucide-react';

interface FileEditorProps {
  sessionId: string;
  filePath: string;
  initialContent: string;
  onDirtyChange: (dirty: boolean) => void;
  onNotify: (msg: string, tone?: 'ok' | 'error' | 'info') => void;
}

function detectLanguageExtension(filePath: string): Extension[] {
  const lower = filePath.toLowerCase();
  const base = lower.split('/').pop() || '';
  if (base === 'dockerfile' || base.startsWith('dockerfile.')) return [StreamLanguage.define(dockerFile)];
  if (lower.includes('nginx') || base.endsWith('.nginx')) return [StreamLanguage.define(nginx)];
  if (/\.(ts|tsx)$/.test(base)) return [javascript({ typescript: true, jsx: base.endsWith('x') })];
  if (/\.(js|mjs|cjs|jsx)$/.test(base)) return [javascript({ jsx: base.endsWith('x') })];
  if (base.endsWith('.json')) return [json()];
  if (base.endsWith('.py')) return [python()];
  if (/\.(ya?ml)$/.test(base)) return [yaml()];
  if (/\.(xml|html|htm|svg)$/.test(base)) return [xml()];
  if (base.endsWith('.css')) return [css()];
  if (base.endsWith('.sql')) return [sql()];
  if (base.endsWith('.md')) return [markdown()];
  if (/\.(sh|bash|zsh|profile|bashrc|zshrc)$/.test(base)) return [StreamLanguage.define(shell)];
  if (base.endsWith('.toml')) return [StreamLanguage.define(toml)];
  if (/\.(conf|ini|cfg|service|timer|socket|env|properties)$/.test(base) || base === 'sshd_config') {
    return [StreamLanguage.define(properties)];
  }
  return [];
}

export const FileEditor: React.FC<FileEditorProps> = ({
  sessionId,
  filePath,
  initialContent,
  onDirtyChange,
  onNotify,
}) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const savedContentRef = useRef(initialContent);

  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  const saveFile = async () => {
    const view = viewRef.current;
    if (!view || saving) return;
    const text = view.state.doc.toString();
    setSaving(true);
    try {
      await window.termind.sftpWriteFile(sessionId, filePath, text);
      savedContentRef.current = text;
      setDirty(false);
      onDirtyChange(false);
      setJustSaved(true);
      setTimeout(() => setJustSaved(false), 1800);
      onNotify(`Enregistré sur le serveur : ${filePath}`, 'ok');
    } catch (err) {
      onNotify(`Erreur sauvegarde : ${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  const saveRef = useRef(saveFile);
  saveRef.current = saveFile;

  const reloadFile = async () => {
    setReloading(true);
    try {
      const res = await window.termind.sftpReadFile(sessionId, filePath);
      savedContentRef.current = res.content;
      const view = viewRef.current;
      if (view) {
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: res.content },
        });
      }
      setDirty(false);
      onDirtyChange(false);
    } catch (err) {
      onNotify(`Erreur rechargement : ${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      setReloading(false);
    }
  };

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;

    const saveKeyBinding = keymap.of([
      {
        key: 'Mod-s',
        run: () => {
          void saveRef.current();
          return true;
        },
      },
    ]);

    const state = EditorState.create({
      doc: initialContent,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        history(),
        bracketMatching(),
        indentOnInput(),
        highlightSelectionMatches(),
        oneDark,
        ...detectLanguageExtension(filePath),
        saveKeyBinding,
        keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, indentWithTab]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            const isChanged = update.state.doc.toString() !== savedContentRef.current;
            setDirty(isChanged);
            onDirtyChange(isChanged);
          }
        }),
        EditorView.theme({
          '&': { height: '100%', backgroundColor: '#0b1019' },
          '.cm-gutters': { backgroundColor: '#090e16', borderRight: '1px solid rgba(148,163,184,0.12)' },
        }),
      ],
    });

    const view = new EditorView({ state, parent: el });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [sessionId, filePath]);

  return (
    <div className="editor-container">
      <div className="editor-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minInlineSize: 0 }}>
          <span className="mono trunc" style={{ fontSize: 12, color: 'var(--text-primary)' }}>
            {filePath}
          </span>
          {dirty && <span className="badge badge-warn">Modifié</span>}
          {justSaved && (
            <span className="badge badge-ok">
              <Check size={11} /> Sauvegardé
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void reloadFile()}
            disabled={reloading}
            title="Recharger depuis le serveur"
          >
            <RefreshCw size={12} className={reloading ? 'spin' : ''} /> Recharger
          </button>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={() => void saveFile()}
            disabled={saving || !dirty}
            title="Enregistrer sur le serveur (Ctrl+S)"
          >
            {saving ? <Loader2 size={12} className="spin" /> : <Save size={12} />}
            Enregistrer (Ctrl+S)
          </button>
        </div>
      </div>

      <div ref={hostRef} className="editor-body" />
    </div>
  );
};
