import React, { useEffect, useId, useRef, useState } from 'react';
import { FolderKey, Server, X } from 'lucide-react';
import type {
  AuthType,
  ServerProfile,
  ServerProfileSavePayload,
  TelemetryPreference,
} from '../../../shared/types';

interface ProfileModalProps {
  open: boolean;
  editing: ServerProfile | null;
  onClose: () => void;
  onSaved: (profile: ServerProfile) => void;
}

const SWATCHES = ['#22d3ee', '#34d399', '#818cf8', '#f472b6', '#fbbf24', '#fb7185', '#38bdf8'];

export const ProfileModal: React.FC<ProfileModalProps> = ({
  open,
  editing,
  onClose,
  onSaved,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  const [name, setName] = useState('');
  const [host, setHost] = useState('');
  const [port, setPort] = useState('22');
  const [username, setUsername] = useState('root');
  const [authType, setAuthType] = useState<AuthType>('password');
  const [password, setPassword] = useState('');
  const [privateKeyPath, setPrivateKeyPath] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [group, setGroup] = useState('Production');
  const [color, setColor] = useState(SWATCHES[0]);
  const [telemetryMode, setTelemetryMode] = useState<TelemetryPreference>('auto');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      if (editing) {
        setName(editing.name);
        setHost(editing.host);
        setPort(String(editing.port || 22));
        setUsername(editing.username);
        setAuthType(editing.authType);
        setPassword('');
        setPrivateKeyPath(editing.privateKeyPath || '');
        setPassphrase('');
        setGroup(editing.group || 'Serveurs');
        setColor(editing.color || SWATCHES[0]);
        setTelemetryMode(editing.telemetryMode || 'auto');
      } else {
        setName('');
        setHost('');
        setPort('22');
        setUsername('root');
        setAuthType('password');
        setPassword('');
        setPrivateKeyPath('');
        setPassphrase('');
        setGroup('Production');
        setColor(SWATCHES[0]);
        setTelemetryMode('auto');
      }
      setError('');
    }
  }, [open, editing]);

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!host.trim()) {
      setError('L’adresse IP ou le nom d’hôte est requis.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const payload: ServerProfileSavePayload = {
        id: editing?.id,
        name: name.trim() || `${username.trim() || 'root'}@${host.trim()}`,
        host: host.trim(),
        port: Number.parseInt(port, 10) || 22,
        username: username.trim() || 'root',
        authType,
        password: password || undefined,
        privateKeyPath: privateKeyPath || undefined,
        passphrase: passphrase || undefined,
        group: group.trim() || 'Serveurs',
        color,
        telemetryMode,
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
          {editing ? 'Modifier le serveur SSH' : 'Nouvelle connexion serveur Linux'}
        </h1>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer">
          <X size={15} />
        </button>
      </div>

      <form onSubmit={handleSubmit}>
        <div className="dialog-body">
          {error && (
            <div className="badge badge-crit" style={{ padding: '7px 10px', borderRadius: 6 }}>
              {error}
            </div>
          )}

          <div className="form-grid">
            <div className="field">
              <label htmlFor="prof-name">Nom du serveur</label>
              <input
                id="prof-name"
                className="input-box"
                placeholder="ex: prod-api-01"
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
                placeholder="Production, Homelab, Staging..."
                value={group}
                onChange={(e) => setGroup(e.target.value)}
              />
            </div>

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
