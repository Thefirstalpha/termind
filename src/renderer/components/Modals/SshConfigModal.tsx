import React, { useEffect, useId, useRef, useState } from 'react';
import {
  FileCode2,
  Info,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Server,
  X,
} from 'lucide-react';
import type { ServerProfile, SshConfigFileState } from '../../../shared/types';

interface SshConfigModalProps {
  open: boolean;
  onClose: () => void;
  onSyncedProfiles: (profiles: ServerProfile[]) => void;
  onAddHostInSshConfig: () => void;
  onEditHostAlias: (alias: string) => void;
  onNotify: (msg: string, tone?: 'ok' | 'error' | 'info') => void;
}

const EXAMPLE_SNIPPET = `# termind:name=Mon Serveur Production
# termind:group=Production
# termind:color=#22d3ee
Host prod-web
    HostName 192.168.1.50
    User ubuntu
    Port 22
    IdentityFile ~/.ssh/id_ed25519
`;

export const SshConfigModal: React.FC<SshConfigModalProps> = ({
  open,
  onClose,
  onSyncedProfiles,
  onAddHostInSshConfig,
  onEditHostAlias,
  onNotify,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  const [tab, setTab] = useState<'hosts' | 'editor'>('hosts');
  const [state, setState] = useState<SshConfigFileState | null>(null);
  const [rawContent, setRawContent] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const loadState = async () => {
    setLoading(true);
    try {
      const s = await window.termind.getSshConfigState();
      setState(s);
      setRawContent(s.content);
      const freshProfiles = await window.termind.listProfiles();
      onSyncedProfiles(freshProfiles);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      dlg.showModal();
      void loadState();
    } else if (!open && dlg.open) {
      dlg.close();
    }
  }, [open]);

  const isDirty = state !== null && rawContent !== state.content;

  const handleSaveRaw = async () => {
    setSaving(true);
    try {
      const res = await window.termind.saveRawSshConfig(rawContent);
      setState(res.state);
      setRawContent(res.state.content);
      onSyncedProfiles(res.profiles);
      onNotify(
        `~/.ssh/config enregistré (${res.state.hosts.length} hôte(s) synchronisé(s))`,
        'ok'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="termind-dialog"
      style={{ width: 'min(740px, calc(100vw - 32px))' }}
      aria-labelledby={titleId}
      {...({ closedby: 'closerequest' } as Record<string, string>)}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="dialog-head">
        <h1 id={titleId}>
          <KeyRound size={16} color="var(--accent)" aria-hidden="true" />
          Configuration OpenSSH (~/.ssh/config)
        </h1>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            className="btn btn-sm"
            disabled={loading}
            onClick={() => void loadState()}
            title="Relire ~/.ssh/config depuis le disque"
          >
            <RefreshCw size={12} className={loading ? 'spin' : ''} /> Synchroniser
          </button>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer">
            <X size={15} />
          </button>
        </div>
      </div>

      {/* Tabs + Path banner */}
      <div
        style={{
          padding: '8px 18px',
          borderBottom: '1px solid var(--border)',
          background: 'rgba(8, 12, 18, 0.35)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            className={`nav-pill ${tab === 'hosts' ? 'active' : ''}`}
            onClick={() => setTab('hosts')}
          >
            <Server size={13} /> Hôtes détectés ({state?.hosts.length ?? 0})
          </button>
          <button
            type="button"
            className={`nav-pill ${tab === 'editor' ? 'active' : ''}`}
            onClick={() => setTab('editor')}
          >
            <FileCode2 size={13} /> Éditeur brut {isDirty ? '•' : ''}
          </button>
        </div>
        {state && (
          <span className="mono trunc" style={{ fontSize: 11, color: 'var(--text-muted)', maxWidth: 320 }}>
            {state.path}
          </span>
        )}
      </div>

      <div className="dialog-body">
        <div
          style={{
            display: 'flex',
            gap: 8,
            alignItems: 'flex-start',
            padding: '9px 11px',
            borderRadius: 8,
            background: 'rgba(34, 211, 238, 0.08)',
            border: '1px solid rgba(34, 211, 238, 0.24)',
            fontSize: 11.5,
            color: 'var(--text-secondary)',
            lineHeight: 1.45,
          }}
        >
          <Info size={14} color="var(--accent)" style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong>Noms personnalisés 100% compatibles OpenSSH :</strong> placez{' '}
            <code># termind:name=Mon Nom</code> (ainsi que <code># termind:group=Prod</code> ou{' '}
            <code># termind:color=#22d3ee</code>) juste au-dessus d’un bloc <code>Host</code>. Les commandes{' '}
            <code>ssh</code> / <code>git</code> / VS Code ignorent ces commentaires. Une sauvegarde{' '}
            <code>.termind.bak</code> est créée automatiquement avant chaque écriture.
          </div>
        </div>

        {tab === 'hosts' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                {state?.exists
                  ? 'Tous les hôtes ci-dessous apparaissent automatiquement dans votre barre latérale.'
                  : 'Aucun fichier ~/.ssh/config trouvé pour l’instant. Vous pouvez en créer un ici.'}
              </span>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => {
                  onClose();
                  onAddHostInSshConfig();
                }}
              >
                <Plus size={12} /> Ajouter dans ~/.ssh/config
              </button>
            </div>

            {!state || state.hosts.length === 0 ? (
              <div className="card" style={{ padding: 16, textAlign: 'center', gap: 10 }}>
                <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                  Aucun bloc <code>Host</code> concret détecté dans <code>~/.ssh/config</code>.
                </span>
                <div style={{ display: 'flex', justifyContent: 'center', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      setRawContent((prev) => (prev.trim() ? prev : EXAMPLE_SNIPPET));
                      setTab('editor');
                    }}
                  >
                    <FileCode2 size={12} /> Ouvrir l’éditeur avec un exemple
                  </button>
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 330, overflowY: 'auto' }}>
                {state.hosts.map((h) => (
                  <div
                    key={h.alias}
                    className="card"
                    style={{
                      padding: '9px 12px',
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 9, minInlineSize: 0 }}>
                      <span
                        className="session-tab-dot"
                        style={{ background: h.customColor || '#38bdf8' }}
                      />
                      <div style={{ minInlineSize: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: 12.5 }}>{h.customName || h.alias}</strong>
                          <span className="badge badge-muted mono">Host {h.alias}</span>
                          {h.customGroup && <span className="badge badge-info">{h.customGroup}</span>}
                          {h.readOnly && <span className="badge badge-warn">Include (lecture)</span>}
                        </div>
                        <div className="mono trunc" style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>
                          {h.user}@{h.hostName}:{h.port}
                          {h.identityFile ? ` • clé : ${h.identityFile}` : ''}
                        </div>
                      </div>
                    </div>

                    {!h.readOnly && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          onClose();
                          onEditHostAlias(h.alias);
                        }}
                      >
                        Modifier
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Édition directe du fichier OpenSSH :
              </span>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  setRawContent((prev) =>
                    prev.trim() ? `${prev.replace(/\s*$/, '')}\n\n${EXAMPLE_SNIPPET}` : EXAMPLE_SNIPPET
                  )
                }
              >
                + Insérer modèle avec # termind:name
              </button>
            </div>
            <textarea
              className="ai-textarea mono"
              style={{ minHeight: 280, maxHeight: 420, fontSize: 12, lineHeight: 1.55 }}
              spellCheck={false}
              value={rawContent}
              placeholder={EXAMPLE_SNIPPET}
              onChange={(e) => setRawContent(e.target.value)}
            />
          </div>
        )}
      </div>

      <div className="dialog-foot">
        <button type="button" className="btn" onClick={onClose}>
          Fermer
        </button>
        {tab === 'editor' && (
          <button
            type="button"
            className="btn btn-primary"
            disabled={saving || !isDirty}
            onClick={() => void handleSaveRaw()}
          >
            {saving ? <Loader2 size={13} className="spin" /> : <Save size={13} />}
            Enregistrer ~/.ssh/config
          </button>
        )}
      </div>
    </dialog>
  );
};
