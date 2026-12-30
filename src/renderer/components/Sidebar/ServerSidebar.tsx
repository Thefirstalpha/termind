import React, { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Columns2,
  CornerDownRight,
  Edit3,
  KeyRound,
  Layers,
  LogOut,
  Plus,
  Search,
  Server,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import type {
  ActiveSessionInfo,
  ServerProfile,
  SystemMetricsSnapshot,
} from '../../../shared/types';
import { formatUptime } from '../../utils/format';
import { useI18n } from '../../i18n';

interface ServerSidebarProps {
  profiles: ServerProfile[];
  sessions: ActiveSessionInfo[];
  activeSessionId: string | null;
  activeMetrics: SystemMetricsSnapshot | null;
  connectingProfileId: string | null;
  width?: number;
  demoMode?: boolean;
  onExitDemo?: () => void;
  onCollapsedChange?: (collapsed: boolean) => void;
  onConnectProfile: (profile: ServerProfile, environmentId?: string) => void;
  onSelectSession: (sessionId: string) => void;
  onSplitSession: (sessionId: string) => void;
  onNewProfile: () => void;
  onOpenSshConfig: () => void;
  onEditProfile: (profile: ServerProfile, initialTab?: 'connection' | 'environments') => void;
  onDeleteProfile: (profile: ServerProfile) => void;
}

export const ServerSidebar: React.FC<ServerSidebarProps> = ({
  profiles,
  sessions,
  activeSessionId,
  activeMetrics,
  connectingProfileId,
  width,
  demoMode = false,
  onExitDemo,
  onCollapsedChange,
  onConnectProfile,
  onSelectSession,
  onSplitSession,
  onNewProfile,
  onOpenSshConfig,
  onEditProfile,
  onDeleteProfile,
}) => {
  const { t } = useI18n();
  const [collapsed, setCollapsed] = useState(false);
  const toggleCollapsed = (next: boolean) => {
    setCollapsed(next);
    onCollapsedChange?.(next);
  };
  const [query, setQuery] = useState('');

  const sessionsByKey = useMemo(() => {
    const map = new Map<string, ActiveSessionInfo>();
    for (const s of sessions) {
      map.set(`${s.profileId}::${s.environmentId || '__base__'}`, s);
      if (!map.has(s.profileId)) {
        map.set(s.profileId, s);
      }
    }
    return map;
  }, [sessions]);

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = profiles.filter((p) => {
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.host.toLowerCase().includes(q) ||
        p.group.toLowerCase().includes(q) ||
        p.username.toLowerCase().includes(q) ||
        (p.environments?.some(
          (e) =>
            e.name.toLowerCase().includes(q) ||
            (e.workingDir?.toLowerCase().includes(q) ?? false)
        ) ??
          false)
      );
    });

    const groups = new Map<string, ServerProfile[]>();
    for (const p of filtered) {
      const g = p.group || 'Serveurs';
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g)!.push(p);
    }
    return [...groups.entries()];
  }, [profiles, query]);

  if (collapsed) {
    return (
      <aside className="sidebar collapsed" aria-label="Liste des serveurs">
        <div className="sidebar-header" style={{ justifyContent: 'center' }}>
          <button
            type="button"
            className="icon-btn"
            onClick={() => toggleCollapsed(false)}
            aria-label="Déplier la barre des serveurs"
            title="Déplier la barre des serveurs"
          >
            <ChevronRight size={15} />
          </button>
        </div>
        <div
          className="sidebar-list"
          style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, paddingTop: 10 }}
        >
          <button
            type="button"
            className="icon-btn"
            onClick={onNewProfile}
            title="Nouveau serveur SSH"
            aria-label="Nouveau serveur SSH"
          >
            <Plus size={16} />
          </button>
          {profiles.map((p) => {
            const sess = sessionsByKey.get(p.id);
            const isActive = sess?.sessionId === activeSessionId;
            return (
              <button
                key={p.id}
                type="button"
                className={`icon-btn ${isActive ? 'active' : ''}`}
                title={`${p.name} (${p.username}@${p.host})`}
                onClick={() => (sess ? onSelectSession(sess.sessionId) : onConnectProfile(p))}
                style={{ position: 'relative' }}
              >
                <Server size={15} color={p.color} />
                {sess && (
                  <span
                    style={{
                      position: 'absolute',
                      bottom: 3,
                      right: 3,
                      width: 6,
                      height: 6,
                      borderRadius: '50%',
                      background: 'var(--ok)',
                    }}
                  />
                )}
              </button>
            );
          })}
        </div>
      </aside>
    );
  }

  return (
    <aside
      className="sidebar"
      style={width ? { width } : undefined}
      aria-label="Gestionnaire de connexions SSH"
    >
      <div className="sidebar-header">
        <span className="sidebar-title">
          {demoMode ? t.titlebar.demoMode : `${t.sidebar.servers} (${profiles.length})`}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
          {demoMode ? (
            onExitDemo && (
              <button
                type="button"
                className="btn btn-sm"
                style={{
                  borderColor: 'var(--warn)',
                  color: 'var(--warn)',
                }}
                onClick={onExitDemo}
                title={t.titlebar.exitDemoTitle}
              >
                <LogOut size={12} /> {t.titlebar.exitDemo}
              </button>
            )
          ) : (
            <>
              <button
                type="button"
                className="icon-btn"
                onClick={onOpenSshConfig}
                title={t.sidebar.sshConfigTitle}
                aria-label={t.sidebar.sshConfigTitle}
              >
                <KeyRound size={14} color="var(--accent)" />
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={onNewProfile}
                title={t.sidebar.newServerTitle}
              >
                <Plus size={13} /> {t.common.new}
              </button>
            </>
          )}
          <button
            type="button"
            className="icon-btn"
            onClick={() => toggleCollapsed(true)}
            aria-label="Réduire la barre latérale"
            title="Réduire"
          >
            <ChevronLeft size={14} />
          </button>
        </div>
      </div>

      <div className="sidebar-search">
        <div style={{ position: 'relative' }}>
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
            aria-hidden="true"
          />
          <input
            type="search"
            className="input-box"
            style={{ paddingLeft: 28 }}
            placeholder="Filtrer hôte, environnement..."
            aria-label="Filtrer les serveurs"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      <div className="sidebar-list">
        {grouped.length === 0 ? (
          <div style={{ padding: 14, color: 'var(--text-muted)', fontSize: 12, textAlign: 'center' }}>
            Aucun serveur correspondant.
          </div>
        ) : (
          grouped.map(([groupName, items]) => (
            <div key={groupName}>
              <div className="server-group-label">{groupName}</div>
              {items.map((p) => {
                const defaultEnv = p.environments?.find((e) => e.defaultForProfile);
                const baseKey = `${p.id}::${defaultEnv?.id || '__base__'}`;
                const baseSess = sessionsByKey.get(baseKey);
                const anySess = sessionsByKey.get(p.id);
                const isActive = baseSess?.sessionId === activeSessionId;
                const isConnecting = connectingProfileId === p.id;
                return (
                  <div key={p.id} style={{ marginBottom: 4 }}>
                    <div
                      className={`server-item ${isActive ? 'active' : ''}`}
                      role="button"
                      tabIndex={0}
                      onClick={() =>
                        baseSess ? onSelectSession(baseSess.sessionId) : onConnectProfile(p)
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          if (baseSess) onSelectSession(baseSess.sessionId);
                          else onConnectProfile(p);
                        }
                      }}
                    >
                      <span
                        className="session-tab-dot"
                        style={{
                          background: anySess ? 'var(--ok)' : p.color,
                          boxShadow: anySess ? '0 0 8px var(--ok)' : 'none',
                        }}
                      />
                      <div className="server-item-info">
                        <div className="server-item-name">
                          <span className="trunc">{p.name}</span>
                          {p.isDemo && (
                            <span className="badge badge-info" style={{ fontSize: 9.5, padding: '1px 5px' }}>
                              <Sparkles size={9} /> Démo
                            </span>
                          )}
                          {p.connectionMode === 'sftp_only' && (
                            <span
                              className="badge badge-info mono"
                              style={{ fontSize: 9, padding: '1px 4px' }}
                              title="Stockage SFTP uniquement (pas de terminal)"
                            >
                              SFTP
                            </span>
                          )}
                          {p.source === 'ssh_config' && (
                            <span
                              className="badge badge-muted mono"
                              style={{ fontSize: 9, padding: '1px 4px' }}
                              title={`Issu de ${p.sshConfigFile || '~/.ssh/config'} (Host ${p.sshHostAlias})`}
                            >
                              .ssh
                            </span>
                          )}
                        </div>
                        <div className="server-item-host trunc">
                          {isConnecting
                            ? 'Connexion...'
                            : p.source === 'ssh_config' && p.sshHostAlias && p.sshHostAlias !== p.name
                              ? `${p.sshHostAlias} · ${p.username}@${p.host}:${p.port}`
                              : `${p.username}@${p.host}:${p.port}`}
                        </div>
                      </div>

                      <div
                        className="server-item-actions"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {p.connectionMode !== 'sftp_only' &&
                          anySess &&
                          activeSessionId &&
                          anySess.sessionId !== activeSessionId && (
                            <button
                              type="button"
                              className="icon-btn"
                              title="Afficher ce serveur côte à côte en split"
                              aria-label={`Ouvrir ${p.name} en split`}
                              onClick={() => onSplitSession(anySess.sessionId)}
                            >
                              <Columns2 size={13} color="var(--ok)" />
                            </button>
                          )}
                        {p.connectionMode !== 'sftp_only' && (
                          <button
                            type="button"
                            className="icon-btn"
                            title="Configurer les environnements / scripts de connexion"
                            aria-label={`Environnements de ${p.name}`}
                            onClick={() => onEditProfile(p, 'environments')}
                          >
                            <Layers size={13} color="var(--accent)" />
                          </button>
                        )}
                        <button
                          type="button"
                          className="icon-btn"
                          title="Modifier le profil"
                          aria-label={`Modifier ${p.name}`}
                          onClick={() => onEditProfile(p, 'connection')}
                        >
                          <Edit3 size={13} />
                        </button>
                        {!p.isDemo && (
                          <button
                            type="button"
                            className="icon-btn danger"
                            title="Supprimer le profil"
                            aria-label={`Supprimer ${p.name}`}
                            onClick={() => onDeleteProfile(p)}
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Server Connection Environments sub-items */}
                    {p.environments && p.environments.length > 0 && (
                      <div
                        style={{
                          paddingLeft: 14,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 2,
                          marginTop: 2,
                        }}
                      >
                        {p.environments.map((env) => {
                          const envSess = sessionsByKey.get(`${p.id}::${env.id}`);
                          const envActive = envSess?.sessionId === activeSessionId;
                          return (
                            <button
                              key={env.id}
                              type="button"
                              className={`server-item ${envActive ? 'active' : ''}`}
                              style={{ padding: '5px 8px', gap: 6, marginBottom: 0 }}
                              title={`Se connecter avec l’environnement "${env.name}"${env.workingDir ? ` (${env.workingDir})` : ''}`}
                              onClick={() =>
                                envSess
                                  ? onSelectSession(envSess.sessionId)
                                  : onConnectProfile(p, env.id)
                              }
                            >
                              <CornerDownRight
                                size={11}
                                color="var(--text-muted)"
                                style={{ flexShrink: 0 }}
                              />
                              <span
                                className="session-tab-dot"
                                style={{
                                  width: 6,
                                  height: 6,
                                  background: envSess ? 'var(--ok)' : env.color || p.color,
                                }}
                              />
                              <div className="server-item-info">
                                <span
                                  className="trunc"
                                  style={{
                                    fontSize: 11.5,
                                    fontWeight: envActive ? 600 : 500,
                                    color: 'var(--text-primary)',
                                  }}
                                >
                                  {env.name}
                                </span>
                                {env.workingDir && (
                                  <span
                                    className="mono trunc"
                                    style={{ fontSize: 10, color: 'var(--text-muted)' }}
                                  >
                                    {env.workingDir}
                                  </span>
                                )}
                              </div>
                              {env.defaultForProfile && (
                                <Star size={10} color="var(--warn)" fill="var(--warn)" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ))
        )}
      </div>

      {activeMetrics && (
        <div className="sidebar-footer">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 6,
            }}
          >
            <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)' }}>
              {activeMetrics.host.hostname}
            </span>
            <span className="mono num" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
              up {formatUptime(activeMetrics.host.uptimeSeconds)}
            </span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 11 }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
                <span style={{ color: 'var(--text-muted)' }}>CPU</span>
                <span className="mono num">{activeMetrics.cpu.totalPercent.toFixed(0)}%</span>
              </div>
              <div className="progress-track" style={{ height: 5 }}>
                <div
                  className={`progress-fill ${activeMetrics.cpu.totalPercent > 85 ? 'crit' : activeMetrics.cpu.totalPercent > 65 ? 'warn' : 'ok'}`}
                  style={{ width: `${Math.min(100, activeMetrics.cpu.totalPercent)}%` }}
                />
              </div>
            </div>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 3 }}>
                <span style={{ color: 'var(--text-muted)' }}>RAM</span>
                <span className="mono num">{activeMetrics.memory.usedPercent.toFixed(0)}%</span>
              </div>
              <div className="progress-track" style={{ height: 5 }}>
                <div
                  className={`progress-fill ${activeMetrics.memory.usedPercent > 88 ? 'crit' : activeMetrics.memory.usedPercent > 72 ? 'warn' : 'ok'}`}
                  style={{ width: `${Math.min(100, activeMetrics.memory.usedPercent)}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
};
