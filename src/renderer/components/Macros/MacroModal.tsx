import React, { useEffect, useId, useRef, useState } from 'react';
import { Keyboard, X, Zap } from 'lucide-react';
import type {
  MacroShortcut,
  MacroShortcutSavePayload,
  ServerProfile,
} from '../../../shared/types';
import { eventToShortcutString } from '../../../shared/environments';

interface MacroModalProps {
  open: boolean;
  editing: MacroShortcut | null;
  profiles: ServerProfile[];
  existingMacros: MacroShortcut[];
  defaultProfileId?: string;
  onClose: () => void;
  onSaved: (macro: MacroShortcut) => void;
}

const CATEGORIES = ['Diagnostic', 'Docker', 'Systemd', 'Python', 'Déploiement', 'Réseau', 'Sécurité', 'Général'];

export const MacroModal: React.FC<MacroModalProps> = ({
  open,
  editing,
  profiles,
  existingMacros,
  defaultProfileId,
  onClose,
  onSaved,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  const [name, setName] = useState('');
  const [category, setCategory] = useState('Diagnostic');
  const [description, setDescription] = useState('');
  const [command, setCommand] = useState('');
  const [shortcut, setShortcut] = useState('');
  const [capturingKey, setCapturingKey] = useState(false);
  const [autoExecute, setAutoExecute] = useState(true);
  const [scopeProfileId, setScopeProfileId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      if (editing) {
        setName(editing.name);
        setCategory(editing.category || 'Général');
        setDescription(editing.description || '');
        setCommand(editing.command);
        setShortcut(editing.shortcut || '');
        setAutoExecute(editing.autoExecute);
        setScopeProfileId(editing.scopeProfileId || '');
      } else {
        setName('');
        setCategory('Diagnostic');
        setDescription('');
        setCommand('');
        setShortcut('');
        setAutoExecute(true);
        setScopeProfileId(defaultProfileId || '');
      }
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

  const conflictMacro = shortcut
    ? existingMacros.find((m) => m.id !== editing?.id && m.shortcut === shortcut)
    : undefined;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !command.trim()) {
      setError('Le nom et la commande sont obligatoires.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const payload: MacroShortcutSavePayload = {
        id: editing?.id,
        name: name.trim(),
        category: category.trim() || 'Général',
        description: description.trim() || undefined,
        command,
        shortcut: shortcut.trim() || undefined,
        autoExecute,
        scopeProfileId: scopeProfileId || undefined,
      };
      const saved = await window.termind.saveMacro(payload);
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
          <Zap size={16} color="var(--warn)" aria-hidden="true" />
          {editing ? 'Modifier la macro' : 'Nouvelle macro / raccourci de commande'}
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
              <label htmlFor="macro-name">Nom de la macro *</label>
              <input
                id="macro-name"
                className="input-box"
                placeholder="ex: Activer venv & lancer tests"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoFocus
                required
              />
            </div>

            <div className="field">
              <label htmlFor="macro-cat">Catégorie</label>
              <select
                id="macro-cat"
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
              <label htmlFor="macro-cmd">Commande ou script multi-lignes *</label>
              <textarea
                id="macro-cmd"
                className="ai-textarea mono"
                style={{ minHeight: 86, fontSize: 12 }}
                placeholder={'cd /srv/api\nsource .venv/bin/activate\npytest -q'}
                value={command}
                onChange={(e) => setCommand(e.target.value)}
                required
              />
            </div>

            <div className="field">
              <label htmlFor="macro-shortcut">Raccourci clavier (optionnel)</label>
              <div style={{ display: 'flex', gap: 5 }}>
                <button
                  id="macro-shortcut"
                  type="button"
                  className="input-box mono"
                  style={{
                    textAlign: 'left',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    borderColor: capturingKey ? 'var(--accent)' : undefined,
                    color: shortcut ? 'var(--accent)' : 'var(--text-muted)',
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
                      : shortcut || 'Cliquer pour définir (ex: Ctrl+Alt+5)'}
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
              {conflictMacro && (
                <span style={{ fontSize: 11, color: 'var(--warn)' }}>
                  Attention : déjà utilisé par « {conflictMacro.name} »
                </span>
              )}
            </div>

            <div className="field">
              <label htmlFor="macro-scope">Portée</label>
              <select
                id="macro-scope"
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
              <label htmlFor="macro-desc">Description (optionnelle)</label>
              <input
                id="macro-desc"
                className="input-box"
                placeholder="Note courte sur l’effet de cette commande..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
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
                  checked={autoExecute}
                  onChange={(e) => setAutoExecute(e.target.checked)}
                />
                <span>
                  Exécuter immédiatement (envoie Entrée automatiquement — décochez pour simplement insérer la
                  commande et la compléter)
                </span>
              </label>
            </div>
          </div>
        </div>

        <div className="dialog-foot">
          <button type="button" className="btn" onClick={onClose}>
            Annuler
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Enregistrement...' : editing ? 'Mettre à jour' : 'Enregistrer la macro'}
          </button>
        </div>
      </form>
    </dialog>
  );
};
