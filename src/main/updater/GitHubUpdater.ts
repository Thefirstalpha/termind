import { app, shell, type BrowserWindow } from 'electron';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AppUpdateInfo, UpdateInstallMode } from '../../shared/types';
import type { AuditLogger } from '../logging/AuditLogger';

const REPO_OWNER = 'Thefirstalpha';
const REPO_NAME = 'termind';
const LATEST_RELEASE_API = `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/releases/latest`;
const RELEASES_BASE_URL = `https://github.com/${REPO_OWNER}/${REPO_NAME}/releases`;

const ASSET_OS_TOKENS = ['win', 'mac', 'linux'] as const;
const ASSET_ARCH_TOKENS = ['x64', 'arm64'] as const;
const ASSET_SUFFIX_TOKENS = [
  '-setup.exe',
  '-portable.exe',
  '.dmg',
  '.zip',
  '.AppImage',
  '.deb',
  '.tar.gz',
] as const;

function parseNumericSemver(raw: string): string | null {
  const m = raw.trim().replace(/^v/i, '').match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return null;
  const major = Number.parseInt(m[1], 10);
  const minor = Number.parseInt(m[2], 10);
  const patch = Number.parseInt(m[3], 10);
  if (!Number.isFinite(major) || !Number.isFinite(minor) || !Number.isFinite(patch)) return null;
  return `${major}.${minor}.${patch}`;
}

function buildTrustedReleaseUrl(version: string | null): string {
  return version ? `${RELEASES_BASE_URL}/tag/v${version}` : RELEASES_BASE_URL;
}

/**
 * Reconstructs the official GitHub Release download URL strictly from
 * numeric semver + fixed allowlisted OS/arch/extension tokens (zero tainted input).
 */
function buildTrustedAssetDownloadUrl(version: string | null, rawAssetName?: string): string | null {
  if (!version || !rawAssetName) return null;
  const candidate = rawAssetName.trim();
  for (const osToken of ASSET_OS_TOKENS) {
    for (const archToken of ASSET_ARCH_TOKENS) {
      for (const suffix of ASSET_SUFFIX_TOKENS) {
        const expected = `Termind-${version}-${osToken}-${archToken}${suffix}`;
        if (candidate === expected) {
          return `${RELEASES_BASE_URL}/download/v${version}/${expected}`;
        }
      }
    }
  }
  return null;
}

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

