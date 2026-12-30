import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowUp,
  Download,
  FileCode2,
  FilePlus,
  FileText,
  Folder,
  FolderPlus,
  Home,
  Link2,
  Loader2,
  RefreshCw,
  Terminal as TerminalIcon,
  Trash2,
  Upload,
} from 'lucide-react';
import type { SftpEntry } from '../../../shared/types';
import { formatBytes, splitFilename } from '../../utils/format';
import { ConfirmDialog } from '../Modals/ConfirmDialog';

interface SftpExplorerProps {
  sessionId: string;
  terminalCwd: string;
  syncEnabled: boolean;
  width?: number;
  sftpOnly?: boolean;
  fullWidth?: boolean;
  onToggleSync: () => void;
  onOpenFile: (entry: SftpEntry) => void;
  onSyncTerminalToDir: (dirPath: string) => void;
  onNotify: (msg: string, tone?: 'ok' | 'error' | 'info') => void;
}

export const SftpExplorer: React.FC<SftpExplorerProps> = ({
  sessionId,
  terminalCwd,
  syncEnabled,
  width,
  sftpOnly = false,
  fullWidth = false,
  onToggleSync,
  onOpenFile,
  onSyncTerminalToDir,
  onNotify,
}) => {
  const [currentPath, setCurrentPath] = useState(terminalCwd || '/');
  const [pathInput, setPathInput] = useState(terminalCwd || '/');
  const [entries, setEntries] = useState<SftpEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showHidden, setShowHidden] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [inlineAction, setInlineAction] = useState<'mkdir' | 'newfile' | null>(null);
  const [inlineValue, setInlineValue] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<SftpEntry | null>(null);

  const loadDir = useCallback(
    async (targetPath: string) => {
      setLoading(true);
      setError('');
      try {
        const res = await window.termind.sftpList(sessionId, targetPath);
        setCurrentPath(res.path);
        setPathInput(res.path);
        setEntries(res.entries);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [sessionId]
  );

  useEffect(() => {
    void loadDir(terminalCwd || '.');
  }, [sessionId]);

  // Follow terminal CWD when sync is enabled (MobaXterm-style!)
  useEffect(() => {
    if (syncEnabled && terminalCwd && terminalCwd !== currentPath) {
      void loadDir(terminalCwd);
    }
  }, [syncEnabled, terminalCwd]);

  const navigateUp = () => {
    if (currentPath === '/') return;
    const parent = currentPath.replace(/\/[^/]+\/?$/, '') || '/';
    void loadDir(parent);
  };

  const handleUploadDialog = async () => {
    try {
      const res = await window.termind.sftpUploadDialog(sessionId, currentPath);
      if (res.uploaded.length > 0) {
        onNotify(`${res.uploaded.length} fichier(s) téléversé(s) vers ${currentPath}`, 'ok');
        void loadDir(currentPath);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleDownload = async (entry: SftpEntry) => {
    try {
      const res = await window.termind.sftpDownloadDialog(sessionId, entry.path, entry.name);
      if (res.savedPath) {
        onNotify(`Téléchargé : ${entry.name}`, 'ok');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleCreateInline = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = inlineValue.trim();
    if (!name) return;
    const fullPath = `${currentPath.replace(/\/$/, '')}/${name}`;
    try {
      if (inlineAction === 'mkdir') {
        await window.termind.sftpMkdir(sessionId, fullPath);
        onNotify(`Dossier créé : ${name}`, 'ok');
      } else if (inlineAction === 'newfile') {
        await window.termind.sftpWriteFile(sessionId, fullPath, '');
        onNotify(`Fichier créé : ${name}`, 'ok');
      }
      setInlineAction(null);
      setInlineValue('');
      void loadDir(currentPath);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await window.termind.sftpDelete(sessionId, deleteTarget.path, deleteTarget.isDirectory);
      onNotify(`Supprimé : ${deleteTarget.name}`, 'ok');
      setDeleteTarget(null);
      void loadDir(currentPath);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), 'error');
      setDeleteTarget(null);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const files = [...e.dataTransfer.files];
    const localPaths: string[] = [];
    for (const f of files) {
      const maybePath = window.termind.getLocalFilePath(f);
      if (maybePath) localPaths.push(maybePath);
    }
    if (localPaths.length === 0) {
      onNotify('Utilisez le bouton Téléverser pour transférer des fichiers locaux.', 'info');
      return;
    }
    try {
      const res = await window.termind.sftpUploadLocalPaths(sessionId, localPaths, currentPath);
      onNotify(`${res.uploaded.length} fichier(s) envoyé(s) par glisser-déposer.`, 'ok');
      void loadDir(currentPath);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const visibleEntries = entries.filter((e) => showHidden || !e.name.startsWith('.'));

  return (
    <section
      className={`sftp-pane ${dragOver ? 'drag-over' : ''}`}
      style={
        fullWidth
          ? { flex: 1, width: 'auto', minWidth: 0, borderRight: 'none' }
          : width
            ? { width }
            : undefined
      }
      aria-label="Explorateur de fichiers SFTP"
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDrop}
    >
      <div className="sftp-toolbar">
        <span style={{ fontSize: 11.5, fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase', color: 'var(--text-secondary)' }}>
          {sftpOnly ? 'Stockage SFTP' : 'SFTP'}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          {!sftpOnly && (
            <>
              <button
                type="button"
                className={`icon-btn ${syncEnabled ? 'active' : ''}`}
                onClick={onToggleSync}
                title={
                  syncEnabled
                    ? 'Suivi du dossier terminal activé'
                    : 'Activer la synchronisation automatique avec le terminal'
                }
                aria-label="Synchroniser SFTP avec le terminal"
              >
                <Link2 size={14} />
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={() => onSyncTerminalToDir(currentPath)}
                title="Ouvrir ce dossier dans le terminal (cd)"
                aria-label="Exécuter cd vers ce dossier dans le terminal"
              >
                <TerminalIcon size={13} />
              </button>
            </>
          )}
          <button
            type="button"
            className="icon-btn"
            onClick={() => {
              setInlineAction('newfile');
              setInlineValue('');
            }}
            title="Nouveau fichier"
            aria-label="Nouveau fichier"
          >
            <FilePlus size={14} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => {
              setInlineAction('mkdir');
              setInlineValue('');
            }}
            title="Nouveau dossier"
            aria-label="Nouveau dossier"
          >
            <FolderPlus size={14} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={handleUploadDialog}
            title="Téléverser un fichier local"
            aria-label="Téléverser un fichier"
          >
            <Upload size={14} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => void loadDir(currentPath)}
            title="Rafraîchir"
            aria-label="Rafraîchir le répertoire"
          >
            <RefreshCw size={13} className={loading ? 'spin' : ''} />
          </button>
        </div>
      </div>

      <form
        className="sftp-pathbar"
        onSubmit={(e) => {
          e.preventDefault();
          void loadDir(pathInput);
        }}
      >
        <button
          type="button"
          className="icon-btn"
          style={{ width: 24, height: 24 }}
          onClick={navigateUp}
          title="Dossier parent"
          aria-label="Dossier parent"
        >
          <ArrowUp size={13} />
        </button>
        <button
          type="button"
          className="icon-btn"
          style={{ width: 24, height: 24 }}
          onClick={() => void loadDir('.')}
          title="Dossier personnel (~)"
          aria-label="Dossier personnel"
        >
          <Home size={13} />
        </button>
        <input
          className="input-box mono"
          style={{ height: 25, fontSize: 11.5 }}
          value={pathInput}
          onChange={(e) => setPathInput(e.target.value)}
          aria-label="Chemin SFTP"
        />
      </form>

      {inlineAction && (
        <form
          onSubmit={handleCreateInline}
          style={{
            padding: '6px 10px',
            borderBottom: '1px solid var(--border)',
            display: 'flex',
            gap: 5,
            background: 'var(--bg-card)',
          }}
        >
          <input
            className="input-box mono"
            style={{ height: 25, fontSize: 11.5 }}
            placeholder={inlineAction === 'mkdir' ? 'Nom du dossier...' : 'Nom du fichier...'}
            value={inlineValue}
            onChange={(e) => setInlineValue(e.target.value)}
            autoFocus
            onKeyDown={(e) => {
              if (e.key === 'Escape') setInlineAction(null);
            }}
          />
          <button type="submit" className="btn btn-sm btn-primary">
            Créer
          </button>
        </form>
      )}

      <div className="sftp-list">
        {error && (
          <div style={{ padding: 10, color: 'var(--crit)', fontSize: 12 }}>
            Erreur SFTP : {error}
          </div>
        )}

        {loading && entries.length === 0 ? (
          <div style={{ padding: 16, display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-muted)' }}>
            <Loader2 size={14} className="spin" /> Chargement...
          </div>
        ) : visibleEntries.length === 0 ? (
          <div style={{ padding: 18, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12 }}>
            Répertoire vide. Glissez un fichier ici pour le téléverser.
          </div>
        ) : (
          visibleEntries.map((entry) => {
            const { base, ext } = splitFilename(entry.name);
            return (
              <div
                key={entry.path}
                className="sftp-row"
                role="button"
                tabIndex={0}
                onClick={() => {
                  if (entry.isDirectory) void loadDir(entry.path);
                  else onOpenFile(entry);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    if (entry.isDirectory) void loadDir(entry.path);
                    else onOpenFile(entry);
                  }
                }}
                title={`${entry.path} (${entry.permissions} • ${entry.owner}:${entry.group})`}
              >
                {entry.isDirectory ? (
                  <Folder size={14} color="#38bdf8" style={{ flexShrink: 0 }} />
                ) : /\.(conf|yml|yaml|json|sh|py|ts|js|service|env|sql)$/i.test(entry.name) ? (
                  <FileCode2 size={14} color="#22d3ee" style={{ flexShrink: 0 }} />
                ) : (
                  <FileText size={14} color="var(--text-secondary)" style={{ flexShrink: 0 }} />
                )}

                <span className="filename-trunc" style={{ flex: 1 }}>
                  <span>{entry.isDirectory ? entry.name : base}</span>
                  {!entry.isDirectory && ext}
                </span>

                <span className="sftp-row-meta num">
                  {entry.isDirectory ? '' : formatBytes(entry.size, 0)}
                </span>

                <div className="sftp-row-actions" onClick={(e) => e.stopPropagation()}>
                  {!entry.isDirectory && (
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ width: 22, height: 22 }}
                      title="Télécharger"
                      aria-label={`Télécharger ${entry.name}`}
                      onClick={() => void handleDownload(entry)}
                    >
                      <Download size={12} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="icon-btn danger"
                    style={{ width: 22, height: 22 }}
                    title="Supprimer"
                    aria-label={`Supprimer ${entry.name}`}
                    onClick={() => setDeleteTarget(entry)}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      <div
        style={{
          padding: '6px 10px',
          borderTop: '1px solid var(--border)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontSize: 11,
          color: 'var(--text-muted)',
        }}
      >
        <span>{visibleEntries.length} élément(s)</span>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={showHidden}
            onChange={(e) => setShowHidden(e.target.checked)}
          />
          Cachés (.*)
        </label>
      </div>

      <ConfirmDialog
        open={deleteTarget !== null}
        danger
        title="Supprimer sur le serveur distant"
        message={
          deleteTarget
            ? `Confirmer la suppression définitive de ${deleteTarget.isDirectory ? 'ce dossier et tout son contenu' : 'ce fichier'} : ${deleteTarget.path} ?`
            : ''
        }
        confirmLabel="Supprimer"
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </section>
  );
};
