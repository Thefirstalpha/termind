import React, { useEffect, useId, useRef, useState } from 'react';
import { Check, Download, Globe, Palette, RefreshCw, Server, Sparkles, X } from 'lucide-react';
import type { AppUpdateInfo } from '../../../shared/types';
import { useI18n } from '../../i18n';
import { useTheme } from '../../theme';

interface OnboardingModalProps {
  open: boolean;
  isFirstLaunch: boolean;
  currentDemoMode: boolean;
  updateInfo?: AppUpdateInfo | null;
  onCheckUpdates?: () => void;
  onInstallUpdate?: () => void;
  onComplete: (useDemoPack: boolean) => void;
  onClose?: () => void;
}

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  open,
  isFirstLaunch,
  currentDemoMode,
  updateInfo,
  onCheckUpdates,
  onInstallUpdate,
  onComplete,
  onClose,
}) => {
  const { locale, setLocale, packs, t } = useI18n();
  const { themeId, themes, setThemeId } = useTheme();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [selectedDemo, setSelectedDemo] = useState(currentDemoMode);

  useEffect(() => {
    if (open) {
      setSelectedDemo(currentDemoMode);
    }
  }, [open, currentDemoMode]);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) dlg.showModal();
    else if (!open && dlg.open) dlg.close();
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={dialogRef}
      className="termind-dialog onboarding-dialog"
      style={{ width: 'min(600px, 94vw)' }}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        if (!isFirstLaunch && onClose) onClose();
      }}
    >
      <div className="dialog-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <img
            src="./icon.svg"
            alt=""
            width={24}
            height={24}
            style={{ display: 'block', borderRadius: 6 }}
          />
          <h1 id={titleId}>
            {isFirstLaunch ? t.onboarding.welcomeTitle : t.onboarding.prefsTitle}
          </h1>
        </div>
        {!isFirstLaunch && onClose && (
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t.common.close}>
            <X size={15} />
          </button>
        )}
      </div>

      <div className="dialog-body" style={{ gap: 18 }}>
        {isFirstLaunch && (
          <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-secondary)' }}>
            {t.onboarding.subtitle}
          </p>
        )}

        {/* 1. Language */}
        <div className="field" style={{ gap: 8 }}>
          <span
            style={{
              fontSize: 12,
              fontWeight: 600,
              color: 'var(--text-primary)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <Globe size={14} color="var(--accent)" /> {t.onboarding.languageLabel}
          </span>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {packs.map((p) => {
              const active = p.code === locale;
              return (
                <button
                  key={p.code}
                  type="button"
                  className={`btn ${active ? 'btn-primary' : ''}`}
                  style={{ minWidth: 118, justifyContent: 'space-between' }}
                  onClick={() => setLocale(p.code)}
                >
                  <span>{p.name}</span>
                  <span className="mono" style={{ fontSize: 10.5, opacity: 0.85 }}>
                    {p.shortLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Color Theme */}
        <div className="field" style={{ gap: 8 }}>
          <span
            style={{
              fontSize: 12,
              fontWeight: 600,
              color: 'var(--text-primary)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <Palette size={14} color="var(--accent)" /> {t.onboarding.themeLabel}
          </span>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))',
              gap: 8,
            }}
          >
            {themes.map((th) => {
              const active = th.id === themeId;
              return (
                <button
                  key={th.id}
                  type="button"
                  onClick={() => setThemeId(th.id)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    padding: '9px 10px',
                    borderRadius: 9,
                    border: `1.5px solid ${active ? th.swatchAccent : th.mode === 'light' ? 'rgba(15, 23, 42, 0.16)' : 'var(--border)'}`,
                    background: th.swatchBg,
                    color: th.swatchText,
                    cursor: 'pointer',
                    textAlign: 'left',
                    transition: 'border-color 120ms ease, transform 120ms ease',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7, minInlineSize: 0 }}>
                    <span
                      style={{
                        width: 14,
                        height: 14,
                        borderRadius: '50%',
                        background: th.swatchAccent,
                        boxShadow: `0 0 0 2px ${th.swatchSurface}`,
                        flexShrink: 0,
                      }}
                    />
                    <span className="trunc" style={{ fontSize: 12, fontWeight: active ? 700 : 500 }}>
                      {th.name}
                    </span>
                  </div>
                  {active && <Check size={13} color={th.swatchAccent} style={{ flexShrink: 0 }} />}
                </button>
              );
            })}
          </div>
        </div>

        {/* 3. Workspace Mode (Normal vs Demo Pack) */}
        <div className="field" style={{ gap: 8 }}>
          <span
            style={{
              fontSize: 12,
              fontWeight: 600,
              color: 'var(--text-primary)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <Server size={14} color="var(--accent)" /> {t.onboarding.modeLabel}
          </span>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 9 }}>
            <button
              type="button"
              onClick={() => setSelectedDemo(false)}
              style={{
                padding: '11px 12px',
                borderRadius: 9,
                border: `1.5px solid ${!selectedDemo ? 'var(--accent)' : 'var(--border)'}`,
                background: !selectedDemo ? 'var(--accent-dim)' : 'var(--bg-surface)',
                textAlign: 'left',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontWeight: 700, fontSize: 12.5, color: 'var(--text-primary)' }}>
                  {t.onboarding.modeNormalTitle}
                </span>
                {!selectedDemo && <Check size={14} color="var(--accent)" />}
              </div>
              <span style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                {t.onboarding.modeNormalDesc}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setSelectedDemo(true)}
              style={{
                padding: '11px 12px',
                borderRadius: 9,
                border: `1.5px solid ${selectedDemo ? 'var(--ai-accent)' : 'var(--border)'}`,
                background: selectedDemo ? 'var(--ai-dim)' : 'var(--bg-surface)',
                textAlign: 'left',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span
                  style={{
                    fontWeight: 700,
                    fontSize: 12.5,
                    color: 'var(--text-primary)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                  }}
                >
                  <Sparkles size={13} color="var(--ai-accent)" /> {t.onboarding.modeDemoTitle}
                </span>
                {selectedDemo && <Check size={14} color="var(--ai-accent)" />}
              </div>
              <span style={{ fontSize: 11.5, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                {t.onboarding.modeDemoDesc}
              </span>
            </button>
          </div>
        </div>

        {/* 4. Version & GitHub Auto-Update (in Preferences mode) */}
        {!isFirstLaunch && updateInfo && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              padding: '10px 12px',
              borderRadius: 9,
              background: 'var(--bg-card)',
              border: '1px solid var(--border)',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>
                Termind <span className="mono">v{updateInfo.currentVersion}</span>
              </span>
              <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                {updateInfo.status === 'checking'
                  ? 'Checking GitHub Releases...'
                  : updateInfo.status === 'downloading'
                    ? `Downloading v${updateInfo.latestVersion} (${updateInfo.downloadPercent ?? 0}%)...`
                    : updateInfo.updateAvailable
                      ? `New release available: v${updateInfo.latestVersion}`
                      : updateInfo.status === 'up_to_date'
                        ? 'Up to date'
                        : updateInfo.status === 'error'
                          ? updateInfo.error || 'Update check failed'
                          : 'GitHub Releases auto-update'}
              </span>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              {updateInfo.updateAvailable && onInstallUpdate ? (
                <button
                  type="button"
                  className="btn btn-sm btn-ok"
                  disabled={updateInfo.status === 'downloading'}
                  onClick={onInstallUpdate}
                >
                  <Download size={12} /> Update v{updateInfo.latestVersion}
                </button>
              ) : (
                onCheckUpdates && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={updateInfo.status === 'checking'}
                    onClick={onCheckUpdates}
                  >
                    <RefreshCw size={12} className={updateInfo.status === 'checking' ? 'spin' : ''} />
                    Check updates
                  </button>
                )
              )}
            </div>
          </div>
        )}
      </div>

      <div className="dialog-foot">
        {!isFirstLaunch && onClose && (
          <button type="button" className="btn" onClick={onClose}>
            {t.common.cancel}
          </button>
        )}
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => onComplete(selectedDemo)}
        >
          {isFirstLaunch ? t.onboarding.startBtn : t.common.save}
        </button>
      </div>
    </dialog>
  );
};
