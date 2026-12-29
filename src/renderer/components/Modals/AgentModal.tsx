import React, { useEffect, useId, useRef, useState } from 'react';
import { Activity, Cpu, Download, Loader2, ShieldCheck, Trash2, X } from 'lucide-react';
import type { AgentStatus, TelemetryPreference } from '../../../shared/types';

interface AgentModalProps {
  open: boolean;
  sessionId: string | null;
  serverName: string;
  onClose: () => void;
  onStatusUpdated?: (status: AgentStatus) => void;
}

export const AgentModal: React.FC<AgentModalProps> = ({
  open,
  sessionId,
  serverName,
  onClose,
  onStatusUpdated,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  const [status, setStatus] = useState<AgentStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<'install' | 'uninstall' | 'mode' | null>(null);
  const [log, setLog] = useState('');

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) dlg.showModal();
    else if (!open && dlg.open) dlg.close();
  }, [open]);

  useEffect(() => {
    if (!open || !sessionId) return;
    setLoading(true);
    setLog('');
    window.termind
      .getAgentStatus(sessionId)
      .then((s) => setStatus(s))
      .finally(() => setLoading(false));
  }, [open, sessionId]);

  const handleModeChange = async (mode: TelemetryPreference) => {
    if (!sessionId) return;
    setBusyAction('mode');
    try {
      const next = await window.termind.setTelemetryMode(sessionId, mode);
      setStatus(next);
      onStatusUpdated?.(next);
    } finally {
      setBusyAction(null);
    }
  };

  const handleInstall = async () => {
    if (!sessionId) return;
    setBusyAction('install');
    setLog('Déploiement de termind-agent.py via SFTP & démarrage du service...');
    try {
      const res = await window.termind.installAgent(sessionId);
      setLog(res.log);
      setStatus(res.status);
      onStatusUpdated?.(res.status);
    } finally {
      setBusyAction(null);
    }
  };

  const handleUninstall = async () => {
    if (!sessionId) return;
    setBusyAction('uninstall');
    try {
      const res = await window.termind.uninstallAgent(sessionId);
      setLog(res.log);
      setStatus(res.status);
      onStatusUpdated?.(res.status);
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="termind-dialog"
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="dialog-head">
        <h1 id={titleId}>
          <Activity size={16} color="var(--accent)" aria-hidden="true" />
          Supervision hybride — {serverName}
        </h1>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer">
          <X size={15} />
        </button>
      </div>

      <div className="dialog-body">
        {loading || !status ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-secondary)' }}>
            <Loader2 size={15} className="spin" /> Vérification de l’état de la télémétrie...
          </div>
        ) : (
          <>
            <div className="card" style={{ padding: 12, gap: 8 }}>
              <div className="card-header">
                <span style={{ fontWeight: 600 }}>Mode actif</span>
                <span className={`badge ${status.running ? 'badge-ok' : 'badge-info'}`}>
                  {status.activeMode === 'agent'
                    ? `Agent Termind v${status.version || '1.0'} (500ms)`
                    : status.activeMode === 'demo'
                      ? 'Mode Démo (sans agent simulé)'
                      : 'Sans agent via SSH (2s)'}
                </span>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{status.details}</div>
            </div>

            <div className="field">
              <label>Stratégie de collecte pour ce serveur</label>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
                {(
                  [
                    ['auto', 'Auto', 'Agent si actif, sinon SSH'],
                    ['agentless', 'Sans agent SSH', 'Zéro installation'],
                    ['agent', 'Agent Termind', '500ms haute précision'],
                  ] as const
                ).map(([val, lbl, sub]) => (
                  <button
                    key={val}
                    type="button"
                    className="card"
                    style={{
                      padding: 9,
                      gap: 3,
                      textAlign: 'left',
                      borderColor:
                        status.preferredMode === val ? 'var(--accent)' : 'var(--border)',
                      background:
                        status.preferredMode === val ? 'var(--accent-dim)' : 'var(--bg-card)',
                    }}
                    disabled={busyAction !== null}
                    onClick={() => handleModeChange(val)}
                  >
                    <span style={{ fontWeight: 600, fontSize: 12 }}>{lbl}</span>
                    <span style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>{sub}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="card" style={{ padding: 12, gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Cpu size={15} color="var(--ok)" />
                <strong style={{ fontSize: 12.5 }}>Agent léger Python (optionnel)</strong>
              </div>
              <p style={{ margin: 0, fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                Déploie un script autonome sans dépendance externe (<code>termind-agent.py</code>) qui écoute
                uniquement sur <code>127.0.0.1:{status.port}</code>. Termind s’y connecte via un tunnel SSH chiffré
                — <strong>aucun port réseau ouvert</strong>.
              </p>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busyAction !== null}
                  onClick={handleInstall}
                >
                  {busyAction === 'install' ? (
                    <Loader2 size={14} className="spin" />
                  ) : (
                    <Download size={14} />
                  )}
                  {status.installed ? 'Réinstaller / Redémarrer l’agent' : 'Installer l’agent en 1 clic'}
                </button>
                {status.installed && (
                  <button
                    type="button"
                    className="btn btn-danger"
                    disabled={busyAction !== null}
                    onClick={handleUninstall}
                  >
                    <Trash2 size={14} /> Désinstaller
                  </button>
                )}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--text-muted)' }}>
                <ShieldCheck size={13} color="var(--ok)" /> Repli automatique en mode sans agent SSH si le service est arrêté.
              </div>
            </div>

            {log && (
              <pre
                className="mono"
                style={{
                  margin: 0,
                  padding: 10,
                  borderRadius: 8,
                  background: 'var(--bg-terminal)',
                  border: '1px solid var(--border)',
                  fontSize: 11.5,
                  whiteSpace: 'pre-wrap',
                  maxHeight: 150,
                  overflowY: 'auto',
                }}
              >
                {log}
              </pre>
            )}
          </>
        )}
      </div>

      <div className="dialog-foot">
        <button type="button" className="btn" onClick={onClose}>
          Fermer
        </button>
      </div>
    </dialog>
  );
};
