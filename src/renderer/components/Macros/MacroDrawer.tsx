import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Copy,
  CornerDownLeft,
  Edit3,
  KeyRound,
  Lock,
  Play,
  Plus,
  Search,
  Send,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import type {
  MacroShortcut,
  ServerProfile,
  TerminalSecret,
} from '../../../shared/types';
import { useI18n } from '../../i18n';

interface MacroDrawerProps {
  open: boolean;
  initialTab?: 'macros' | 'secrets';
  macros: MacroShortcut[];
  secrets: TerminalSecret[];
  profiles: ServerProfile[];
  activeProfileId: string | null;
  hasActiveSession: boolean;
  onClose: () => void;
  onRunMacro: (macro: MacroShortcut, forceInsertOnly?: boolean) => void;
  onCreateMacro: () => void;
  onEditMacro: (macro: MacroShortcut) => void;
  onDeleteMacro: (macro: MacroShortcut) => void;
  onInjectSecret: (secret: TerminalSecret) => void;
  onCopySecret: (secret: TerminalSecret) => void;
  onCreateSecret: () => void;
  onEditSecret: (secret: TerminalSecret) => void;
  onDeleteSecret: (secret: TerminalSecret) => void;
}

export const MacroDrawer: React.FC<MacroDrawerProps> = ({
  open,
  initialTab = 'macros',
  macros,
  secrets,
  profiles,
  activeProfileId,
  hasActiveSession,
  onClose,
  onRunMacro,
  onCreateMacro,
  onEditMacro,
  onDeleteMacro,
  onInjectSecret,
  onCopySecret,
  onCreateSecret,
  onEditSecret,
  onDeleteSecret,
}) => {
  const { t } = useI18n();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [tab, setTab] = useState<'macros' | 'secrets'>(initialTab);
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [onlyApplicable, setOnlyApplicable] = useState(true);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      setTab(initialTab);
      setQuery('');
      setCategoryFilter('all');
      dlg.showModal();
    } else if (!open && dlg.open) {
      dlg.close();
    }
  }, [open, initialTab]);

  const profileNameMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of profiles) m.set(p.id, p.name);
    return m;
  }, [profiles]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    const src = tab === 'macros' ? macros : secrets;
    for (const item of src) set.add(item.category || 'Général');
    return ['all', ...[...set].sort()];
  }, [tab, macros, secrets]);

  const filteredMacros = useMemo(() => {
    const q = query.trim().toLowerCase();
    return macros
      .filter((m) => {
        if (onlyApplicable && activeProfileId && m.scopeProfileId && m.scopeProfileId !== activeProfileId) {
          return false;
        }
        if (categoryFilter !== 'all' && m.category !== categoryFilter) return false;
        if (!q) return true;
        return (
          m.name.toLowerCase().includes(q) ||
          m.command.toLowerCase().includes(q) ||
          (m.description?.toLowerCase().includes(q) ?? false) ||
          (m.shortcut?.toLowerCase().includes(q) ?? false) ||
          m.category.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (b.usageCount || 0) - (a.usageCount || 0));
  }, [macros, query, categoryFilter, onlyApplicable, activeProfileId]);

  const filteredSecrets = useMemo(() => {
    const q = query.trim().toLowerCase();
    return secrets
      .filter((s) => {
        if (onlyApplicable && activeProfileId && s.scopeProfileId && s.scopeProfileId !== activeProfileId) {
          return false;
        }
        if (categoryFilter !== 'all' && s.category !== categoryFilter) return false;
        if (!q) return true;
        return (
          s.name.toLowerCase().includes(q) ||
          (s.username?.toLowerCase().includes(q) ?? false) ||
          (s.shortcut?.toLowerCase().includes(q) ?? false) ||
          s.category.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => (b.usageCount || 0) - (a.usageCount || 0));
  }, [secrets, query, categoryFilter, onlyApplicable, activeProfileId]);

  return (
    <dialog
      ref={dialogRef}
      className="termind-dialog"
      style={{ width: 'min(740px, calc(100vw - 32px))' }}
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="dialog-head">
        <h1 id={titleId}>
          {tab === 'macros' ? (
            <Zap size={16} color="var(--warn)" aria-hidden="true" />
          ) : (
            <KeyRound size={16} color="var(--ok)" aria-hidden="true" />
          )}
          {t.macros.tabMacros} & {t.macros.tabSecrets}
        </h1>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {tab === 'macros' ? (
            <button type="button" className="btn btn-sm btn-primary" onClick={onCreateMacro}>
              <Plus size={13} /> {t.macros.newMacro}
            </button>
          ) : (
            <button type="button" className="btn btn-sm btn-ok" onClick={onCreateSecret}>
              <Plus size={13} /> {t.macros.newSecret}
            </button>
          )}
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t.common.close}>
            <X size={15} />
          </button>
        </div>
      </div>

      {/* Mode Switch Tabs */}
      <div
        style={{
          padding: '8px 18px',
          borderBottom: '1px solid var(--border)',
          background: 'var(--bg-canvas)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            className={`nav-pill ${tab === 'macros' ? 'active' : ''}`}
            onClick={() => {
              setTab('macros');
              setCategoryFilter('all');
            }}
          >
            <Zap size={13} /> {t.macros.tabMacros} ({macros.length})
            <span className="badge badge-muted mono" style={{ fontSize: 9.5, padding: '0 4px' }}>
              Ctrl+Shift+M
            </span>
          </button>
          <button
            type="button"
            className={`nav-pill ${tab === 'secrets' ? 'active' : ''}`}
            onClick={() => {
              setTab('secrets');
              setCategoryFilter('all');
            }}
          >
            <KeyRound size={13} /> {t.macros.tabSecrets} ({secrets.length})
            <span className="badge badge-muted mono" style={{ fontSize: 9.5, padding: '0 4px' }}>
              Ctrl+Shift+P
            </span>
          </button>
        </div>
      </div>

      <div className="dialog-body" style={{ gap: 10 }}>
        {/* Search */}
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', flex: 1, minWidth: 220 }}>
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
              placeholder={
                tab === 'macros'
                  ? 'Rechercher une macro, commande ou raccourci... (Entrée pour lancer)'
                  : 'Rechercher un mot de passe sudo, BDD, compte... (Entrée pour injecter)'
              }
              value={query}
              autoFocus
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && hasActiveSession) {
                  if (tab === 'macros' && filteredMacros.length > 0) {
                    e.preventDefault();
                    onRunMacro(filteredMacros[0]);
                    onClose();
                  } else if (tab === 'secrets' && filteredSecrets.length > 0) {
                    e.preventDefault();
                    onInjectSecret(filteredSecrets[0]);
                    onClose();
                  }
                }
              }}
            />
          </div>

          {activeProfileId && (
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                fontSize: 11.5,
                color: 'var(--text-secondary)',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={onlyApplicable}
                onChange={(e) => setOnlyApplicable(e.target.checked)}
              />
              Adaptés au serveur actif
            </label>
          )}
        </div>

        {/* Category Pills */}
        <div className="nav-pills" style={{ flexWrap: 'wrap' }}>
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              className={`nav-pill ${categoryFilter === cat ? 'active' : ''}`}
              onClick={() => setCategoryFilter(cat)}
            >
              {cat === 'all' ? 'Toutes' : cat}
            </button>
          ))}
        </div>

        {/* Content List */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 7, maxHeight: 390, overflowY: 'auto' }}>
          {tab === 'macros' ? (
            filteredMacros.length === 0 ? (
              <div style={{ padding: 22, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12.5 }}>
                Aucune macro trouvée. Créez-en une pour automatiser vos commandes fréquentes.
              </div>
            ) : (
              filteredMacros.map((macro) => (
                <div key={macro.id} className="card" style={{ padding: '10px 12px', gap: 6 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7, minInlineSize: 0, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: 13 }}>{macro.name}</strong>
                      <span className="badge badge-muted">{macro.category}</span>
                      {macro.scopeProfileId && (
                        <span className="badge badge-info">
                          {profileNameMap.get(macro.scopeProfileId) || 'Serveur dédié'}
                        </span>
                      )}
                      {macro.shortcut && (
                        <kbd
                          className="mono"
                          style={{
                            padding: '1px 6px',
                            borderRadius: 4,
                            fontSize: 10.5,
                            background: 'var(--bg-canvas)',
                            border: '1px solid var(--border-strong)',
                            color: 'var(--accent)',
                          }}
                        >
                          {macro.shortcut}
                        </kbd>
                      )}
                      {!macro.autoExecute && (
                        <span className="badge badge-warn">Insertion seule</span>
                      )}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={!hasActiveSession}
                        title="Insérer dans le terminal sans exécuter"
                        onClick={() => {
                          onRunMacro(macro, true);
                          onClose();
                        }}
                      >
                        <CornerDownLeft size={12} /> Insérer
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        disabled={!hasActiveSession}
                        onClick={() => {
                          onRunMacro(macro);
                          onClose();
                        }}
                      >
                        <Play size={12} /> {macro.autoExecute ? 'Exécuter' : 'Coller'}
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        title="Modifier"
                        onClick={() => onEditMacro(macro)}
                      >
                        <Edit3 size={13} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn danger"
                        title="Supprimer"
                        onClick={() => onDeleteMacro(macro)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>

                  {macro.description && (
                    <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                      {macro.description}
                    </div>
                  )}

                  <pre
                    className="mono"
                    style={{
                      margin: 0,
                      padding: '6px 8px',
                      borderRadius: 6,
                      background: 'var(--bg-terminal)',
                      border: '1px solid var(--border)',
                      fontSize: 11.5,
                      color: 'var(--accent)',
                      whiteSpace: 'pre-wrap',
                      wordBreak: 'break-word',
                      maxHeight: 90,
                      overflowY: 'auto',
                    }}
                  >
                    {macro.command}
                  </pre>
                </div>
              ))
            )
          ) : filteredSecrets.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12.5, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
              <Lock size={22} color="var(--ok)" />
              <span>
                Aucun mot de passe enregistré dans le coffre. Ajoutez par exemple votre mot de passe <code>sudo</code>{' '}
                pour l’injecter en 1 clic ou via raccourci clavier (ex. <code>Ctrl+Alt+P</code>).
              </span>
              <button type="button" className="btn btn-sm btn-ok" onClick={onCreateSecret}>
                <Plus size={12} /> Ajouter un mot de passe
              </button>
            </div>
          ) : (
            filteredSecrets.map((sec) => (
              <div
                key={sec.id}
                className="card"
                style={{
                  padding: '10px 12px',
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 9, minInlineSize: 0 }}>
                  <KeyRound size={15} color="var(--ok)" style={{ flexShrink: 0 }} />
                  <div style={{ minInlineSize: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: 13 }}>{sec.name}</strong>
                      <span className="badge badge-muted">{sec.category}</span>
                      {sec.username && (
                        <span className="badge badge-info mono">{sec.username}</span>
                      )}
                      {sec.scopeProfileId && (
                        <span className="badge badge-ai">
                          {profileNameMap.get(sec.scopeProfileId) || 'Serveur dédié'}
                        </span>
                      )}
                      {sec.shortcut && (
                        <kbd
                          className="mono"
                          style={{
                            padding: '1px 6px',
                            borderRadius: 4,
                            fontSize: 10.5,
                            background: 'var(--bg-canvas)',
                            border: '1px solid var(--border-strong)',
                            color: 'var(--ok)',
                          }}
                        >
                          {sec.shortcut}
                        </kbd>
                      )}
                    </div>
                    <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                      •••••••••••• • Chiffré DPAPI • {sec.autoSubmit ? 'Valide avec Entrée' : 'Saisie seule'}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                  <button
                    type="button"
                    className="btn btn-sm"
                    title="Copier le mot de passe dans le presse-papiers"
                    onClick={() => {
                      onCopySecret(sec);
                      onClose();
                    }}
                  >
                    <Copy size={12} /> Copier
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-ok"
                    disabled={!hasActiveSession}
                    title={
                      hasActiveSession
                        ? 'Injecter directement dans le terminal actif (jamais affiché ni loggué)'
                        : 'Connectez-vous d’abord à un serveur'
                    }
                    onClick={() => {
                      onInjectSecret(sec);
                      onClose();
                    }}
                  >
                    <Send size={12} /> Injecter
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    title="Modifier"
                    onClick={() => onEditSecret(sec)}
                  >
                    <Edit3 size={13} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn danger"
                    title="Supprimer"
                    onClick={() => onDeleteSecret(sec)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      <div className="dialog-foot" style={{ justifyContent: 'space-between' }}>
        <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
          {tab === 'macros'
            ? 'Astuce : appuyez directement sur le raccourci d’une macro (ex. Ctrl+Alt+1) depuis le terminal.'
            : 'Sécurité : les mots de passe restent chiffrés (DPAPI) dans le processus principal et ne sont jamais loggués.'}
        </span>
        <button type="button" className="btn" onClick={onClose}>
          Fermer
        </button>
      </div>
    </dialog>
  );
};
