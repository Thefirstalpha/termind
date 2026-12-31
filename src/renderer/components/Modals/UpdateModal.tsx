import React, { useEffect, useId, useRef } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  ExternalLink,
  FolderCheck,
  Loader2,
  RefreshCw,
  RotateCw,
  Sparkles,
  X,
} from 'lucide-react';
import type { AppUpdateInfo } from '../../../shared/types';
import { useI18n } from '../../i18n';

interface UpdateModalProps {
  open: boolean;
  updateInfo: AppUpdateInfo | null;
  onStartInstall: () => void;
  onOpenManual: () => void;
  onCheckAgain: () => void;
  onClose: () => void;
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
}

export const UpdateModal: React.FC<UpdateModalProps> = ({
  open,
  updateInfo,
  onStartInstall,
  onOpenManual,
  onCheckAgain,
  onClose,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const { locale } = useI18n();
  const isFr = locale === 'fr';

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) dlg.showModal();
    else if (!open && dlg.open) dlg.close();
  }, [open]);

  if (!updateInfo) return null;

  const isDownloading = updateInfo.status === 'downloading';
  const isInstalling = updateInfo.status === 'installing';
  const isBusy = isDownloading || isInstalling;
  const isSilentMode =
    updateInfo.installMode === 'silent_nsis' ||
    updateInfo.installMode === 'portable_swap' ||
    updateInfo.installMode === 'appimage_swap';

  const pct = Math.max(0, Math.min(100, updateInfo.downloadPercent ?? 0));

  const modeLabel =
    updateInfo.installMode === 'silent_nsis'
      ? isFr
        ? 'Installation silencieuse en place (sans assistant ni demande de dossier)'
        : 'Silent in-place update (no wizard, keeps current folder)'
      : updateInfo.installMode === 'portable_swap'
        ? isFr
          ? 'Remplacement automatique de l’exécutable portable + redémarrage'
          : 'Automatic portable executable swap + relaunch'
        : updateInfo.installMode === 'appimage_swap'
          ? isFr
            ? 'Remplacement automatique de l’AppImage + redémarrage'
            : 'Automatic AppImage swap + relaunch'
          : isFr
            ? 'Téléchargement puis ouverture de l’installateur'
            : 'Download and open installer';

  const step1Done = isInstalling || updateInfo.status === 'ready';
  const step2Active = isInstalling;

  return (
    <dialog
      ref={dialogRef}
      className="termind-dialog onboarding-dialog"
      style={{ width: 'min(540px, calc(100vw - 32px))' }}
      aria-labelledby={titleId}
      onCancel={(e) => {
        if (isBusy) {
          e.preventDefault();
          return;
        }
        e.preventDefault();
        onClose();
      }}
    >
      <div className="dialog-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <img
            src="./icon.svg"
            alt="Termind"
            width={24}
            height={24}
            style={{ borderRadius: 6, display: 'block' }}
          />
          <h1 id={titleId} style={{ margin: 0, fontSize: 15 }}>
            {isFr ? 'Mise à jour Termind' : 'Termind Update'}
          </h1>
          {updateInfo.latestVersion && (
            <span
              className="badge badge-ok mono"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11 }}
            >
              v{updateInfo.currentVersion} <ArrowRight size={10} /> v{updateInfo.latestVersion}
            </span>
          )}
        </div>
        {!isBusy && (
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label={isFr ? 'Fermer' : 'Close'}
          >
            <X size={15} />
          </button>
        )}
      </div>

      <div className="dialog-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* Target installation directory & silent mode badge */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            padding: '10px 12px',
            borderRadius: 9,
            background: 'var(--bg-card)',
            border: '1px solid var(--border)',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              flexWrap: 'wrap',
            }}
          >
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 12,
                fontWeight: 600,
                color: isSilentMode ? 'var(--ok)' : 'var(--accent)',
              }}
            >
              <FolderCheck size={14} />
              {modeLabel}
            </span>
            {updateInfo.assetSize ? (
              <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                {formatBytes(updateInfo.assetSize)}
              </span>
            ) : null}
          </div>

          {updateInfo.installDir && (
            <div
              className="mono trunc"
              title={updateInfo.installDir}
              style={{
                fontSize: 11,
                color: 'var(--text-secondary)',
                padding: '4px 8px',
                borderRadius: 6,
                background: 'var(--bg-surface)',
                border: '1px solid var(--border)',
              }}
            >
              {updateInfo.installDir}
            </div>
          )}
        </div>

        {/* Live Progress Panel when Downloading / Installing */}
        {(isDownloading || isInstalling || updateInfo.status === 'ready') && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              padding: '12px 14px',
              borderRadius: 9,
              background: 'var(--bg-surface)',
              border: '1px solid var(--accent)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span
                style={{
                  fontSize: 12.5,
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 7,
                }}
              >
                {isInstalling ? (
                  <>
                    <RotateCw size={14} className="spin" color="var(--ok)" />
                    {isFr
                      ? 'Installation silencieuse et redémarrage...'
                      : 'Installing silently & restarting...'}
                  </>
                ) : isDownloading ? (
                  <>
                    <Loader2 size={14} className="spin" color="var(--accent)" />
                    {isFr
                      ? `Téléchargement de v${updateInfo.latestVersion}...`
                      : `Downloading v${updateInfo.latestVersion}...`}
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={14} color="var(--ok)" />
                    {isFr ? 'Installateur prêt' : 'Installer ready'}
                  </>
                )}
              </span>
              <span className="mono" style={{ fontSize: 12, fontWeight: 700, color: 'var(--accent)' }}>
                {pct}%
              </span>
            </div>

            {/* Progress Bar */}
            <div
              style={{
                height: 8,
                borderRadius: 999,
                background: 'var(--bg-hover)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${pct}%`,
                  height: '100%',
                  background: isInstalling ? 'var(--ok)' : 'var(--accent)',
                  transition: 'width 180ms ease',
                  borderRadius: 999,
                }}
              />
            </div>

            {updateInfo.totalBytes ? (
              <div
                className="mono"
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: 11,
                  color: 'var(--text-muted)',
                }}
              >
                <span>{updateInfo.assetName}</span>
                <span>
                  {formatBytes(updateInfo.downloadedBytes)} / {formatBytes(updateInfo.totalBytes)}
                </span>
              </div>
            ) : null}

            {/* 3-step checklist */}
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 5,
                paddingTop: 4,
                fontSize: 11.5,
                color: 'var(--text-secondary)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                {step1Done ? (
                  <CheckCircle2 size={13} color="var(--ok)" />
                ) : (
                  <Loader2 size={13} className="spin" color="var(--accent)" />
                )}
                <span>
                  {isFr ? '1. Téléchargement du package GitHub Release' : '1. Download GitHub Release package'}
                </span>
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 7,
                  opacity: step1Done ? 1 : 0.5,
                }}
              >
                {step2Active ? (
                  <Loader2 size={13} className="spin" color="var(--ok)" />
                ) : (
                  <Sparkles size={13} color="var(--text-muted)" />
                )}
                <span>
                  {isFr
                    ? '2. Mise à jour silencieuse dans le dossier existant'
                    : '2. Silent in-place installation in existing folder'}
                </span>
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 7,
                  opacity: step2Active ? 1 : 0.5,
                }}
              >
                <RotateCw size={13} color={step2Active ? 'var(--ok)' : 'var(--text-muted)'} />
                <span>
                  {isFr ? '3. Redémarrage automatique de Termind' : '3. Automatic Termind restart'}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Error Box */}
        {updateInfo.status === 'error' && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              padding: '10px 12px',
              borderRadius: 8,
              background: 'var(--crit-dim)',
              border: '1px solid var(--crit)',
              color: 'var(--crit)',
              fontSize: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 600 }}>
              <AlertTriangle size={14} />
              <span>{isFr ? 'Erreur lors de la mise à jour' : 'Update failed'}</span>
            </div>
            <div className="mono" style={{ fontSize: 11, whiteSpace: 'pre-wrap' }}>
              {updateInfo.error}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn-sm" onClick={onCheckAgain}>
                <RefreshCw size={12} /> {isFr ? 'Réessayer' : 'Retry'}
              </button>
              <button type="button" className="btn btn-sm" onClick={onOpenManual}>
                <ExternalLink size={12} />{' '}
                {isFr ? 'Ouvrir l’installateur manuellement' : 'Open installer manually'}
              </button>
            </div>
          </div>
        )}

        {/* Release Notes */}
        {updateInfo.releaseNotes && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
              {isFr ? 'Notes de version' : 'Release notes'}
              {updateInfo.publishedAt
                ? ` · ${new Date(updateInfo.publishedAt).toLocaleDateString(
                    isFr ? 'fr-FR' : 'en-US'
                  )}`
                : ''}
            </span>
            <div
              style={{
                maxHeight: 170,
                overflowY: 'auto',
                padding: '10px 12px',
                borderRadius: 8,
                background: 'var(--bg-surface)',
                border: '1px solid var(--border)',
                fontSize: 12,
                lineHeight: 1.5,
                color: 'var(--text-primary)',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
              }}
            >
              {updateInfo.releaseNotes}
            </div>
          </div>
        )}
      </div>

      <div className="dialog-foot" style={{ justifyContent: 'space-between' }}>
        <div>
          {updateInfo.releaseUrl && (
            <a
              href={updateInfo.releaseUrl}
              target="_blank"
              rel="noreferrer"
              className="btn btn-sm"
              style={{ textDecoration: 'none' }}
            >
              <ExternalLink size={12} /> GitHub
            </a>
          )}
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn" disabled={isBusy} onClick={onClose}>
            {isFr ? 'Plus tard' : 'Later'}
          </button>
          <button
            type="button"
            className="btn btn-ok"
            disabled={isBusy}
            onClick={onStartInstall}
          >
            {isBusy ? (
              <>
                <Loader2 size={13} className="spin" />
                {isInstalling
                  ? isFr
                    ? 'Installation...'
                    : 'Installing...'
                  : `${pct}%`}
              </>
            ) : (
              <>
                <Download size={13} />
                {isSilentMode
                  ? isFr
                    ? 'Mettre à jour & redémarrer'
                    : 'Update & Restart'
                  : isFr
                    ? 'Télécharger & installer'
                    : 'Download & Install'}
              </>
            )}
          </button>
        </div>
      </div>
    </dialog>
  );
};
