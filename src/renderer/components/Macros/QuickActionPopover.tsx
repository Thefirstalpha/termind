import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  CornerDownLeft,
  KeyRound,
  Play,
  Plus,
  Search,
  Send,
  SlidersHorizontal,
  Zap,
} from 'lucide-react';
import type { MacroShortcut, ServerProfile, TerminalSecret } from '../../../shared/types';
import { useI18n } from '../../i18n';

export interface PopoverAnchorPos {
  left: number;
  top?: number;
  bottom?: number;
}

interface QuickActionPopoverProps {
  open: boolean;
  mode: 'macros' | 'secrets';
  anchorPos?: PopoverAnchorPos | null;
  macros: MacroShortcut[];
  secrets: TerminalSecret[];
  profiles: ServerProfile[];
  activeProfileId: string | null;
  hasActiveSession: boolean;
  onModeChange: (mode: 'macros' | 'secrets') => void;
  onClose: () => void;
  onRunMacro: (macro: MacroShortcut, forceInsertOnly?: boolean) => void;
  onInjectSecret: (secret: TerminalSecret) => void;
  onCopySecret: (secret: TerminalSecret) => void;
  onCreateMacro: () => void;
  onCreateSecret: () => void;
  onOpenManager: (tab: 'macros' | 'secrets') => void;
}

