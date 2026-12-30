import React, { useEffect, useId, useRef, useState } from 'react';
import { FolderKey, HardDrive, Layers, Plus, Server, Star, Trash2, X } from 'lucide-react';
import type {
  AuthType,
  ProfileConnectionMode,
  ServerEnvironment,
  ServerProfile,
  ServerProfileSavePayload,
  TelemetryPreference,
} from '../../../shared/types';
import { formatEnvVarsText, parseEnvVarsText } from '../../../shared/environments';

interface ProfileModalProps {
  open: boolean;
  editing: ServerProfile | null;
  initialTab?: 'connection' | 'environments';
  defaultSaveToSshConfig?: boolean;
  onClose: () => void;
  onSaved: (profile: ServerProfile) => void;
}

const SWATCHES = ['#22d3ee', '#34d399', '#818cf8', '#f472b6', '#fbbf24', '#fb7185', '#38bdf8'];

interface EnvDraft {
  id: string;
  name: string;
  color: string;
  workingDir: string;
  envVarsText: string;
  startupScript: string;
  defaultForProfile: boolean;
}

const ENV_TEMPLATES: Array<{ label: string; draft: Omit<EnvDraft, 'id'> }> = [
  {
    label: 'Python .venv',
    draft: {
      name: 'Python (.venv)',
      color: '#34d399',
      workingDir: '/srv/app',
      envVarsText: 'PYTHONUNBUFFERED=1',
      startupScript: 'source .venv/bin/activate\npython --version',
      defaultForProfile: false,
    },
  },
  {
    label: 'Conda / ML',
    draft: {
      name: 'Conda ML',
      color: '#a855f7',
      workingDir: '/opt/ml',
      envVarsText: '',
      startupScript: 'conda activate base\nnvidia-smi',
      defaultForProfile: false,
    },
  },
  {
    label: 'Docker Stack',
    draft: {
      name: 'Docker Stack',
      color: '#38bdf8',
      workingDir: '/srv/docker',
      envVarsText: '',
      startupScript: 'docker compose ps',
      defaultForProfile: false,
    },
  },
  {
    label: 'Admin Nginx',
    draft: {
      name: 'Admin Nginx',
      color: '#fbbf24',
      workingDir: '/etc/nginx',
      envVarsText: '',
      startupScript: 'ls -la\nnginx -t',
      defaultForProfile: false,
    },
  },
];

function envToDraft(env: ServerEnvironment): EnvDraft {
  return {
    id: env.id,
    name: env.name,
    color: env.color || SWATCHES[1],
    workingDir: env.workingDir || '',
    envVarsText: formatEnvVarsText(env.envVars),
    startupScript: env.startupScript || '',
    defaultForProfile: Boolean(env.defaultForProfile),
  };
}

