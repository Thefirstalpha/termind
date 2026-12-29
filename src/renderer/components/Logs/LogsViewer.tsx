import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  Copy,
  Download,
  FileText,
  FolderOpen,
  Info,
  ScrollText,
  Search,
  Shield,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import type { LogCategory, LogEntry, LogLevel } from '../../../shared/types';

interface LogsViewerProps {
  logs: LogEntry[];
  activeSessionId: string | null;
  initialSelectedLogId?: string | null;
  onClear: () => void;
  onClose?: () => void;
  onNotify: (msg: string, tone?: 'ok' | 'error' | 'info') => void;
}

const CATEGORY_LABELS: Record<LogCategory | 'all', string> = {
  all: 'Toutes catégories',
  command: 'Commandes',
  ssh: 'SSH',
  ai: 'Copilote IA',
  sftp: 'SFTP',
  admin: 'Admin',
  security: 'Sécurité',
  telemetry: 'Télémétrie',
  app: 'Application',
};

function formatFullReport(entry: LogEntry): string {
  const lines = [
    `Timestamp: ${new Date(entry.timestamp).toISOString()}`,
    `Niveau: ${entry.level.toUpperCase()} | Catégorie: ${entry.category} | Source: ${entry.source}`,
    entry.serverName ? `Serveur: ${entry.serverName}${entry.host ? ` (${entry.host})` : ''}` : '',
    `Titre: ${entry.title}`,
    `\n--- MESSAGE ---\n${entry.message}`,
  ].filter(Boolean);

  if (entry.command) {
    lines.push(
      `\n--- COMMANDE (${entry.command.channel ?? 'exec'}) ---`,
      `$ ${entry.command.command}`,
      `Exit code: ${entry.command.exitCode ?? 'n/a'} | Durée: ${entry.command.durationMs ?? 0}ms${entry.command.riskLevel ? ` | Risque: ${entry.command.riskLevel}` : ''}`
    );
    if (entry.command.stdout) lines.push(`\nSTDOUT:\n${entry.command.stdout}`);
    if (entry.command.stderr) lines.push(`\nSTDERR:\n${entry.command.stderr}`);
  }

  if (entry.errorDetail) {
    lines.push(`\n--- DÉTAIL ERREUR COMPLET ---`);
    if (entry.errorDetail.name) lines.push(`Type: ${entry.errorDetail.name}`);
    if (entry.errorDetail.statusCode) lines.push(`HTTP Status: ${entry.errorDetail.statusCode}`);
    if (entry.errorDetail.code) lines.push(`Code: ${entry.errorDetail.code}`);
    lines.push(`Message: ${entry.errorDetail.message}`);
    if (entry.errorDetail.rawResponse) lines.push(`\nRéponse brute:\n${entry.errorDetail.rawResponse}`);
    if (entry.errorDetail.stack) lines.push(`\nStack trace:\n${entry.errorDetail.stack}`);
  }

  if (entry.meta && Object.keys(entry.meta).length > 0) {
    lines.push(`\n--- MÉTADONNÉES ---\n${JSON.stringify(entry.meta, null, 2)}`);
  }

  return lines.join('\n');
}

function formatTimeMs(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  const ms = String(d.getMilliseconds()).padStart(3, '0');
  return `${hh}:${mm}:${ss}.${ms}`;
}

