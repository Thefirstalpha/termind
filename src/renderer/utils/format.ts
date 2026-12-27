export function formatBytes(bytes: number, decimals = 1): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 o';
  const units = ['o', 'Ko', 'Mo', 'Go', 'To', 'Po'];
  const k = 1024;
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(k)));
  const val = bytes / k ** idx;
  return `${val.toFixed(idx === 0 ? 0 : decimals)} ${units[idx]}`;
}

export function formatRate(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '0 o/s';
  return `${formatBytes(bytesPerSec, 1)}/s`;
}

export function formatUptime(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(sec / 86400);
  const hours = Math.floor((sec % 86400) / 3600);
  const minutes = Math.floor((sec % 3600) / 60);
  if (days > 0) return `${days}j ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m ${sec % 60}s`;
}

export function formatDateShort(tsMs: number): string {
  if (!tsMs) return '—';
  const d = new Date(tsMs);
  return d.toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function splitFilename(name: string): { base: string; ext: string } {
  const lastDot = name.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === name.length - 1) {
    return { base: name, ext: '' };
  }
  return { base: name.slice(0, lastDot), ext: name.slice(lastDot) };
}

export function percentTone(pct: number): 'ok' | 'warn' | 'crit' {
  if (pct >= 88) return 'crit';
  if (pct >= 70) return 'warn';
  return 'ok';
}
