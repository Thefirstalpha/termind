import React, { useCallback, useEffect, useId, useState } from 'react';
import {
  Box,
  FileText,
  Play,
  RefreshCw,
  RotateCw,
  Square,
  Terminal as TerminalIcon,
  X,
} from 'lucide-react';
import type { DockerContainer, DockerStatus } from '../../../shared/types';

interface DockerViewProps {
  sessionId: string;
  onExecInTerminal: (command: string, label: string) => void;
  onNotify: (msg: string, tone?: 'ok' | 'error' | 'info') => void;
}

export const DockerView: React.FC<DockerViewProps> = ({
  sessionId,
  onExecInTerminal,
  onNotify,
}) => {
  const captionId = useId();
  const [status, setStatus] = useState<DockerStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [selectedContainer, setSelectedContainer] = useState<DockerContainer | null>(null);
  const [logs, setLogs] = useState('');
  const [logsLoading, setLogsLoading] = useState(false);

  const loadDocker = useCallback(async () => {
    setLoading(true);
    try {
      const res = await window.termind.getDockerStatus(sessionId);
      setStatus(res);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [sessionId, onNotify]);

  useEffect(() => {
    void loadDocker();
  }, [loadDocker]);

  const loadLogs = async (container: DockerContainer) => {
    setSelectedContainer(container);
    setLogsLoading(true);
    try {
      const out = await window.termind.getDockerLogs(sessionId, container.id, 160);
      setLogs(out);
    } catch (err) {
      setLogs(`Erreur docker logs : ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLogsLoading(false);
    }
  };

  const runAction = async (
    container: DockerContainer,
    action: 'start' | 'stop' | 'restart'
  ) => {
    setBusyId(container.id);
    try {
      const res = await window.termind.dockerAction(sessionId, container.id, action);
      if (res.exitCode === 0) {
        onNotify(`Conteneur ${container.name} : ${action} OK`, 'ok');
      } else {
        onNotify(res.stderr.trim() || `Erreur docker ${action}`, 'error');
      }
      await loadDocker();
      if (selectedContainer?.id === container.id) void loadLogs(container);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="admin-view">
      <div className="admin-toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Box size={16} color="#38bdf8" />
          <strong>Docker Engine</strong>
          {status?.available && (
            <>
              <span className="badge badge-info mono">v{status.version}</span>
              <span className="badge badge-ok num">
                {status.containers.filter((c) => c.state === 'running').length} actif(s) /{' '}
                {status.containers.length} total
              </span>
            </>
          )}
        </div>

        <button type="button" className="btn btn-sm" onClick={() => void loadDocker()}>
          <RefreshCw size={12} className={loading ? 'spin' : ''} /> Actualiser
        </button>
      </div>

      {status && !status.available ? (
        <div
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 32,
          }}
        >
          <div className="card" style={{ maxWidth: 460, textAlign: 'center', alignItems: 'center' }}>
            <Box size={28} color="var(--text-muted)" />
            <strong style={{ fontSize: 14 }}>Docker indisponible sur ce serveur</strong>
            <p style={{ margin: 0, fontSize: 12, color: 'var(--text-secondary)' }}>
              {status.error || 'Vérifiez que Docker est installé et que votre utilisateur appartient au groupe docker.'}
            </p>
          </div>
        </div>
      ) : (
        <div className="admin-split">
          <div className="table-region" role="region" aria-labelledby={captionId} tabIndex={0}>
            <table className="data-table">
              <caption id={captionId}>Conteneurs Docker du serveur</caption>
              <thead>
                <tr>
                  <th scope="col">Conteneur</th>
                  <th scope="col">Image</th>
                  <th scope="col">État</th>
                  <th scope="col">CPU / RAM</th>
                  <th scope="col">Ports</th>
                  <th scope="col" style={{ width: 170, textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {(status?.containers ?? []).map((c) => {
                  const isBusy = busyId === c.id;
                  const stateCls =
                    c.state === 'running'
                      ? 'badge-ok'
                      : c.state === 'paused' || c.state === 'restarting'
                        ? 'badge-warn'
                        : 'badge-muted';
                  return (
                    <tr
                      key={c.id}
                      className={selectedContainer?.id === c.id ? 'selected' : ''}
                    >
                      <td>
                        <div style={{ fontWeight: 600 }}>{c.name}</div>
                        <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                          {c.id}
                        </div>
                      </td>
                      <td className="mono" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                        <div className="trunc" style={{ maxWidth: 220 }} title={c.image}>
                          {c.image}
                        </div>
                      </td>
                      <td>
                        <span className={`badge ${stateCls}`}>{c.status}</span>
                      </td>
                      <td className="mono num" style={{ fontSize: 11.5 }}>
                        {c.state === 'running' ? (
                          <div>
                            <span style={{ color: 'var(--accent)' }}>
                              {(c.cpuPercent ?? 0).toFixed(1)}%
                            </span>
                            {c.memUsage && (
                              <div style={{ color: 'var(--text-muted)', fontSize: 10.5 }}>
                                {c.memUsage}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span style={{ color: 'var(--text-muted)' }}>—</span>
                        )}
                      </td>
                      <td className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)', maxWidth: 180 }}>
                        <div className="trunc" title={c.ports}>
                          {c.ports || '—'}
                        </div>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', gap: 3 }}>
                          {c.state !== 'running' ? (
                            <button
                              type="button"
                              className="icon-btn"
                              title="Démarrer"
                              disabled={isBusy}
                              onClick={() => void runAction(c, 'start')}
                            >
                              <Play size={13} color="var(--ok)" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="icon-btn danger"
                              title="Arrêter"
                              disabled={isBusy}
                              onClick={() => void runAction(c, 'stop')}
                            >
                              <Square size={12} />
                            </button>
                          )}
                          <button
                            type="button"
                            className="icon-btn"
                            title="Redémarrer"
                            disabled={isBusy}
                            onClick={() => void runAction(c, 'restart')}
                          >
                            <RotateCw size={13} color="var(--accent)" className={isBusy ? 'spin' : ''} />
                          </button>
                          {c.state === 'running' && (
                            <button
                              type="button"
                              className="icon-btn"
                              title="Ouvrir un shell dans ce conteneur"
                              onClick={() =>
                                onExecInTerminal(
                                  `docker exec -it ${c.name} /bin/sh`,
                                  `docker:${c.name}`
                                )
                              }
                            >
                              <TerminalIcon size={13} color="#34d399" />
                            </button>
                          )}
                          <button
                            type="button"
                            className={`icon-btn ${selectedContainer?.id === c.id ? 'active' : ''}`}
                            title="Voir les logs Docker"
                            onClick={() => void loadLogs(c)}
                          >
                            <FileText size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {selectedContainer && (
            <aside className="log-drawer" aria-label={`Logs Docker de ${selectedContainer.name}`}>
              <div className="log-drawer-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: 7, minInlineSize: 0 }}>
                  <Box size={14} color="#38bdf8" />
                  <span className="mono trunc" style={{ fontWeight: 600 }}>
                    docker logs {selectedContainer.name}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: 4 }}>
                  <button
                    type="button"
                    className="icon-btn"
                    title="Rafraîchir les logs"
                    onClick={() => void loadLogs(selectedContainer)}
                  >
                    <RefreshCw size={13} className={logsLoading ? 'spin' : ''} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    title="Fermer les logs"
                    onClick={() => setSelectedContainer(null)}
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>
              <pre className="log-pre">{logsLoading ? 'Chargement des logs...' : logs}</pre>
            </aside>
          )}
        </div>
      )}
    </div>
  );
};
