import React, { useEffect, useId, useRef, useState } from 'react';
import { Eye, EyeOff, KeyRound, Keyboard, ShieldCheck, X } from 'lucide-react';
import type {
  MacroShortcut,
  ServerProfile,
  TerminalSecret,
  TerminalSecretSavePayload,
} from '../../../shared/types';
import { eventToShortcutString } from '../../../shared/environments';

interface SecretModalProps {
  open: boolean;
  editing: TerminalSecret | null;
  profiles: ServerProfile[];
  existingSecrets: TerminalSecret[];
  existingMacros: MacroShortcut[];
  defaultProfileId?: string;
  onClose: () => void;
  onSaved: (secret: TerminalSecret) => void;
}

const CATEGORIES = ['sudo', 'Base de données', 'SSH / Clé', 'Token / API', 'Autre'];

export const SecretModal: React.FC<SecretModalProps> = ({
  open,
  editing,
  profiles,
  existingSecrets,
  existingMacros,
  defaultProfileId,
  onClose,
  onSaved,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  const [name, setName] = useState('');
  const [category, setCategory] = useState('sudo');
  const [username, setUsername] = useState('');
  const [secretValue, setSecretValue] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [shortcut, setShortcut] = useState('');
  const [capturingKey, setCapturingKey] = useState(false);
  const [autoSubmit, setAutoSubmit] = useState(true);
  const [scopeProfileId, setScopeProfileId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      if (editing) {
        setName(editing.name);
        setCategory(editing.category || 'sudo');
        setUsername(editing.username || '');
        setSecretValue('');
        setShortcut(editing.shortcut || '');
        setAutoSubmit(editing.autoSubmit);
        setScopeProfileId(editing.scopeProfileId || '');
      } else {
        setName('');
        setCategory('sudo');
        setUsername('');
        setSecretValue('');
        setShortcut('');
        setAutoSubmit(true);
        setScopeProfileId(defaultProfileId || '');
      }
      setShowSecret(false);
      setCapturingKey(false);
      setError('');
    }
  }, [open, editing, defaultProfileId]);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) dlg.showModal();
    else if (!open && dlg.open) dlg.close();
  }, [open]);

  const conflictLabel = shortcut
    ? existingSecrets.find((s) => s.id !== editing?.id && s.shortcut === shortcut)?.name ||
      existingMacros.find((m) => m.shortcut === shortcut)?.name
    : undefined;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Le nom du mot de passe est obligatoire.');
      return;
    }
    if (!editing && !secretValue) {
      setError('Veuillez saisir le mot de passe ou secret à enregistrer.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const payload: TerminalSecretSavePayload = {
        id: editing?.id,
        name: name.trim(),
        category,
        username: username.trim() || undefined,
        secretValue: secretValue || undefined,
        shortcut: shortcut.trim() || undefined,
        autoSubmit,
        scopeProfileId: scopeProfileId || undefined,
      };
      const saved = await window.termind.saveTerminalSecret(payload);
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
          <KeyRound size={16} color="var(--ok)" aria-hidden="true" />
          {editing ? 'Modifier le mot de passe terminal' : 'Nouveau mot de passe terminal'}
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
              <label htmlFor="sec-name">Nom *</label>
              <input
                id="sec-name"
                className="input-box"
                placeholder="ex: Mot de passe sudo prod"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoFocus
                required
              />
            </div>

            <div className="field">
              <label htmlFor="sec-cat">Catégorie</label>
              <select
                id="sec-cat"
                className="input-box"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="field full">
              <label htmlFor="sec-val">
                Mot de passe / Secret {editing?.hasSecret ? '(laisser vide pour conserver)' : '*'}
              </label>
              <div style={{ display: 'flex', gap: 5 }}>
                <input
                  id="sec-val"
                  type={showSecret ? 'text' : 'password'}
                  className="input-box mono"
                  placeholder={editing?.hasSecret ? '••••••••••••' : 'Mot de passe sudo, BDD, passphrase...'}
                  value={secretValue}
                  onChange={(e) => setSecretValue(e.target.value)}
                  required={!editing}
                />
                <button
                  type="button"
                  className="icon-btn"
                  title={showSecret ? 'Masquer' : 'Afficher temporairement'}
                  onClick={() => setShowSecret((v) => !v)}
                >
                  {showSecret ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
            </div>

            <div className="field">
              <label htmlFor="sec-user">Compte associé (aide-mémoire)</label>
              <input
                id="sec-user"
                className="input-box mono"
                placeholder="ex: root, postgres, ubuntu..."
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="sec-scope">Portée</label>
              <select
                id="sec-scope"
                className="input-box"
                value={scopeProfileId}
                onChange={(e) => setScopeProfileId(e.target.value)}
              >
                <option value="">Globale (tous les serveurs)</option>
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    Uniquement : {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="field full">
              <label htmlFor="sec-shortcut">Raccourci clavier d’injection rapide (optionnel)</label>
              <div style={{ display: 'flex', gap: 5 }}>
                <button
                  id="sec-shortcut"
                  type="button"
                  className="input-box mono"
                  style={{
                    textAlign: 'left',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    borderColor: capturingKey ? 'var(--accent)' : undefined,
                    color: shortcut ? 'var(--ok)' : 'var(--text-muted)',
                  }}
                  onClick={() => setCapturingKey(true)}
                  onBlur={() => setCapturingKey(false)}
                  onKeyDown={(e) => {
                    if (!capturingKey) return;
                    e.preventDefault();
                    e.stopPropagation();
                    if (e.key === 'Escape') {
                      setCapturingKey(false);
                      return;
                    }
                    if (e.key === 'Backspace' || e.key === 'Delete') {
                      setShortcut('');
                      setCapturingKey(false);
                      return;
                    }
                    const combo = eventToShortcutString(e);
                    if (combo) {
                      setShortcut(combo);
                      setCapturingKey(false);
                    }
                  }}
                >
                  <Keyboard size={13} />
                  <span>
                    {capturingKey
                      ? 'Appuyez sur une combinaison...'
                      : shortcut || 'Cliquer pour définir (ex: Ctrl+Alt+P pour sudo)'}
                  </span>
                </button>
                {shortcut && (
                  <button
                    type="button"
                    className="icon-btn"
                    title="Effacer le raccourci"
                    onClick={() => setShortcut('')}
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
              {conflictLabel && (
                <span style={{ fontSize: 11, color: 'var(--warn)' }}>
                  Attention : déjà utilisé par « {conflictLabel} »
                </span>
              )}
            </div>

            <div className="field full">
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
                  checked={autoSubmit}
                  onChange={(e) => setAutoSubmit(e.target.checked)}
                />
                <span>Valider automatiquement avec Entrée après injection (idéal pour sudo / su / mysql)</span>
              </label>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              gap: 8,
              alignItems: 'flex-start',
              padding: '9px 11px',
              borderRadius: 8,
              background: 'rgba(52, 211, 153, 0.08)',
              border: '1px solid rgba(52, 211, 153, 0.25)',
              fontSize: 11.5,
              color: 'var(--text-secondary)',
            }}
          >
            <ShieldCheck size={15} color="var(--ok)" style={{ flexShrink: 0, marginTop: 1 }} />
            <span>
              Chiffré localement via Windows DPAPI (<code>safeStorage</code>). La valeur n’est jamais renvoyée à
              l’interface ni enregistrée dans les journaux d’audit lors de l’injection PTY.
            </span>
          </div>
        </div>

        <div className="dialog-foot">
          <button type="button" className="btn" onClick={onClose}>
            Annuler
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Chiffrement...' : editing ? 'Mettre à jour' : 'Enregistrer dans le coffre'}
          </button>
        </div>
      </form>
    </dialog>
  );
};
