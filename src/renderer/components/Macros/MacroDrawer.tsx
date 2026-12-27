import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  CornerDownLeft,
  Edit3,
  Play,
  Plus,
  Search,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import type { MacroShortcut, ServerProfile } from '../../../shared/types';

interface MacroDrawerProps {
  open: boolean;
  macros: MacroShortcut[];
  profiles: ServerProfile[];
  activeProfileId: string | null;
  hasActiveSession: boolean;
  onClose: () => void;
  onRunMacro: (macro: MacroShortcut, forceInsertOnly?: boolean) => void;
  onCreateMacro: () => void;
  onEditMacro: (macro: MacroShortcut) => void;
  onDeleteMacro: (macro: MacroShortcut) => void;
}

export const MacroDrawer: React.FC<MacroDrawerProps> = ({
  open,
  macros,
  profiles,
  activeProfileId,
  hasActiveSession,
  onClose,
  onRunMacro,
  onCreateMacro,
  onEditMacro,
  onDeleteMacro,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [onlyApplicable, setOnlyApplicable] = useState(true);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      setQuery('');
      dlg.showModal();
    } else if (!open && dlg.open) {
      dlg.close();
    }
  }, [open]);

  const profileNameMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const p of profiles) m.set(p.id, p.name);
    return m;
  }, [profiles]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const m of macros) set.add(m.category || 'Général');
    return ['all', ...[...set].sort()];
  }, [macros]);

  const filtered = useMemo(() => {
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

  return (
    <dialog
      ref={dialogRef}
      className="termind-dialog"
      style={{ width: 'min(720px, calc(100vw - 32px))' }}
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="dialog-head">
        <h1 id={titleId}>
          <Zap size={16} color="var(--warn)" aria-hidden="true" />
          Macros & Raccourcis de commandes
          <span className="badge badge-muted mono" style={{ fontSize: 10.5 }}>
            Ctrl+Shift+M
          </span>
        </h1>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button type="button" className="btn btn-sm btn-primary" onClick={onCreateMacro}>
            <Plus size={13} /> Nouvelle macro
          </button>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer">
            <X size={15} />
          </button>
        </div>
      </div>

      <div className="dialog-body" style={{ gap: 10 }}>
        {/* Search + quick Enter run */}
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
              placeholder="Rechercher une macro, commande ou raccourci... (Entrée pour lancer la 1re)"
              value={query}
              autoFocus
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && filtered.length > 0 && hasActiveSession) {
                  e.preventDefault();
                  onRunMacro(filtered[0]);
                  onClose();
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
              Adaptées au serveur actif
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

        {/* Macros List */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 7, maxHeight: 410, overflowY: 'auto' }}>
          {filtered.length === 0 ? (
            <div style={{ padding: 22, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12.5 }}>
              Aucune macro trouvée. Créez-en une pour automatiser vos commandes fréquentes.
            </div>
          ) : (
            filtered.map((macro) => (
              <div
                key={macro.id}
                className="card"
                style={{
                  padding: '10px 12px',
                  gap: 6,
                  background: 'var(--bg-card)',
                }}
              >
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
                      title={
                        hasActiveSession
                          ? macro.autoExecute
                            ? 'Exécuter dans le terminal actif'
                            : 'Insérer dans le terminal actif'
                          : 'Connectez-vous d’abord à un serveur'
                      }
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
                    background: '#060a10',
                    border: '1px solid var(--border)',
                    fontSize: 11.5,
                    color: '#a5f3fc',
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
          )}
        </div>
      </div>

      <div className="dialog-foot" style={{ justifyContent: 'space-between' }}>
        <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
          Astuce : appuyez directement sur le raccourci d’une macro (ex. <code>Ctrl+Alt+1</code>) depuis n’importe
          quelle vue d’un serveur connecté.
        </span>
        <button type="button" className="btn" onClick={onClose}>
          Fermer
        </button>
      </div>
    </dialog>
  );
};
