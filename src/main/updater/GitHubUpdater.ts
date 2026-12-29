import { app, shell, type BrowserWindow } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AppUpdateInfo } from '../../shared/types';
import type { AuditLogger } from '../logging/AuditLogger';

const REPO_OWNER = 'Thefirstalpha';
const REPO_NAME = 'termind';
const LATEST_RELEASE_API = `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/releases/latest`;

export interface GitHubReleaseAsset {
  name: string;
  browser_download_url: string;
  size: number;
}

interface GitHubReleaseResponse {
  tag_name?: string;
  name?: string;
  html_url?: string;
  body?: string;
  published_at?: string;
  assets?: GitHubReleaseAsset[];
}

export function compareSemver(a: string, b: string): number {
  const parse = (v: string) =>
    v
      .trim()
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((n) => Number.parseInt(n, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

export function pickReleaseAsset(
  assets: GitHubReleaseAsset[],
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch
): GitHubReleaseAsset | undefined {
  if (!assets || assets.length === 0) return undefined;
  const lower = assets.map((a) => ({ asset: a, name: a.name.toLowerCase() }));

  if (platform === 'win32') {
    return (
      lower.find((x) => x.name.endsWith('-setup.exe'))?.asset ||
      lower.find((x) => x.name.endsWith('.exe'))?.asset
    );
  }
  if (platform === 'darwin') {
    const archHint = arch === 'arm64' ? 'arm64' : 'x64';
    return (
      lower.find((x) => x.name.endsWith('.dmg') && x.name.includes(archHint))?.asset ||
      lower.find((x) => x.name.endsWith('.dmg'))?.asset ||
      lower.find((x) => x.name.endsWith('.zip') && x.name.includes(archHint))?.asset
    );
  }
  // Linux
  return (
    lower.find((x) => x.name.endsWith('.appimage'))?.asset ||
    lower.find((x) => x.name.endsWith('.deb'))?.asset ||
    lower.find((x) => x.name.endsWith('.tar.gz'))?.asset
  );
}

export class GitHubUpdater {
  private state: AppUpdateInfo;
  private downloading = false;

  constructor(
    private getWindow: () => BrowserWindow | null,
    private logger: AuditLogger
  ) {
    this.state = {
      currentVersion: this.getCurrentVersion(),
      updateAvailable: false,
      status: 'idle',
    };
  }

  public getCurrentVersion(): string {
    try {
      return app.getVersion() || '1.0.0';
    } catch {
      return '1.0.0';
    }
  }

  public getState(): AppUpdateInfo {
    return { ...this.state };
  }

  private emit(): void {
    const win = this.getWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('termind:update:status', { ...this.state });
    }
  }

  public async checkForUpdates(silent = false): Promise<AppUpdateInfo> {
    const currentVersion = this.getCurrentVersion();
    this.state = {
      ...this.state,
      currentVersion,
      status: 'checking',
      error: undefined,
    };
    this.emit();

    try {
      const res = await fetch(LATEST_RELEASE_API, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': `Termind/${currentVersion}`,
        },
        signal: AbortSignal.timeout(10000),
      });

      if (res.status === 404) {
        // Repo has no published release yet
        this.state = {
          currentVersion,
          updateAvailable: false,
          status: 'up_to_date',
        };
        this.emit();
        return this.getState();
      }

      if (!res.ok) {
        throw new Error(`GitHub API HTTP ${res.status}`);
      }

      const data = (await res.json()) as GitHubReleaseResponse;
      const latestTag = (data.tag_name || '').trim();
      const latestVersion = latestTag.replace(/^v/i, '');
      const hasUpdate = Boolean(latestVersion && compareSemver(latestVersion, currentVersion) > 0);
      const asset = pickReleaseAsset(data.assets ?? []);

      this.state = {
        currentVersion,
        latestVersion: latestVersion || currentVersion,
        updateAvailable: hasUpdate,
        releaseName: data.name || latestTag,
        releaseUrl: data.html_url || `https://github.com/${REPO_OWNER}/${REPO_NAME}/releases`,
        releaseNotes: data.body?.slice(0, 2000),
        publishedAt: data.published_at,
        assetName: asset?.name,
        assetUrl: asset?.browser_download_url,
        assetSize: asset?.size,
        status: hasUpdate ? 'available' : 'up_to_date',
      };
      this.emit();

      if (hasUpdate) {
        this.logger.log({
          level: 'info',
          category: 'app',
          source: 'system',
          title: `Mise à jour disponible : v${latestVersion}`,
          message: `Version actuelle : v${currentVersion}. Nouvelle release GitHub disponible (${asset?.name || this.state.releaseUrl}).`,
        });
      }
      return this.getState();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.state = {
        ...this.state,
        currentVersion,
        status: silent ? 'idle' : 'error',
        error: silent ? undefined : msg,
      };
      this.emit();
      return this.getState();
    }
  }

  public async downloadAndInstall(): Promise<AppUpdateInfo> {
    if (this.downloading) return this.getState();

    if (!this.state.updateAvailable) {
      await this.checkForUpdates(false);
    }

    const assetUrl = this.state.assetUrl;
    const assetName = this.state.assetName;
    if (!assetUrl || !assetName) {
      if (this.state.releaseUrl) {
        await shell.openExternal(this.state.releaseUrl);
      }
      return this.getState();
    }

    this.downloading = true;
    this.state = {
      ...this.state,
      status: 'downloading',
      downloadPercent: 0,
      error: undefined,
    };
    this.emit();

    try {
      const res = await fetch(assetUrl, {
        headers: { 'User-Agent': `Termind/${this.state.currentVersion}` },
        redirect: 'follow',
      });
      if (!res.ok || !res.body) {
        throw new Error(`Téléchargement impossible (HTTP ${res.status})`);
      }

      const updatesDir = path.join(os.tmpdir(), 'termind-updates');
      fs.mkdirSync(updatesDir, { recursive: true });
      const destPath = path.join(updatesDir, path.basename(assetName));

      const totalBytes = Number(res.headers.get('content-length') || this.state.assetSize || 0);
      let receivedBytes = 0;
      let lastPct = -1;

      const fileStream = fs.createWriteStream(destPath);
      const reader = res.body.getReader();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          fileStream.write(Buffer.from(value));
          receivedBytes += value.byteLength;
          if (totalBytes > 0) {
            const pct = Math.min(100, Math.round((receivedBytes / totalBytes) * 100));
            if (pct !== lastPct) {
              lastPct = pct;
              this.state = { ...this.state, downloadPercent: pct };
              this.emit();
            }
          }
        }
      }

      await new Promise<void>((resolve, reject) => {
        fileStream.on('error', reject);
        fileStream.end(() => resolve());
      });

      if (process.platform === 'linux' && destPath.toLowerCase().endsWith('.appimage')) {
        try {
          fs.chmodSync(destPath, 0o755);
        } catch {
          // ignore
        }
      }

      this.state = {
        ...this.state,
        status: 'ready',
        downloadPercent: 100,
        downloadedPath: destPath,
      };
      this.emit();

      this.logger.log({
        level: 'info',
        category: 'app',
        source: 'user',
        title: `Installation mise à jour v${this.state.latestVersion}`,
        message: `Fichier téléchargé : ${destPath}`,
      });

      const openErr = await shell.openPath(destPath);
      if (openErr) {
        throw new Error(openErr);
      }

      // On Windows NSIS installer, close Termind cleanly so the setup can replace app binaries
      if (process.platform === 'win32' && destPath.toLowerCase().endsWith('-setup.exe')) {
        setTimeout(() => app.quit(), 700);
      }

      return this.getState();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.state = {
        ...this.state,
        status: 'error',
        error: msg,
      };
      this.emit();
      return this.getState();
    } finally {
      this.downloading = false;
    }
  }
}
