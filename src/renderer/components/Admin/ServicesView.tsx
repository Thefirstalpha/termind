import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import {
  FileText,
  Play,
  RefreshCw,
  RotateCw,
  Search,
  Square,
  X,
} from 'lucide-react';
import type { SystemdService } from '../../../shared/types';

interface ServicesViewProps {
  sessionId: string;
  onNotify: (msg: string, tone?: 'ok' | 'error' | 'info') => void;
}

export const ServicesView: React.FC<ServicesViewProps> = ({ sessionId, onNotify }) => {
  const captionId = useId();
  const [services, setServices] = useState<SystemdService[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [stateFilter, setStateFilter] = useState<'all' | 'active' | 'failed' | 'inactive'>('all');
  const [busyService, setBusyService] = useState<string | null>(null);
  const [selectedService, setSelectedService] = useState<string | null>(null);
  const [logs, setLogs] = useState('');
  const [logsLoading, setLogsLoading] = useState(false);

  const loadServices = useCallback(async () => {
    setLoading(true);
    try {
      const list = await window.termind.listServices(sessionId);
      setServices(list);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [sessionId, onNotify]);

  useEffect(() => {
    void loadServices();
  }, [loadServices]);

  const loadLogs = useCallback(
    async (svcName: string) => {
      setSelectedService(svcName);
      setLogsLoading(true);
      try {
        const text = await window.termind.getServiceLogs(sessionId, svcName, 140);
        setLogs(text);
      } catch (err) {
        setLogs(`Erreur journalctl : ${err instanceof Error ? err.message : String(err)}`);
      } finally {
        setLogsLoading(false);
      }
    },
    [sessionId]
  );

  const runAction = async (
    svcName: string,
    action: 'start' | 'stop' | 'restart' | 'reload'
  ) => {
    setBusyService(svcName);
    try {
      const res = await window.termind.serviceAction(sessionId, svcName, action);
      if (res.exitCode === 0) {
        onNotify(`Service ${svcName} : ${action} réussi`, 'ok');
      } else {
        onNotify(res.stderr.trim() || `Erreur lors de ${action} ${svcName}`, 'error');
      }
      await loadServices();
      if (selectedService === svcName) void loadLogs(svcName);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusyService(null);
    }
  };

  const counts = useMemo(() => {
    return {
      all: services.length,
      active: services.filter((s) => s.activeState === 'active').length,
      failed: services.filter((s) => s.activeState === 'failed').length,
      inactive: services.filter((s) => s.activeState !== 'active' && s.activeState !== 'failed').length,
    };
  }, [services]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return services.filter((s) => {
      if (stateFilter === 'active' && s.activeState !== 'active') return false;
      if (stateFilter === 'failed' && s.activeState !== 'failed') return false;
      if (stateFilter === 'inactive' && (s.activeState === 'active' || s.activeState === 'failed')) {
        return false;
      }
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.subState.toLowerCase().includes(q)
      );
    });
  }, [services, query, stateFilter]);

  return (
    <div className="admin-view">
      <div className="admin-toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', width: 240 }}>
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
              placeholder="Rechercher un service systemd..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          <div className="nav-pills">
            {(
              [
                ['all', `Tous (${counts.all})`],
                ['active', `Actifs (${counts.active})`],
                ['failed', `En échec (${counts.failed})`],
                ['inactive', `Inactifs (${counts.inactive})`],
              ] as const
            ).map(([key, lbl]) => (
              <button
                key={key}
                type="button"
                className={`nav-pill ${stateFilter === key ? 'active' : ''}`}
                style={
                  key === 'failed' && counts.failed > 0 && stateFilter !== 'failed'
                    ? { color: 'var(--crit)' }
                    : undefined
                }
                onClick={() => setStateFilter(key)}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <button type="button" className="btn btn-sm" onClick={() => void loadServices()}>
          <RefreshCw size={12} className={loading ? 'spin' : ''} /> Actualiser
        </button>
      </div>

      <div className="admin-split">
        <div className="table-region" role="region" aria-labelledby={captionId} tabIndex={0}>
          <table className="data-table">
            <caption id={captionId}>Services systemd du serveur</caption>
            <thead>
              <tr>
                <th scope="col">Service</th>
                <th scope="col" style={{ width: 135 }}>État</th>
                <th scope="col">Description</th>
                <th scope="col" style={{ width: 150, textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((svc) => {
                const badgeCls =
                  svc.activeState === 'active'
                    ? 'badge-ok'
                    : svc.activeState === 'failed'
                      ? 'badge-crit'
                      : 'badge-muted';
                const isBusy = busyService === svc.name;
                return (
                  <tr
                    key={svc.name}
                    className={selectedService === svc.name ? 'selected' : ''}
                  >
                    <td className="mono" style={{ fontWeight: 600 }}>
                      {svc.name}
                    </td>
                    <td>
                      <span className={`badge ${badgeCls}`}>
                        {svc.activeState} ({svc.subState})
                      </span>
                    </td>
                    <td style={{ color: 'var(--text-secondary)', maxWidth: 340 }}>
                      <div className="trunc" title={svc.description}>
                        {svc.description}
                      </div>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', gap: 3 }}>
                        <button
                          type="button"
                          className="icon-btn"
                          title="Démarrer"
                          disabled={isBusy}
                          onClick={() => void runAction(svc.name, 'start')}
                        >
                          <Play size={13} color="var(--ok)" />
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          title="Redémarrer"
                          disabled={isBusy}
                          onClick={() => void runAction(svc.name, 'restart')}
                        >
                          <RotateCw size={13} color="var(--accent)" className={isBusy ? 'spin' : ''} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn danger"
                          title="Arrêter"
                          disabled={isBusy}
                          onClick={() => void runAction(svc.name, 'stop')}
                        >
                          <Square size={12} />
                        </button>
                        <button
                          type="button"
                          className={`icon-btn ${selectedService === svc.name ? 'active' : ''}`}
                          title="Voir les logs journalctl"
                          onClick={() => void loadLogs(svc.name)}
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

        {selectedService && (
          <aside className="log-drawer" aria-label={`Logs journalctl de ${selectedService}`}>
            <div className="log-drawer-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 7, minInlineSize: 0 }}>
                <FileText size={14} color="var(--accent)" />
                <span className="mono trunc" style={{ fontWeight: 600 }}>
                  journalctl -u {selectedService}
                </span>
              </div>
              <div style={{ display: 'flex', gap: 4 }}>
                <button
                  type="button"
                  className="icon-btn"
                  title="Rafraîchir les logs"
                  onClick={() => void loadLogs(selectedService)}
                >
                  <RefreshCw size={13} className={logsLoading ? 'spin' : ''} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  title="Fermer les logs"
                  onClick={() => setSelectedService(null)}
                >
                  <X size={14} />
                </button>
              </div>
            </div>
            <pre className="log-pre">{logsLoading ? 'Chargement de journalctl...' : logs}</pre>
          </aside>
        )}
      </div>
    </div>
  );
};