export interface InstallContext {
  installDir: string;
  installMode: UpdateInstallMode;
  targetExecutable: string;
  isPortable: boolean;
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

export function detectInstallContext(
  platform: NodeJS.Platform = process.platform,
  execPath: string = process.execPath,
  isPackaged: boolean = app?.isPackaged ?? false,
  env: NodeJS.ProcessEnv = process.env
): InstallContext {
  const fallbackDir = path.dirname(execPath);

  if (!isPackaged) {
    return {
      installDir: fallbackDir,
      installMode: 'manual',
      targetExecutable: execPath,
      isPortable: false,
    };
  }

  if (platform === 'win32') {
    const portableExe = env.PORTABLE_EXECUTABLE_FILE?.trim();
    if (portableExe) {
      return {
        installDir: path.dirname(portableExe),
        installMode: 'portable_swap',
        targetExecutable: portableExe,
        isPortable: true,
      };
    }
    return {
      installDir: path.dirname(execPath),
      installMode: 'silent_nsis',
      targetExecutable: execPath,
      isPortable: false,
    };
  }

  if (platform === 'linux') {
    const appImage = env.APPIMAGE?.trim();
    if (appImage) {
      return {
        installDir: path.dirname(appImage),
        installMode: 'appimage_swap',
        targetExecutable: appImage,
        isPortable: true,
      };
    }
  }

  return {
    installDir: fallbackDir,
    installMode: 'manual',
    targetExecutable: execPath,
    isPortable: false,
  };
}

export function pickReleaseAsset(
  assets: GitHubReleaseAsset[],
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
  isPortable = false
): GitHubReleaseAsset | undefined {
  if (!assets || assets.length === 0) return undefined;
  const lower = assets.map((a) => ({ asset: a, name: a.name.toLowerCase() }));

  if (platform === 'win32') {
    if (isPortable) {
      return (
        lower.find((x) => x.name.endsWith('-portable.exe'))?.asset ||
        lower.find((x) => x.name.endsWith('-setup.exe'))?.asset ||
        lower.find((x) => x.name.endsWith('.exe'))?.asset
      );
    }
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

export interface WindowsSilentScriptOptions {
  pid: number;
  installerPath: string;
  installDir: string;
  targetExecutable: string;
  mode: 'silent_nsis' | 'portable_swap';
  needsElevation?: boolean;
}

/**
 * Generates a 100% GUI-subsystem VBScript (executed via wscript.exe //B //NoLogo)
 * so ZERO cmd.exe / PowerShell / Windows Terminal windows ever appear on screen:
 * 1. Waits via WMI + WScript.Sleep for the current Termind PID to exit cleanly.
 * 2. Runs the NSIS installer silently (/S /D=<installDir>, unquoted per NSIS spec)
 *    or swaps the portable executable via FileSystemObject.
 * 3. Automatically relaunches Termind and deletes temporary update files.
 */
export function buildWindowsSilentUpdateScript(opts: WindowsSilentScriptOptions): string {
  const escVbs = (s: string) => s.replace(/"/g, '""');

  const installer = escVbs(opts.installerPath);
  const installDir = escVbs(opts.installDir);
  const targetExe = escVbs(opts.targetExecutable);
  const installerExeName = escVbs(path.basename(opts.installerPath));

  let installBlock: string[];
  if (opts.mode === 'portable_swap') {
    installBlock = [
      'fso.CopyFile installer, targetExe, True',
    ];
  } else if (opts.needsElevation) {
    // Program Files or read-only directory: request UAC once via ShellExecute, still 100% silent
    installBlock = [
      'Set shellApp = CreateObject("Shell.Application")',
      'shellApp.ShellExecute installer, "/S /D=" & installDir, "", "runas", 0',
      'WScript.Sleep 1500',
      'For i = 1 To 180',
      `  Set instProcs = wmi.ExecQuery("SELECT ProcessId FROM Win32_Process WHERE Name = '${installerExeName}'")`,
      '  If instProcs.Count = 0 Then Exit For',
      '  WScript.Sleep 1000',
      'Next',
    ];
  } else {
    // NSIS requires /D= to be the LAST parameter and UNQUOTED even when path has spaces
    installBlock = [
      'shell.Run """" & installer & """ /S /D=" & installDir, 0, True',
    ];
  }

  return [
    'On Error Resume Next',
    'Set fso = CreateObject("Scripting.FileSystemObject")',
    'Set shell = CreateObject("WScript.Shell")',
    'Set wmi = GetObject("winmgmts:\\\\.\\root\\cimv2")',
    `pid = ${opts.pid}`,
    `installer = "${installer}"`,
    `installDir = "${installDir}"`,
    `targetExe = "${targetExe}"`,
    '',
    'For i = 1 To 40',
    '  Set procs = wmi.ExecQuery("SELECT ProcessId FROM Win32_Process WHERE ProcessId = " & pid)',
    '  If procs.Count = 0 Then Exit For',
    '  WScript.Sleep 400',
    'Next',
    'WScript.Sleep 800',
    '',
    ...installBlock,
    '',
    'WScript.Sleep 500',
    'If fso.FileExists(targetExe) Then',
    '  shell.Run """" & targetExe & """", 1, False',
    'End If',
    'If fso.FileExists(installer) Then fso.DeleteFile installer, True',
    'fso.DeleteFile WScript.ScriptFullName, True',
    '',
  ].join('\r\n');
}

function isDirWritable(dirPath: string): boolean {
  try {
    fs.accessSync(dirPath, fs.constants.W_OK);
    const probe = path.join(dirPath, `.termind-write-probe-${process.pid}`);
    fs.writeFileSync(probe, '');
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

export class GitHubUpdater {
  private state: AppUpdateInfo;
  private downloading = false;

  constructor(
    private getWindow: () => BrowserWindow | null,
    private logger: AuditLogger
  ) {
    const ctx = detectInstallContext();
    this.state = {
      currentVersion: this.getCurrentVersion(),
      updateAvailable: false,
      status: 'idle',
      installDir: ctx.installDir,
      installMode: ctx.installMode,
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
    const ctx = detectInstallContext();
    this.state = {
      ...this.state,
      currentVersion,
      installDir: ctx.installDir,
      installMode: ctx.installMode,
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
        this.state = {
          currentVersion,
          updateAvailable: false,
          installDir: ctx.installDir,
          installMode: ctx.installMode,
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
      const safeVersion = parseNumericSemver(latestTag);
      const latestVersion = safeVersion || latestTag.replace(/^v/i, '');
      const hasUpdate = Boolean(safeVersion && compareSemver(safeVersion, currentVersion) > 0);
      const asset = pickReleaseAsset(data.assets ?? [], process.platform, process.arch, ctx.isPortable);
      const safeReleaseUrl = buildTrustedReleaseUrl(safeVersion);
      const safeAssetUrl = buildTrustedAssetDownloadUrl(safeVersion, asset?.name);

      this.state = {
        currentVersion,
        latestVersion: latestVersion || currentVersion,
        updateAvailable: hasUpdate,
        releaseName: data.name || latestTag,
        releaseUrl: safeReleaseUrl,
        releaseNotes: data.body?.slice(0, 3000),
        publishedAt: data.published_at,
        assetName: safeAssetUrl ? asset?.name : undefined,
        assetUrl: safeAssetUrl ?? undefined,
        assetSize: asset?.size,
        installDir: ctx.installDir,
        installMode: ctx.installMode,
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

  public async openManualInstaller(): Promise<void> {
    const dest = this.state.downloadedPath;
    if (dest && fs.existsSync(dest)) {
      const openErr = await shell.openPath(dest);
      if (openErr) {
        throw new Error(openErr);
      }
      if (process.platform === 'win32' && dest.toLowerCase().endsWith('-setup.exe')) {
        setTimeout(() => app.quit(), 700);
      }
      return;
    }
    const safeReleaseUrl = buildTrustedReleaseUrl(
      this.state.latestVersion ? parseNumericSemver(this.state.latestVersion) : null
    );
    await shell.openExternal(safeReleaseUrl);
  }

  public async downloadAndInstall(): Promise<AppUpdateInfo> {
    if (this.downloading) return this.getState();

    if (!this.state.updateAvailable) {
      await this.checkForUpdates(false);
    }

    const safeVersion = this.state.latestVersion
      ? parseNumericSemver(this.state.latestVersion)
      : null;
    const safeAssetUrl = buildTrustedAssetDownloadUrl(safeVersion, this.state.assetName);
    const assetName = this.state.assetName;
    if (!safeAssetUrl || !assetName) {
      await shell.openExternal(buildTrustedReleaseUrl(safeVersion));
      return this.getState();
    }

    const ctx = detectInstallContext();
    this.downloading = true;
    this.state = {
      ...this.state,
      status: 'downloading',
      downloadPercent: 0,
      downloadedBytes: 0,
      totalBytes: this.state.assetSize || 0,
      installDir: ctx.installDir,
      installMode: ctx.installMode,
      error: undefined,
    };
    this.emit();

    try {
      const res = await fetch(safeAssetUrl, {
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
      let lastEmitTs = 0;

      const fileStream = fs.createWriteStream(destPath);
      const reader = res.body.getReader();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          fileStream.write(Buffer.from(value));
          receivedBytes += value.byteLength;
          const now = Date.now();
          const pct = totalBytes > 0 ? Math.min(100, Math.round((receivedBytes / totalBytes) * 100)) : 0;
          if (pct !== lastPct || now - lastEmitTs > 250) {
            lastPct = pct;
            lastEmitTs = now;
            this.state = {
              ...this.state,
              downloadPercent: pct,
              downloadedBytes: receivedBytes,
              totalBytes,
            };
            this.emit();
          }
        }
      }

      await new Promise<void>((resolve, reject) => {
        fileStream.on('error', reject);
        fileStream.end(() => resolve());
      });

      if (process.platform === 'linux' && destPath.toLowerCase().endsWith('.appimage')) {
        try {
          fs.chmodSync(destPath, 0o700);
        } catch {
          // ignore
        }
      }

      this.state = {
        ...this.state,
        status: 'installing',
        downloadPercent: 100,
        downloadedBytes: receivedBytes,
        totalBytes: totalBytes || receivedBytes,
        downloadedPath: destPath,
      };
      this.emit();

      this.logger.log({
        level: 'info',
        category: 'app',
        source: 'user',
        title: `Installation mise à jour v${this.state.latestVersion}`,
        message: `Mode : ${ctx.installMode} | Cible : ${ctx.installDir} | Fichier : ${destPath}`,
      });

      // 1. Windows silent in-place update (no NSIS wizard, no folder prompt, auto-relaunch)
      if (
        process.platform === 'win32' &&
        (ctx.installMode === 'silent_nsis' || ctx.installMode === 'portable_swap')
      ) {
        const needsElevation =
          ctx.installMode === 'silent_nsis' && !isDirWritable(ctx.installDir);
        const scriptContent = buildWindowsSilentUpdateScript({
          pid: process.pid,
          installerPath: destPath,
          installDir: ctx.installDir,
          targetExecutable: ctx.targetExecutable,
          mode: ctx.installMode,
          needsElevation,
        });
        const scriptPath = path.join(updatesDir, `apply-termind-update-${Date.now()}.vbs`);
        fs.writeFileSync(scriptPath, scriptContent, 'utf8');

        const wscriptExe = path.join(
          process.env.SystemRoot || 'C:\\Windows',
          'System32',
          'wscript.exe'
        );
        const child = spawn(wscriptExe, ['//B', '//NoLogo', scriptPath], {
          detached: true,
          stdio: 'ignore',
          windowsHide: true,
        });
        child.unref();

        // Give the renderer a brief moment to show the "Installing & restarting..." state
        setTimeout(() => app.quit(), 450);
        return this.getState();
      }

      // 2. Linux AppImage atomic in-place swap + relaunch
      if (process.platform === 'linux' && ctx.installMode === 'appimage_swap') {
        fs.copyFileSync(destPath, ctx.targetExecutable);
        fs.chmodSync(ctx.targetExecutable, 0o700);
        try {
          fs.unlinkSync(destPath);
        } catch {
          // ignore
        }
        const child = spawn(ctx.targetExecutable, [], {
          detached: true,
          stdio: 'ignore',
        });
        child.unref();
        setTimeout(() => app.quit(), 450);
        return this.getState();
      }

      // 3. Fallback (macOS .dmg, Linux .deb, or dev mode): open downloaded installer
      this.state = {
        ...this.state,
        status: 'ready',
      };
      this.emit();

      const openErr = await shell.openPath(destPath);
      if (openErr) {
        throw new Error(openErr);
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
