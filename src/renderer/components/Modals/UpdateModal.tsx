import React, { useEffect, useId, useRef } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  ExternalLink,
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
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
}

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^)]+\)|https?:\/\/[^\s)]+)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={key++} style={{ color: 'var(--text-primary)' }}>
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={key++}
          className="mono"
          style={{
            fontSize: 11,
            padding: '1px 5px',
            borderRadius: 4,
            background: 'var(--bg-hover)',
          }}
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('[')) {
      const linkMatch = token.match(/^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/);
      if (linkMatch) {
        parts.push(
          <a
            key={key++}
            href={linkMatch[2]}
            target="_blank"
            rel="noreferrer"
            style={{ color: 'var(--accent)', textDecoration: 'underline' }}
          >
            {linkMatch[1]}
          </a>
        );
      } else {
        parts.push(token);
      }
    } else {
      parts.push(
        <a
          key={key++}
          href={token}
          target="_blank"
          rel="noreferrer"
          style={{ color: 'var(--accent)', textDecoration: 'underline' }}
        >
          {token}
        </a>
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

const ReleaseNotesView: React.FC<{ notes: string; isFr: boolean }> = ({ notes, isFr }) => {
  const trimmed = notes.trim();
  const lines = trimmed.split(/\r?\n/);

  // Handle legacy GitHub auto-generated single-line "**Full Changelog**: https://..."
  if (lines.length === 1 && /^\*\*Full Changelog\*\*:\s*https?:\/\//i.test(trimmed)) {
    const url = trimmed.replace(/^\*\*Full Changelog\*\*:\s*/i, '').trim();
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <span style={{ color: 'var(--text-secondary)' }}>
          {isFr
            ? 'Améliorations et correctifs disponibles dans cette version.'
            : 'Improvements and bug fixes included in this release.'}
        </span>
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          style={{
            color: 'var(--accent)',
            fontSize: 11.5,
            fontWeight: 600,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            flexShrink: 0,
          }}
        >
          {isFr ? 'Voir le diff' : 'View diff'} <ExternalLink size={11} />
        </a>
      </div>
    );
  }

  const blocks: React.ReactNode[] = [];
  let listItems: React.ReactNode[] = [];

  const flushList = (keyPrefix: number) => {
    if (listItems.length > 0) {
      blocks.push(
        <ul
          key={`ul-${keyPrefix}`}
          style={{
            margin: '4px 0 8px',
            paddingLeft: 18,
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
          }}
        >
          {listItems}
        </ul>
      );
      listItems = [];
    }
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) {
      flushList(idx);
      return;
    }
    if (/^#{1,3}\s+/.test(line)) {
      flushList(idx);
      const heading = line.replace(/^#{1,3}\s+/, '');
      blocks.push(
        <div
          key={`h-${idx}`}
          style={{
            fontWeight: 700,
            fontSize: 12,
            color: 'var(--text-primary)',
            marginTop: blocks.length > 0 ? 8 : 0,
            marginBottom: 4,
          }}
        >
          {heading}
        </div>
      );
      return;
    }
    if (/^[-*]\s+/.test(line)) {
      listItems.push(
        <li key={`li-${idx}`} style={{ color: 'var(--text-secondary)' }}>
          {renderInlineMarkdown(line.replace(/^[-*]\s+/, ''))}
        </li>
      );
      return;
    }
    flushList(idx);
    blocks.push(
      <p key={`p-${idx}`} style={{ margin: '4px 0', color: 'var(--text-secondary)' }}>
        {renderInlineMarkdown(line)}
      </p>
    );
  });
  flushList(lines.length);

  return <>{blocks}</>;
};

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
  const step1Done = isInstalling || updateInfo.status === 'ready';
  const step2Active = isInstalling;

  return (
    <dialog
      ref={dialogRef}
      className="termind-dialog onboarding-dialog"
      style={{ width: 'min(520px, calc(100vw - 32px))' }}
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
            {isFr ? 'Mise à jour disponible' : 'Update Available'}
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
        {/* Clean summary line */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            fontSize: 12.5,
            color: 'var(--text-secondary)',
          }}
        >
          <span>
            {isFr
              ? 'Une nouvelle version de Termind est prête à être installée.'
              : 'A new version of Termind is ready to install.'}
          </span>
          {updateInfo.assetSize ? (
            <span className="badge badge-muted mono" style={{ flexShrink: 0 }}>
              {formatBytes(updateInfo.assetSize)}
            </span>
          ) : null}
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
                    {isFr ? 'Installation et redémarrage...' : 'Installing & restarting...'}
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
                    {isFr ? 'Prêt à installer' : 'Ready to install'}
                  </>
                )}
              </span>
              <span className="mono" style={{ fontSize: 12, fontWeight: 700, color: 'var(--accent)' }}>
                {pct}%
              </span>
            </div>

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
                  {isFr ? '1. Téléchargement de la mise à jour' : '1. Downloading update'}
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
                <span>{isFr ? '2. Installation automatique' : '2. Automatic installation'}</span>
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
                <span>{isFr ? '3. Redémarrage de Termind' : '3. Restarting Termind'}</span>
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
                {isFr ? 'Ouvrir manuellement' : 'Open manually'}
              </button>
            </div>
          </div>
        )}

        {/* Formatted Release Notes */}
        {updateInfo.releaseNotes && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)' }}>
              {isFr ? 'Nouveautés' : "What's new"}
              {updateInfo.publishedAt
                ? ` · ${new Date(updateInfo.publishedAt).toLocaleDateString(
                    isFr ? 'fr-FR' : 'en-US'
                  )}`
                : ''}
            </span>
            <div
              style={{
                maxHeight: 200,
                overflowY: 'auto',
                padding: '11px 13px',
                borderRadius: 8,
                background: 'var(--bg-surface)',
                border: '1px solid var(--border)',
                fontSize: 12,
                lineHeight: 1.5,
              }}
            >
              <ReleaseNotesView notes={updateInfo.releaseNotes} isFr={isFr} />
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