export const LogsViewer: React.FC<LogsViewerProps> = ({
  logs,
  activeSessionId,
  initialSelectedLogId,
  onClear,
  onClose,
  onNotify,
}) => {
  const [query, setQuery] = useState('');
  const [levelFilter, setLevelFilter] = useState<LogLevel | 'all'>('all');
  const [categoryFilter, setCategoryFilter] = useState<LogCategory | 'all'>('all');
  const [onlyActiveServer, setOnlyActiveServer] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(initialSelectedLogId ?? null);
  const [logsDir, setLogsDir] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    void window.termind.getLogsDirectory().then(setLogsDir);
  }, []);

  useEffect(() => {
    if (initialSelectedLogId) {
      setSelectedId(initialSelectedLogId);
    }
  }, [initialSelectedLogId]);

  const counts = useMemo(() => {
    let errors = 0;
    let warns = 0;
    let security = 0;
    let commands = 0;
    for (const l of logs) {
      if (l.level === 'error') errors++;
      else if (l.level === 'warn') warns++;
      else if (l.level === 'security') security++;
      if (l.command) commands++;
    }
    return { total: logs.length, errors, warns, security, commands };
  }, [logs]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...logs]
      .reverse()
      .filter((entry) => {
        if (onlyActiveServer && activeSessionId && entry.sessionId !== activeSessionId) {
          return false;
        }
        if (levelFilter !== 'all' && entry.level !== levelFilter) return false;
        if (categoryFilter !== 'all' && entry.category !== categoryFilter) return false;
        if (!q) return true;
        return (
          entry.title.toLowerCase().includes(q) ||
          entry.message.toLowerCase().includes(q) ||
          (entry.serverName?.toLowerCase().includes(q) ?? false) ||
          (entry.command?.command.toLowerCase().includes(q) ?? false) ||
          (entry.command?.stdout?.toLowerCase().includes(q) ?? false) ||
          (entry.command?.stderr?.toLowerCase().includes(q) ?? false) ||
          (entry.errorDetail?.rawResponse?.toLowerCase().includes(q) ?? false) ||
          (entry.errorDetail?.stack?.toLowerCase().includes(q) ?? false)
        );
      });
  }, [logs, query, levelFilter, categoryFilter, onlyActiveServer, activeSessionId]);

  const selectedEntry = useMemo(() => {
    if (selectedId) {
      const exact = logs.find((l) => l.id === selectedId);
      if (exact) return exact;
    }
    return filtered[0] ?? null;
  }, [logs, filtered, selectedId]);

  const handleExport = async (format: 'jsonl' | 'text') => {
    try {
      const res = await window.termind.exportLogs(
        format,
        onlyActiveServer && activeSessionId ? activeSessionId : undefined
      );
      if (res.savedPath) {
        onNotify(`${res.count} trace(s) exportée(s) vers ${res.savedPath}`, 'ok');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleCopyDetail = async () => {
    if (!selectedEntry) return;
    await navigator.clipboard.writeText(formatFullReport(selectedEntry));
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const renderLevelBadge = (level: LogLevel) => {
    switch (level) {
      case 'error':
        return (
          <span className="badge badge-crit">
            <AlertCircle size={11} /> Erreur
          </span>
        );
      case 'warn':
        return (
          <span className="badge badge-warn">
            <AlertTriangle size={11} /> Avert.
          </span>
        );
      case 'security':
        return (
          <span className="badge badge-ai">
            <Shield size={11} /> Sécurité
          </span>
        );
      default:
        return (
          <span className="badge badge-info">
            <Info size={11} /> {level === 'debug' ? 'Debug' : 'Info'}
          </span>
        );
    }
  };

  return (
    <div className="admin-view">
      {/* Top Toolbar */}
      <div className="admin-toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <ScrollText size={16} color="var(--accent)" />
            <strong>Journaux & Audit d’exécution</strong>
            <span className="badge badge-muted num">{counts.total} traces</span>
            <span className="badge badge-info num">{counts.commands} commandes</span>
            {counts.errors > 0 && (
              <span className="badge badge-crit num">{counts.errors} erreur(s)</span>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void handleExport('text')}
            title="Exporter en fichier journal texte lisible complet"
          >
            <FileText size={12} /> Export .log
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void handleExport('jsonl')}
            title="Exporter en JSON Lines pour analyse externe"
          >
            <Download size={12} /> Export .jsonl
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void window.termind.openLogsFolder()}
            title={logsDir ? `Ouvrir ${logsDir}` : 'Ouvrir le dossier local des journaux'}
          >
            <FolderOpen size={12} /> Dossier local
          </button>
          <button
            type="button"
            className="btn btn-sm btn-danger"
            onClick={onClear}
            title="Vider la liste affichée (les fichiers .jsonl sur disque sont conservés)"
          >
            <Trash2 size={12} /> Vider la vue
          </button>
          {onClose && (
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer les journaux">
              <X size={15} />
            </button>
          )}
        </div>
      </div>

      {/* Filter Bar */}
      <div
        className="admin-toolbar"
        style={{ background: 'var(--bg-canvas)', paddingTop: 8, paddingBottom: 8 }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', flex: 1 }}>
          <div style={{ position: 'relative', width: 260 }}>
            <Search
              size={13}
              style={{
                position: 'absolute',
                left: 9,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--text-muted)',
                pointerEvents: 'none',
              }}
            />
            <input
              type="search"
              className="input-box"
              style={{ paddingLeft: 28 }}
              placeholder="Rechercher erreur, commande, stdout, IP..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          <div className="nav-pills">
            {(
              [
                ['all', 'Tous'],
                ['error', `Erreurs (${counts.errors})`],
                ['warn', `Avert. (${counts.warns})`],
                ['security', `Sécurité (${counts.security})`],
                ['info', 'Info'],
              ] as const
            ).map(([lvl, lbl]) => (
              <button
                key={lvl}
                type="button"
                className={`nav-pill ${levelFilter === lvl ? 'active' : ''}`}
                style={
                  lvl === 'error' && counts.errors > 0 && levelFilter !== 'error'
                    ? { color: 'var(--crit)' }
                    : undefined
                }
                onClick={() => setLevelFilter(lvl)}
              >
                {lbl}
              </button>
            ))}
          </div>

          <select
            className="input-box"
            style={{ width: 170 }}
            value={categoryFilter}
            aria-label="Filtrer par catégorie"
            onChange={(e) => setCategoryFilter(e.target.value as LogCategory | 'all')}
          >
            {(Object.keys(CATEGORY_LABELS) as Array<LogCategory | 'all'>).map((cat) => (
              <option key={cat} value={cat}>
                {CATEGORY_LABELS[cat]}
              </option>
            ))}
          </select>

          {activeSessionId && (
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 12,
                color: 'var(--text-secondary)',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={onlyActiveServer}
                onChange={(e) => setOnlyActiveServer(e.target.checked)}
              />
              Serveur actif uniquement
            </label>
          )}
        </div>
      </div>

      {/* Split List + Untruncated Detail Inspector */}
      <div className="admin-split">
        <div className="table-region" style={{ flex: '1 1 52%' }}>
          {filtered.length === 0 ? (
            <div style={{ padding: 28, textAlign: 'center', color: 'var(--text-muted)' }}>
              Aucune trace ne correspond à ces filtres.
            </div>
          ) : (
            <table className="data-table" style={{ minInlineSize: 520 }}>
              <caption>Journaux d’événements et de commandes Termind</caption>
              <thead>
                <tr>
                  <th scope="col" style={{ width: 96 }}>Heure</th>
                  <th scope="col" style={{ width: 92 }}>Niveau</th>
                  <th scope="col" style={{ width: 98 }}>Catégorie</th>
                  <th scope="col" style={{ width: 130 }}>Serveur</th>
                  <th scope="col">Événement / Commande</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((entry) => {
                  const isSel = selectedEntry?.id === entry.id;
                  return (
                    <tr
                      key={entry.id}
                      className={isSel ? 'selected' : ''}
                      style={{ cursor: 'pointer' }}
                      onClick={() => setSelectedId(entry.id)}
                    >
                      <td className="mono num" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        {formatTimeMs(entry.timestamp)}
                      </td>
                      <td>{renderLevelBadge(entry.level)}</td>
                      <td>
                        <span className="badge badge-muted">
                          {CATEGORY_LABELS[entry.category]}
                        </span>
                      </td>
                      <td className="mono" style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                        <div className="trunc" style={{ maxWidth: 125 }}>
                          {entry.serverName || 'Local'}
                        </div>
                      </td>
                      <td style={{ maxWidth: 380 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minInlineSize: 0 }}>
                          {entry.command && <Terminal size={12} color="var(--accent)" style={{ flexShrink: 0 }} />}
                          <span
                            className="trunc"
                            style={{
                              fontWeight: entry.level === 'error' ? 600 : 500,
                              color: entry.level === 'error' ? 'var(--crit)' : 'var(--text-primary)',
                            }}
                          >
                            {entry.title}
                          </span>
                          {entry.command?.exitCode !== undefined && entry.command.exitCode !== 0 && (
                            <span className="badge badge-crit mono" style={{ fontSize: 10 }}>
                              exit {entry.command.exitCode}
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Full Untruncated Detail Pane */}
        <aside
          className="log-drawer"
          style={{ width: '48%', minWidth: 380 }}
          aria-label="Inspecteur détaillé de l'entrée de journal"
        >
          {!selectedEntry ? (
            <div style={{ padding: 24, color: 'var(--text-muted)', fontSize: 12.5 }}>
              Sélectionnez une ligne pour inspecter le message complet, la sortie de commande et la pile d’erreur sans aucune troncature.
            </div>
          ) : (
            <>
              <div className="log-drawer-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, minInlineSize: 0 }}>
                  {renderLevelBadge(selectedEntry.level)}
                  <span className="trunc" style={{ fontWeight: 600 }}>
                    {selectedEntry.title}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => void handleCopyDetail()}
                >
                  {copied ? <Check size={12} color="var(--ok)" /> : <Copy size={12} />}
                  {copied ? 'Copié' : 'Copier tout'}
                </button>
              </div>

              <div
                style={{
                  flex: 1,
                  overflowY: 'auto',
                  padding: 14,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                }}
              >
                {/* Meta header */}
                <div
                  className="mono"
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: '6px 14px',
                    fontSize: 11,
                    color: 'var(--text-secondary)',
                    padding: '8px 10px',
                    borderRadius: 8,
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border)',
                  }}
                >
                  <span>Date : {new Date(selectedEntry.timestamp).toLocaleString('fr-FR')}</span>
                  <span>Catégorie : {selectedEntry.category}</span>
                  <span>Source : {selectedEntry.source}</span>
                  {selectedEntry.serverName && (
                    <span>
                      Serveur : {selectedEntry.serverName}
                      {selectedEntry.host ? ` (${selectedEntry.host})` : ''}
                    </span>
                  )}
                </div>

                {/* Full Message */}
                <div>
                  <div className="host-meta-label" style={{ marginBottom: 5 }}>
                    Message complet (non tronqué)
                  </div>
                  <pre
                    className="log-pre"
                    style={{
                      background: 'var(--bg-surface)',
                      border: '1px solid var(--border)',
                      borderRadius: 8,
                      maxHeight: 260,
                    }}
                  >
                    {selectedEntry.message}
                  </pre>
                </div>

                {/* Command Trace */}
                {selectedEntry.command && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                      <span className="host-meta-label">Trace de commande exécutée</span>
                      <div style={{ display: 'flex', gap: 5 }}>
                        {selectedEntry.command.channel && (
                          <span className="badge badge-muted mono">{selectedEntry.command.channel}</span>
                        )}
                        {selectedEntry.command.exitCode !== undefined && (
                          <span
                            className={`badge mono ${selectedEntry.command.exitCode === 0 ? 'badge-ok' : 'badge-crit'}`}
                          >
                            exit {selectedEntry.command.exitCode}
                          </span>
                        )}
                        {selectedEntry.command.durationMs !== undefined && (
                          <span className="badge badge-info mono num">
                            {selectedEntry.command.durationMs} ms
                          </span>
                        )}
                      </div>
                    </div>

                    <pre
                      className="log-pre"
                      style={{
                        background: 'var(--bg-terminal)',
                        border: '1px solid var(--border-accent)',
                        borderRadius: 8,
                        color: 'var(--accent)',
                        padding: 10,
                      }}
                    >
                      $ {selectedEntry.command.command}
                    </pre>

                    {selectedEntry.command.stdout !== undefined && selectedEntry.command.stdout !== '' && (
                      <div>
                        <div className="host-meta-label" style={{ marginBottom: 4 }}>
                          STDOUT ({selectedEntry.command.stdout.length} car.)
                        </div>
                        <pre
                          className="log-pre"
                          style={{
                            background: 'var(--bg-surface)',
                            border: '1px solid var(--border)',
                            borderRadius: 8,
                            maxHeight: 280,
                          }}
                        >
                          {selectedEntry.command.stdout}
                        </pre>
                      </div>
                    )}

                    {selectedEntry.command.stderr !== undefined && selectedEntry.command.stderr !== '' && (
                      <div>
                        <div className="host-meta-label" style={{ marginBottom: 4, color: 'var(--crit)' }}>
                          STDERR ({selectedEntry.command.stderr.length} car.)
                        </div>
                        <pre
                          className="log-pre"
                          style={{
                            background: 'rgba(251, 113, 133, 0.06)',
                            border: '1px solid rgba(251, 113, 133, 0.35)',
                            borderRadius: 8,
                            color: 'var(--crit)',
                            maxHeight: 280,
                          }}
                        >
                          {selectedEntry.command.stderr}
                        </pre>
                      </div>
                    )}
                  </div>
                )}

                {/* Full Error Detail */}
                {selectedEntry.errorDetail && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span className="host-meta-label" style={{ color: 'var(--crit)' }}>
                        Diagnostic d’erreur complet
                      </span>
                      {selectedEntry.errorDetail.statusCode && (
                        <span className="badge badge-crit mono">
                          HTTP {selectedEntry.errorDetail.statusCode}
                        </span>
                      )}
                      {selectedEntry.errorDetail.code && (
                        <span className="badge badge-warn mono">
                          {selectedEntry.errorDetail.code}
                        </span>
                      )}
                    </div>

                    {selectedEntry.errorDetail.rawResponse && (
                      <div>
                        <div className="host-meta-label" style={{ marginBottom: 4 }}>
                          Réponse API / Cause brute
                        </div>
                        <pre
                          className="log-pre"
                          style={{
                            background: 'rgba(251, 113, 133, 0.07)',
                            border: '1px solid rgba(251, 113, 133, 0.35)',
                            borderRadius: 8,
                            color: 'var(--crit)',
                            maxHeight: 320,
                          }}
                        >
                          {selectedEntry.errorDetail.rawResponse}
                        </pre>
                      </div>
                    )}

                    {selectedEntry.errorDetail.stack && (
                      <div>
                        <div className="host-meta-label" style={{ marginBottom: 4 }}>
                          Stack Trace complète
                        </div>
                        <pre
                          className="log-pre"
                          style={{
                            background: 'var(--bg-terminal)',
                            border: '1px solid var(--border)',
                            borderRadius: 8,
                            color: 'var(--text-secondary)',
                            maxHeight: 260,
                          }}
                        >
                          {selectedEntry.errorDetail.stack}
                        </pre>
                      </div>
                    )}
                  </div>
                )}

                {/* Metadata JSON */}
                {selectedEntry.meta && Object.keys(selectedEntry.meta).length > 0 && (
                  <div>
                    <div className="host-meta-label" style={{ marginBottom: 4 }}>
                      Métadonnées techniques
                    </div>
                    <pre
                      className="log-pre"
                      style={{
                        background: 'var(--bg-surface)',
                        border: '1px solid var(--border)',
                        borderRadius: 8,
                        maxHeight: 220,
                      }}
                    >
                      {JSON.stringify(selectedEntry.meta, null, 2)}
                    </pre>
                  </div>
                )}
              </div>
            </>
          )}
        </aside>
      </div>
    </div>
  );
};