export const QuickActionPopover: React.FC<QuickActionPopoverProps> = ({
  open,
  mode,
  anchorPos,
  macros,
  secrets,
  profiles,
  activeProfileId,
  hasActiveSession,
  onModeChange,
  onClose,
  onRunMacro,
  onInjectSecret,
  onCopySecret,
  onCreateMacro,
  onCreateSecret,
  onOpenManager,
}) => {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open, mode]);

  // Close when clicking outside the bubble
  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (cardRef.current && !cardRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener('mousedown', onMouseDown, true);
    return () => window.removeEventListener('mousedown', onMouseDown, true);
  }, [open, onClose]);

  const profileNameMap = useMemo(
    () => new Map(profiles.map((p) => [p.id, p.name])),
    [profiles]
  );

  const filteredMacros = useMemo(() => {
    const q = query.trim().toLowerCase();
    return macros
      .filter((m) => {
        if (m.scopeProfileId && activeProfileId && m.scopeProfileId !== activeProfileId && !q) {
          return false;
        }
        if (!q) return true;
        return (
          m.name.toLowerCase().includes(q) ||
          m.command.toLowerCase().includes(q) ||
          (m.shortcut?.toLowerCase().includes(q) ?? false) ||
          (m.category?.toLowerCase().includes(q) ?? false)
        );
      })
      .sort((a, b) => {
        const aScoped = a.scopeProfileId === activeProfileId ? 1 : 0;
        const bScoped = b.scopeProfileId === activeProfileId ? 1 : 0;
        if (aScoped !== bScoped) return bScoped - aScoped;
        return (b.usageCount || 0) - (a.usageCount || 0);
      });
  }, [macros, query, activeProfileId]);

  const filteredSecrets = useMemo(() => {
    const q = query.trim().toLowerCase();
    return secrets
      .filter((s) => {
        if (s.scopeProfileId && activeProfileId && s.scopeProfileId !== activeProfileId && !q) {
          return false;
        }
        if (!q) return true;
        return (
          s.name.toLowerCase().includes(q) ||
          (s.username?.toLowerCase().includes(q) ?? false) ||
          (s.shortcut?.toLowerCase().includes(q) ?? false) ||
          (s.category?.toLowerCase().includes(q) ?? false)
        );
      })
      .sort((a, b) => {
        const aScoped = a.scopeProfileId === activeProfileId ? 1 : 0;
        const bScoped = b.scopeProfileId === activeProfileId ? 1 : 0;
        if (aScoped !== bScoped) return bScoped - aScoped;
        return (b.usageCount || 0) - (a.usageCount || 0);
      });
  }, [secrets, query, activeProfileId]);

  const itemsCount = mode === 'macros' ? filteredMacros.length : filteredSecrets.length;

  useEffect(() => {
    setSelectedIndex((idx) => (itemsCount === 0 ? 0 : Math.min(idx, itemsCount - 1)));
  }, [itemsCount]);

  if (!open) return null;

  const triggerSelected = (altAction = false) => {
    if (mode === 'macros') {
      const m = filteredMacros[selectedIndex];
      if (!m) return;
      onRunMacro(m, altAction);
      onClose();
    } else {
      const s = filteredSecrets[selectedIndex];
      if (!s) return;
      if (altAction || !hasActiveSession) {
        onCopySecret(s);
      } else {
        onInjectSecret(s);
      }
      onClose();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (itemsCount > 0) setSelectedIndex((i) => (i + 1) % itemsCount);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (itemsCount > 0) setSelectedIndex((i) => (i - 1 + itemsCount) % itemsCount);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      triggerSelected(e.shiftKey);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      onModeChange(mode === 'macros' ? 'secrets' : 'macros');
    }
  };

  const anchorStyle: React.CSSProperties | undefined = anchorPos
    ? {
        left: anchorPos.left,
        right: 'auto',
        top: anchorPos.top !== undefined ? anchorPos.top : 'auto',
        bottom: anchorPos.bottom !== undefined ? anchorPos.bottom : 'auto',
      }
    : undefined;

  return (
    <div
      className="quick-popover-anchor"
      style={anchorStyle}
      role="dialog"
      aria-label={mode === 'macros' ? t.macros.tabMacros : t.macros.tabSecrets}
    >
      <div ref={cardRef} className="quick-popover-card" onKeyDown={handleKeyDown}>
        {/* Compact Header + Search */}
        <div className="quick-popover-top">
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <button
              type="button"
              className={`quick-tab ${mode === 'macros' ? 'active' : ''}`}
              onClick={() => onModeChange('macros')}
            >
              <Zap size={12} color="var(--warn)" />
              {t.macros.tabMacros}
              <span className="quick-count">{macros.length}</span>
            </button>
            <button
              type="button"
              className={`quick-tab ${mode === 'secrets' ? 'active' : ''}`}
              onClick={() => onModeChange('secrets')}
            >
              <KeyRound size={12} color="var(--accent)" />
              {t.macros.tabSecrets}
              <span className="quick-count">{secrets.length}</span>
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
            <button
              type="button"
              className="icon-btn"
              style={{ width: 24, height: 24 }}
              title={mode === 'macros' ? t.macros.newMacro : t.macros.newSecret}
              onClick={() => {
                onClose();
                if (mode === 'macros') onCreateMacro();
                else onCreateSecret();
              }}
            >
              <Plus size={13} />
            </button>
            <button
              type="button"
              className="icon-btn"
              style={{ width: 24, height: 24 }}
              title="Manage all"
              onClick={() => {
                onClose();
                onOpenManager(mode);
              }}
            >
              <SlidersHorizontal size={12} />
            </button>
          </div>
        </div>

        <div className="quick-popover-search">
          <Search size={13} color="var(--text-muted)" />
          <input
            ref={inputRef}
            className="quick-search-input"
            placeholder={mode === 'macros' ? t.macros.searchMacros : t.macros.searchSecrets}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
          />
        </div>

        {/* Compact Scrollable List */}
        <div className="quick-popover-list">
          {mode === 'macros' ? (
            filteredMacros.length === 0 ? (
              <div className="quick-popover-empty">
                <span>{t.macros.emptyMacros}</span>
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => {
                    onClose();
                    onCreateMacro();
                  }}
                >
                  <Plus size={12} /> {t.macros.newMacro}
                </button>
              </div>
            ) : (
              filteredMacros.map((m, idx) => {
                const active = idx === selectedIndex;
                return (
                  <div
                    key={m.id}
                    className={`quick-item ${active ? 'selected' : ''}`}
                    onMouseEnter={() => setSelectedIndex(idx)}
                    onClick={() => {
                      onRunMacro(m, false);
                      onClose();
                    }}
                  >
                    <div style={{ minInlineSize: 0, flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span className="trunc" style={{ fontWeight: 600, fontSize: 12 }}>
                          {m.name}
                        </span>
                        {m.shortcut && (
                          <span className="badge badge-muted mono" style={{ fontSize: 9.5, padding: '0 4px' }}>
                            {m.shortcut}
                          </span>
                        )}
                        {m.scopeProfileId && (
                          <span className="badge badge-info" style={{ fontSize: 9.5, padding: '0 4px' }}>
                            {profileNameMap.get(m.scopeProfileId) || 'Server'}
                          </span>
                        )}
                      </div>
                      <div className="mono trunc" style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 1 }}>
                        {m.command.split('\n')[0]}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 3, flexShrink: 0 }}>
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 24, height: 24 }}
                        title={t.macros.insert}
                        onClick={(e) => {
                          e.stopPropagation();
                          onRunMacro(m, true);
                          onClose();
                        }}
                      >
                        <CornerDownLeft size={12} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 24, height: 24, color: 'var(--accent)' }}
                        title={t.macros.run}
                        onClick={(e) => {
                          e.stopPropagation();
                          onRunMacro(m, false);
                          onClose();
                        }}
                      >
                        <Play size={12} />
                      </button>
                    </div>
                  </div>
                );
              })
            )
          ) : filteredSecrets.length === 0 ? (
            <div className="quick-popover-empty">
              <span>{t.macros.emptySecrets}</span>
              <button
                type="button"
                className="btn btn-sm btn-ok"
                onClick={() => {
                  onClose();
                  onCreateSecret();
                }}
              >
                <Plus size={12} /> {t.macros.newSecret}
              </button>
            </div>
          ) : (
            filteredSecrets.map((s, idx) => {
              const active = idx === selectedIndex;
              return (
                <div
                  key={s.id}
                  className={`quick-item ${active ? 'selected' : ''}`}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => {
                    if (hasActiveSession) onInjectSecret(s);
                    else onCopySecret(s);
                    onClose();
                  }}
                >
                  <div style={{ minInlineSize: 0, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span className="trunc" style={{ fontWeight: 600, fontSize: 12 }}>
                        {s.name}
                      </span>
                      {s.shortcut && (
                        <span className="badge badge-muted mono" style={{ fontSize: 9.5, padding: '0 4px' }}>
                          {s.shortcut}
                        </span>
                      )}
                      {s.scopeProfileId && (
                        <span className="badge badge-info" style={{ fontSize: 9.5, padding: '0 4px' }}>
                          {profileNameMap.get(s.scopeProfileId) || 'Server'}
                        </span>
                      )}
                    </div>
                    <div className="mono trunc" style={{ fontSize: 10.5, color: 'var(--text-muted)', marginTop: 1 }}>
                      {s.username ? `${s.username} · ` : ''}••••••••
                      {s.category ? ` · ${s.category}` : ''}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 3, flexShrink: 0 }}>
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ width: 24, height: 24 }}
                      title={t.macros.copy}
                      onClick={(e) => {
                        e.stopPropagation();
                        onCopySecret(s);
                        onClose();
                      }}
                    >
                      <Copy size={12} />
                    </button>
                    {hasActiveSession && (
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 24, height: 24, color: 'var(--ok)' }}
                        title={t.macros.inject}
                        onClick={(e) => {
                          e.stopPropagation();
                          onInjectSecret(s);
                          onClose();
                        }}
                      >
                        <Send size={12} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Minimal keyboard hint footer */}
        <div className="quick-popover-foot">
          <span>↑↓ · ↵ {mode === 'macros' ? t.macros.run : t.macros.inject}</span>
          <span>Shift+↵ {mode === 'macros' ? t.macros.insert : t.macros.copy} · Tab · Esc</span>
        </div>
      </div>
    </div>
  );
};
