import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, RefreshCw, Search, Skull, XOctagon } from 'lucide-react';
import type { ProcessInfo } from '../../../shared/types';
import { formatBytes } from '../../utils/format';
import { ConfirmDialog } from '../Modals/ConfirmDialog';

interface ProcessesViewProps {
  sessionId: string;
  onNotify: (msg: string, tone?: 'ok' | 'error' | 'info') => void;
}

type SortKey = 'pid' | 'user' | 'cpuPercent' | 'memPercent' | 'rssBytes' | 'command';
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export const ProcessesView: React.FC<ProcessesViewProps> = ({ sessionId, onNotify }) => {
  const captionId = useId();
  const [processes, setProcesses] = useState<ProcessInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [sortKey, setSortKey] = useState<SortKey>('cpuPercent');
  const [sortDir, setSortDir] = useState<'ascending' | 'descending'>('descending');
  const [statusAnnouncement, setStatusAnnouncement] = useState('');
  const [killTarget, setKillTarget] = useState<{ proc: ProcessInfo; signal: 'SIGTERM' | 'SIGKILL' } | null>(
    null
  );

  const loadProcesses = useCallback(async () => {
    setLoading(true);
    try {
      const list = await window.termind.listProcesses(sessionId);
      setProcesses(list);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [sessionId, onNotify]);

  useEffect(() => {
    void loadProcesses();
  }, [loadProcesses]);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = setInterval(() => void loadProcesses(), 3500);
    return () => clearInterval(id);
  }, [autoRefresh, loadProcesses]);

  const handleSort = (key: SortKey, label: string) => {
    const nextDir = sortKey === key && sortDir === 'ascending' ? 'descending' : 'ascending';
    setSortKey(key);
    setSortDir(nextDir);
    setStatusAnnouncement(`Trié par ${label}, ${nextDir === 'ascending' ? 'croissant' : 'décroissant'}`);
  };

  const sorted = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = processes.filter((p) => {
      if (!q) return true;
      return (
        String(p.pid).includes(q) ||
        p.user.toLowerCase().includes(q) ||
        p.command.toLowerCase().includes(q)
      );
    });
    const factor = sortDir === 'ascending' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sortKey === 'user' || sortKey === 'command') {
        return factor * collator.compare(a[sortKey], b[sortKey]);
      }
      return factor * (a[sortKey] - b[sortKey]);
    });
  }, [processes, query, sortKey, sortDir]);

  const confirmKill = async () => {
    if (!killTarget) return;
    try {
      const res = await window.termind.killProcess(sessionId, killTarget.proc.pid, killTarget.signal);
      if (res.exitCode === 0) {
        onNotify(`${killTarget.signal} envoyé au PID ${killTarget.proc.pid}`, 'ok');
      } else {
        onNotify(res.stderr || 'Échec de l’arrêt du processus', 'error');
      }
      setKillTarget(null);
      void loadProcesses();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), 'error');
      setKillTarget(null);
    }
  };

  const renderSortHeader = (key: SortKey, label: string, width?: number) => {
    const isSorted = sortKey === key;
    return (
      <th
        scope="col"
        style={width ? { width } : undefined}
        aria-sort={isSorted ? sortDir : undefined}
      >
        <button
          type="button"
          aria-description="Sortable"
          onClick={() => handleSort(key, label)}
        >
          <span>{label}</span>
          {isSorted &&
            (sortDir === 'ascending' ? (
              <ArrowUp size={12} aria-hidden="true" />
            ) : (
              <ArrowDown size={12} aria-hidden="true" />
            ))}
        </button>
      </th>
    );
  };

  return (
    <div className="admin-view">
      <div className="admin-toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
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
              placeholder="Filtrer par PID, utilisateur, commande..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <span className="badge badge-muted num">{sorted.length} processus</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-secondary)', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
            />
            Auto-rafraîchir (3.5s)
          </label>
          <button type="button" className="btn btn-sm" onClick={() => void loadProcesses()}>
            <RefreshCw size={12} className={loading ? 'spin' : ''} /> Actualiser
          </button>
        </div>
      </div>

      <div role="status" className="sr-only">
        {statusAnnouncement}
      </div>

      <div className="table-region" role="region" aria-labelledby={captionId} tabIndex={0}>
        <table className="data-table">
          <caption id={captionId}>Processus actifs sur le serveur Linux</caption>
          <thead>
            <tr>
              {renderSortHeader('pid', 'PID', 78)}
              {renderSortHeader('user', 'Utilisateur', 110)}
              {renderSortHeader('cpuPercent', 'CPU %', 90)}
              {renderSortHeader('memPercent', 'RAM %', 90)}
              {renderSortHeader('rssBytes', 'RSS', 100)}
              <th scope="col" style={{ width: 70 }}>État</th>
              {renderSortHeader('command', 'Commande')}
              <th scope="col" style={{ width: 96, textAlign: 'right' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((p) => (
              <tr key={p.pid}>
                <td className="mono num" style={{ color: 'var(--accent)' }}>
                  {p.pid}
                </td>
                <td className="mono">{p.user}</td>
                <td
                  className="mono num"
                  style={{
                    color: p.cpuPercent > 50 ? 'var(--crit)' : p.cpuPercent > 15 ? 'var(--warn)' : 'var(--text-primary)',
                    fontWeight: p.cpuPercent > 10 ? 600 : 400,
                  }}
                >
                  {p.cpuPercent.toFixed(1)}%
                </td>
                <td className="mono num">{p.memPercent.toFixed(1)}%</td>
                <td className="mono num" style={{ color: 'var(--text-secondary)' }}>
                  {formatBytes(p.rssBytes)}
                </td>
                <td>
                  <span className="badge badge-muted mono">{p.state}</span>
                </td>
                <td className="mono" style={{ maxWidth: 420 }}>
                  <div className="trunc" title={p.command}>
                    {p.command}
                  </div>
                </td>
                <td style={{ textAlign: 'right' }}>
                  <div style={{ display: 'inline-flex', gap: 3 }}>
                    <button
                      type="button"
                      className="icon-btn"
                      title="Arrêter proprement (SIGTERM)"
                      aria-label={`Envoyer SIGTERM au PID ${p.pid}`}
                      onClick={() => setKillTarget({ proc: p, signal: 'SIGTERM' })}
                    >
                      <XOctagon size={14} color="var(--warn)" />
                    </button>
                    <button
                      type="button"
                      className="icon-btn danger"
                      title="Tuer immédiatement (SIGKILL)"
                      aria-label={`Envoyer SIGKILL au PID ${p.pid}`}
                      onClick={() => setKillTarget({ proc: p, signal: 'SIGKILL' })}
                    >
                      <Skull size={14} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ConfirmDialog
        open={killTarget !== null}
        danger
        title={`Envoyer ${killTarget?.signal} ?`}
        message={
          killTarget
            ? `Voulez-vous envoyer le signal ${killTarget.signal} au processus PID ${killTarget.proc.pid} (${killTarget.proc.command}) ?`
            : ''
        }
        confirmLabel={killTarget?.signal === 'SIGKILL' ? 'Tuer (SIGKILL)' : 'Arrêter (SIGTERM)'}
        onConfirm={() => void confirmKill()}
        onCancel={() => setKillTarget(null)}
      />
    </div>
  );
};