export const ProfileModal: React.FC<ProfileModalProps> = ({
  open,
  editing,
  initialTab = 'connection',
  defaultSaveToSshConfig = false,
  onClose,
  onSaved,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  const [tab, setTab] = useState<'connection' | 'environments'>('connection');
  const [name, setName] = useState('');
  const [host, setHost] = useState('');
  const [port, setPort] = useState('22');
  const [username, setUsername] = useState('root');
  const [authType, setAuthType] = useState<AuthType>('password');
  const [password, setPassword] = useState('');
  const [privateKeyPath, setPrivateKeyPath] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [proxyJump, setProxyJump] = useState('');
  const [connectionMode, setConnectionMode] = useState<ProfileConnectionMode>('ssh');
  const [initialPath, setInitialPath] = useState('');
  const [group, setGroup] = useState('Production');
  const [color, setColor] = useState(SWATCHES[0]);
  const [telemetryMode, setTelemetryMode] = useState<TelemetryPreference>('auto');
  const [saveToSshConfig, setSaveToSshConfig] = useState(false);
  const [sshHostAlias, setSshHostAlias] = useState('');

  const [environments, setEnvironments] = useState<EnvDraft[]>([]);
  const [selectedEnvId, setSelectedEnvId] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      if (editing) {
        setName(editing.name);
        setHost(editing.host);
        setPort(String(editing.port || 22));
        setUsername(editing.username);
        setAuthType(editing.authType);
        setPassword('');
        setPrivateKeyPath(editing.privateKeyPath || '');
        setPassphrase('');
        setProxyJump(editing.proxyJump || '');
        setConnectionMode(editing.connectionMode || 'ssh');
        setInitialPath(editing.initialPath || '');
        setGroup(editing.group || 'Serveurs');
        setColor(editing.color || SWATCHES[0]);
        setTelemetryMode(editing.telemetryMode || 'auto');
        setSaveToSshConfig(editing.source === 'ssh_config');
        setSshHostAlias(editing.sshHostAlias || '');
        const drafts = (editing.environments ?? []).map(envToDraft);
        setEnvironments(drafts);
        setSelectedEnvId(drafts[0]?.id ?? null);
      } else {
        setName('');
        setHost('');
        setPort('22');
        setUsername('root');
        setAuthType(defaultSaveToSshConfig ? 'privateKey' : 'password');
        setPassword('');
        setPrivateKeyPath('');
        setPassphrase('');
        setProxyJump('');
        setConnectionMode('ssh');
        setInitialPath('');
        setGroup(defaultSaveToSshConfig ? '~/.ssh/config' : 'Production');
        setColor(SWATCHES[0]);
        setTelemetryMode('auto');
        setSaveToSshConfig(defaultSaveToSshConfig);
        setSshHostAlias('');
        setEnvironments([]);
        setSelectedEnvId(null);
      }
      setError('');
    }
  }, [open, editing, initialTab, defaultSaveToSshConfig]);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) dlg.showModal();
    else if (!open && dlg.open) dlg.close();
  }, [open]);

  const handlePickKey = async () => {
    const picked = await window.termind.pickKeyFile();
    if (picked) setPrivateKeyPath(picked);
  };

  const addEnvironment = (preset?: Omit<EnvDraft, 'id'>) => {
    const id = crypto.randomUUID();
    const next: EnvDraft = preset
      ? { id, ...preset }
      : {
          id,
          name: `Environnement ${environments.length + 1}`,
          color: SWATCHES[(environments.length + 1) % SWATCHES.length],
          workingDir: '',
          envVarsText: '',
          startupScript: '',
          defaultForProfile: false,
        };
    setEnvironments((prev) => [...prev, next]);
    setSelectedEnvId(id);
  };

  const updateEnv = (id: string, patch: Partial<EnvDraft>) => {
    setEnvironments((prev) =>
      prev.map((item) => {
        if (patch.defaultForProfile === true && item.id !== id) {
          return { ...item, defaultForProfile: false };
        }
        return item.id === id ? { ...item, ...patch } : item;
      })
    );
  };

  const removeEnv = (id: string) => {
    setEnvironments((prev) => {
      const next = prev.filter((e) => e.id !== id);
      if (selectedEnvId === id) {
        setSelectedEnvId(next[0]?.id ?? null);
      }
      return next;
    });
  };

  const selectedEnv = environments.find((e) => e.id === selectedEnvId) ?? null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!host.trim()) {
      setTab('connection');
      setError('L’adresse IP ou le nom d’hôte est requis.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const builtEnvs: ServerEnvironment[] = environments
        .filter((env) => env.name.trim().length > 0)
        .map((env) => {
          const parsedVars = parseEnvVarsText(env.envVarsText);
          return {
            id: env.id,
            name: env.name.trim(),
            color: env.color,
            workingDir: env.workingDir.trim() || undefined,
            envVars: Object.keys(parsedVars).length > 0 ? parsedVars : undefined,
            startupScript: env.startupScript.trim() || undefined,
            defaultForProfile: env.defaultForProfile,
          };
        });

      const payload: ServerProfileSavePayload = {
        id: editing?.id,
        name: name.trim() || sshHostAlias.trim() || `${username.trim() || 'root'}@${host.trim()}`,
        host: host.trim(),
        port: Number.parseInt(port, 10) || 22,
        username: username.trim() || 'root',
        authType,
        password: password || undefined,
        privateKeyPath: privateKeyPath || undefined,
        passphrase: passphrase || undefined,
        proxyJump: proxyJump.trim() || undefined,
        connectionMode,
        initialPath: connectionMode === 'sftp_only' ? initialPath.trim() || '/' : undefined,
        group: group.trim() || (saveToSshConfig ? '~/.ssh/config' : 'Serveurs'),
        color,
        telemetryMode,
        environments: builtEnvs,
        saveToSshConfig,
        sshHostAlias: saveToSshConfig ? sshHostAlias.trim() || undefined : undefined,
        previousSshHostAlias: editing?.source === 'ssh_config' ? editing.sshHostAlias : undefined,
        isDemo: editing?.isDemo,
      };
      const saved = await window.termind.saveProfile(payload);
      onSaved(saved);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="termind-dialog"
      style={{ width: 'min(660px, calc(100vw - 32px))' }}
      aria-labelledby={titleId}
      {...({ closedby: 'closerequest' } as Record<string, string>)}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="dialog-head">
        <h1 id={titleId}>
          <Server size={16} color="var(--accent)" aria-hidden="true" />
          {editing ? `Configurer — ${editing.name}` : 'Nouvelle connexion serveur Linux'}
        </h1>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer">
          <X size={15} />
        </button>
      </div>

      {/* Modal Tabs */}
      <div
        style={{
          padding: '8px 18px',
          borderBottom: '1px solid var(--border)',
          background: 'var(--bg-canvas)',
          display: 'flex',
          gap: 6,
        }}
      >
        <button
          type="button"
          className={`nav-pill ${tab === 'connection' ? 'active' : ''}`}
          onClick={() => setTab('connection')}
        >
          {connectionMode === 'sftp_only' ? <HardDrive size={13} /> : <Server size={13} />}
          {connectionMode === 'sftp_only' ? 'Stockage SFTP' : 'Connexion SSH'}
        </button>
        {connectionMode !== 'sftp_only' && (
          <button
            type="button"
            className={`nav-pill ${tab === 'environments' ? 'active' : ''}`}
            onClick={() => setTab('environments')}
          >
            <Layers size={13} /> Environnements / Sessions ({environments.length})
          </button>
        )}
      </div>

      <form onSubmit={handleSubmit}>
        <div className="dialog-body">
          {error && (
            <div className="badge badge-crit" style={{ padding: '7px 10px', borderRadius: 6 }}>
              {error}
            </div>
          )}

          {tab === 'connection' ? (
            <div className="form-grid">
              {!editing?.isDemo && (
                <div className="field full" style={{ gap: 6 }}>
                  <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
                    Type de connexion
                  </span>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    <button
                      type="button"
                      className={`btn ${connectionMode === 'ssh' ? 'btn-primary' : ''}`}
                      style={{ justifyContent: 'flex-start' }}
                      onClick={() => setConnectionMode('ssh')}
                    >
                      <Server size={13} /> Serveur Linux (SSH + SFTP)
                    </button>
                    <button
                      type="button"
                      className={`btn ${connectionMode === 'sftp_only' ? 'btn-primary' : ''}`}
                      style={{ justifyContent: 'flex-start' }}
                      onClick={() => {
                        setConnectionMode('sftp_only');
                        setTab('connection');
                      }}
                    >
                      <HardDrive size={13} /> Stockage SFTP uniquement
                    </button>
                  </div>
                </div>
              )}

              {connectionMode === 'sftp_only' && (
                <div className="field full">
                  <label htmlFor="prof-sftp-root">Dossier racine SFTP (optionnel)</label>
                  <input
                    id="prof-sftp-root"
                    className="input-box mono"
                    placeholder="/ ou /home/backups"
                    value={initialPath}
                    onChange={(e) => setInitialPath(e.target.value)}
                  />
                </div>
              )}
              <div className="field">
                <label htmlFor="prof-name">
                  Nom affiché (personnalisé) {saveToSshConfig ? '— # termind:name' : ''}
                </label>
                <input
                  id="prof-name"
                  className="input-box"
                  placeholder="ex: Production API Paris"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoFocus
                />
              </div>

              <div className="field">
                <label htmlFor="prof-group">Groupe / Environnement</label>
                <input
                  id="prof-group"
                  className="input-box"
                  placeholder="Production, Homelab, ~/.ssh/config..."
                  value={group}
                  onChange={(e) => setGroup(e.target.value)}
                />
              </div>

              {!editing?.isDemo && (
                <div
                  className="field full"
                  style={{
                    padding: '9px 11px',
                    borderRadius: 8,
                    background: saveToSshConfig ? 'rgba(34, 211, 238, 0.08)' : 'var(--bg-card)',
                    border: `1px solid ${saveToSshConfig ? 'rgba(34, 211, 238, 0.35)' : 'var(--border)'}`,
                    gap: 8,
                  }}
                >
                  <label
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 7,
                      cursor: 'pointer',
                      color: 'var(--text-primary)',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={saveToSshConfig}
                      disabled={editing?.source === 'ssh_config'}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setSaveToSshConfig(checked);
                        if (checked && !sshHostAlias && name) {
                          setSshHostAlias(
                            name
                              .toLowerCase()
                              .replace(/[^a-z0-9._-]+/g, '-')
                              .replace(/^-+|-+$/g, '')
                          );
                        }
                      }}
                    />
                    <span>
                      Synchroniser dans <code>~/.ssh/config</code> (compatible <code>ssh &lt;alias&gt;</code>)
                    </span>
                  </label>

                  {saveToSshConfig && (
                    <div className="field">
                      <label htmlFor="prof-ssh-alias">Alias OpenSSH (ligne Host)</label>
                      <input
                        id="prof-ssh-alias"
                        className="input-box mono"
                        placeholder="ex: prod-api (utilisé pour: ssh prod-api)"
                        value={sshHostAlias}
                        onChange={(e) => setSshHostAlias(e.target.value)}
                      />
                    </div>
                  )}
                </div>
              )}

              <div className="field">
                <label htmlFor="prof-host">Hôte / Adresse IP *</label>
                <input
                  id="prof-host"
                  className="input-box mono"
                  placeholder="192.168.1.50 ou srv.domaine.fr"
                  value={host}
                  onChange={(e) => setHost(e.target.value)}
                  required
                />
              </div>

              <div className="field">
                <label htmlFor="prof-port">Port SSH</label>
                <input
                  id="prof-port"
                  type="number"
                  className="input-box mono"
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                  min={1}
                  max={65535}
                />
              </div>

              <div className="field">
                <label htmlFor="prof-user">Utilisateur Linux *</label>
                <input
                  id="prof-user"
                  className="input-box mono"
                  placeholder="root, ubuntu, debian..."
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                />
              </div>

              <div className="field full">
                <label htmlFor="prof-proxyjump">
                  JumpHost / ProxyJump <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>(optionnel)</span>
                </label>
                <input
                  id="prof-proxyjump"
                  className="input-box mono"
                  placeholder="ex: bastion ou user@bastion.exemple.com:2222 (séparés par des virgules pour plusieurs sauts)"
                  value={proxyJump}
                  onChange={(e) => setProxyJump(e.target.value)}
                />
              </div>

              <div className="field">
                <label htmlFor="prof-auth">Authentification</label>
                <select
                  id="prof-auth"
                  className="input-box"
                  value={authType}
                  onChange={(e) => setAuthType(e.target.value as AuthType)}
                >
                  <option value="password">Mot de passe (chiffré localement)</option>
                  <option value="privateKey">Clé privée SSH (Ed25519 / RSA)</option>
                  <option value="agent">Agent SSH système (OpenSSH Agent)</option>
                </select>
              </div>

              {authType === 'password' && (
                <div className="field full">
                  <label htmlFor="prof-pass">
                    Mot de passe SSH {editing?.hasPassword ? '(laisser vide pour conserver)' : ''}
                  </label>
                  <input
                    id="prof-pass"
                    type="password"
                    className="input-box"
                    placeholder={editing?.hasPassword ? '••••••••••••' : 'Mot de passe du compte'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>
              )}

              {authType === 'privateKey' && (
                <>
                  <div className="field full">
                    <label htmlFor="prof-key">Fichier de clé privée</label>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input
                        id="prof-key"
                        className="input-box mono"
                        placeholder="C:\Users\...\.ssh\id_ed25519"
                        value={privateKeyPath}
                        onChange={(e) => setPrivateKeyPath(e.target.value)}
                      />
                      <button type="button" className="btn" onClick={handlePickKey}>
                        <FolderKey size={14} /> Parcourir
                      </button>
                    </div>
                  </div>
                  <div className="field full">
                    <label htmlFor="prof-passphrase">
                      Passphrase (optionnelle) {editing?.hasPassphrase ? '(enregistrée)' : ''}
                    </label>
                    <input
                      id="prof-passphrase"
                      type="password"
                      className="input-box"
                      placeholder="Si votre clé est protégée par mot de passe"
                      value={passphrase}
                      onChange={(e) => setPassphrase(e.target.value)}
                    />
                  </div>
                </>
              )}

              {connectionMode !== 'sftp_only' && (
                <div className="field">
                  <label htmlFor="prof-telemetry">Mode de supervision</label>
                  <select
                    id="prof-telemetry"
                    className="input-box"
                    value={telemetryMode}
                    onChange={(e) => setTelemetryMode(e.target.value as TelemetryPreference)}
                  >
                    <option value="auto">Auto (Agent si présent, sinon SSH)</option>
                    <option value="agentless">Sans agent (100% SSH /proc)</option>
                    <option value="agent">Agent Termind (500ms haute précision)</option>
                  </select>
                </div>
              )}

              <div className="field">
                <label>Couleur d’onglet</label>
                <div className="color-swatches">
                  {SWATCHES.map((sw) => (
                    <button
                      key={sw}
                      type="button"
                      className={`color-swatch ${color === sw ? 'selected' : ''}`}
                      style={{ background: sw }}
                      onClick={() => setColor(sw)}
                      aria-label={`Couleur ${sw}`}
                    />
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                Définissez plusieurs <strong>environnements de session</strong> pour ce serveur (dossier initial
                synchronisé avec SFTP, variables d’environnement et script lancé automatiquement à la connexion :
                virtualenv Python, Conda, Docker, etc.).
              </div>

              {/* Quick Templates */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => addEnvironment()}
                >
                  <Plus size={12} /> Nouvel environnement
                </button>
                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Modèles :</span>
                {ENV_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.label}
                    type="button"
                    className="btn btn-sm"
                    onClick={() => addEnvironment(tpl.draft)}
                  >
                    + {tpl.label}
                  </button>
                ))}
              </div>

              {environments.length === 0 ? (
                <div
                  className="card"
                  style={{
                    padding: 18,
                    textAlign: 'center',
                    color: 'var(--text-muted)',
                    fontSize: 12,
                  }}
                >
                  Aucun environnement configuré pour ce serveur. Cliquez sur « Nouvel environnement » ou un modèle
                  ci-dessus pour lancer un script ou ouvrir un dossier dès la connexion.
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: '190px 1fr', gap: 12, alignItems: 'start' }}>
                  {/* Left env list */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {environments.map((env) => (
                      <div
                        key={env.id}
                        role="button"
                        tabIndex={0}
                        className={`server-item ${selectedEnvId === env.id ? 'active' : ''}`}
                        style={{ padding: '7px 8px' }}
                        onClick={() => setSelectedEnvId(env.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') setSelectedEnvId(env.id);
                        }}
                      >
                        <span className="session-tab-dot" style={{ background: env.color }} />
                        <div className="server-item-info">
                          <span className="trunc" style={{ fontSize: 12, fontWeight: 600 }}>
                            {env.name || 'Sans nom'}
                          </span>
                          <span className="mono trunc" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                            {env.workingDir || '~'}
                          </span>
                        </div>
                        {env.defaultForProfile && (
                          <Star size={12} color="var(--warn)" fill="var(--warn)" />
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Right env editor */}
                  {selectedEnv && (
                    <div className="card" style={{ padding: 12, gap: 10 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <strong style={{ fontSize: 12.5 }}>Édition de l’environnement</strong>
                        <button
                          type="button"
                          className="icon-btn danger"
                          title="Supprimer cet environnement"
                          onClick={() => removeEnv(selectedEnv.id)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>

                      <div className="form-grid">
                        <div className="field">
                          <label htmlFor="env-name">Nom de la session</label>
                          <input
                            id="env-name"
                            className="input-box"
                            placeholder="ex: API Python (.venv)"
                            value={selectedEnv.name}
                            onChange={(e) => updateEnv(selectedEnv.id, { name: e.target.value })}
                          />
                        </div>
                        <div className="field">
                          <label htmlFor="env-dir">Dossier initial (cd + SFTP)</label>
                          <input
                            id="env-dir"
                            className="input-box mono"
                            placeholder="/srv/mon-projet"
                            value={selectedEnv.workingDir}
                            onChange={(e) => updateEnv(selectedEnv.id, { workingDir: e.target.value })}
                          />
                        </div>
                      </div>

                      <div className="field">
                        <label htmlFor="env-vars">Variables d’environnement (KEY=VALUE, une par ligne)</label>
                        <textarea
                          id="env-vars"
                          className="ai-textarea mono"
                          style={{ minHeight: 54, fontSize: 11.5 }}
                          placeholder={'APP_ENV=production\nPYTHONUNBUFFERED=1'}
                          value={selectedEnv.envVarsText}
                          onChange={(e) => updateEnv(selectedEnv.id, { envVarsText: e.target.value })}
                        />
                      </div>

                      <div className="field">
                        <label htmlFor="env-script">Script exécuté à la connexion (multi-lignes)</label>
                        <textarea
                          id="env-script"
                          className="ai-textarea mono"
                          style={{ minHeight: 74, fontSize: 11.5 }}
                          placeholder={'source .venv/bin/activate\npython --version\ngit status -s'}
                          value={selectedEnv.startupScript}
                          onChange={(e) => updateEnv(selectedEnv.id, { startupScript: e.target.value })}
                        />
                      </div>

                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                        <div className="color-swatches">
                          {SWATCHES.map((sw) => (
                            <button
                              key={sw}
                              type="button"
                              className={`color-swatch ${selectedEnv.color === sw ? 'selected' : ''}`}
                              style={{ background: sw, width: 18, height: 18 }}
                              onClick={() => updateEnv(selectedEnv.id, { color: sw })}
                              aria-label={`Couleur environnement ${sw}`}
                            />
                          ))}
                        </div>
                        <label
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            fontSize: 11.5,
                            color: 'var(--text-secondary)',
                            cursor: 'pointer',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={selectedEnv.defaultForProfile}
                            onChange={(e) =>
                              updateEnv(selectedEnv.id, { defaultForProfile: e.target.checked })
                            }
                          />
                          Environnement par défaut
                        </label>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="dialog-foot">
          <button type="button" className="btn" onClick={onClose}>
            Annuler
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Enregistrement...' : editing ? 'Enregistrer' : 'Ajouter le serveur'}
          </button>
        </div>
      </form>
    </dialog>
  );
};
