import type {
  DiskPartition,
  DockerContainer,
  NetworkInterfaceMetrics,
  ProcessInfo,
  SystemdService,
  SystemMetricsSnapshot,
} from '../../shared/types';

export interface RawCpuSample {
  user: number;
  system: number;
  idle: number;
  iowait: number;
  total: number;
}

export interface TelemetryDeltaState {
  prevTimeMs: number;
  prevCpu: Record<string, RawCpuSample>;
  prevDiskReadBytes: number;
  prevDiskWriteBytes: number;
  prevNet: Record<string, { rx: number; tx: number }>;
}

/**
 * Single batched POSIX shell command that reads all Linux /proc metrics
 * in one SSH exec round-trip with minimal server overhead.
 */
export const AGENTLESS_PROBE_COMMAND = `sh -c '
echo "===HOST==="
hostname 2>/dev/null || echo linux
uname -rm 2>/dev/null
grep -m1 "^PRETTY_NAME=" /etc/os-release 2>/dev/null | cut -d= -f2- | tr -d "\\""
grep -m1 "model name\\|Hardware" /proc/cpuinfo 2>/dev/null | cut -d: -f2-
ip -o -4 addr show scope global 2>/dev/null | awk "{print \\$2, \\$4}" | head -n 10
echo "===UPTIME==="
cat /proc/uptime 2>/dev/null
echo "===LOAD==="
cat /proc/loadavg 2>/dev/null
echo "===CPU==="
grep "^cpu" /proc/stat 2>/dev/null
echo "===TEMP==="
for z in /sys/class/thermal/thermal_zone*/temp; do [ -r "$z" ] && echo "$(cat "$(dirname "$z")/type" 2>/dev/null):$(cat "$z" 2>/dev/null)"; done | head -n 8
echo "===MEM==="
cat /proc/meminfo 2>/dev/null | head -n 30
echo "===DF==="
df -PTB1 -x tmpfs -x devtmpfs -x squashfs -x overlay 2>/dev/null | tail -n +2
echo "===DISKIO==="
cat /proc/diskstats 2>/dev/null
echo "===NET==="
tail -n +3 /proc/net/dev 2>/dev/null
'`;

export function parseAgentlessProbe(
  raw: string,
  prevState: TelemetryDeltaState | null,
  intervalMs: number
): { snapshot: SystemMetricsSnapshot; nextState: TelemetryDeltaState } {
  const sections: Record<string, string[]> = {};
  let current = '';
  for (const line of raw.split(/\r?\n/)) {
    const match = line.match(/^===([A-Z]+)===$/);
    if (match) {
      current = match[1];
      sections[current] = [];
    } else if (current) {
      sections[current].push(line);
    }
  }

  const nowMs = Date.now();
  const dtSec = prevState ? Math.max(0.25, (nowMs - prevState.prevTimeMs) / 1000) : intervalMs / 1000;

  // --- HOST ---
  const hostLines = sections.HOST ?? [];
  const hostname = (hostLines[0] || 'linux-server').trim();
  const unameParts = (hostLines[1] || '6.x x86_64').trim().split(/\s+/);
  const kernel = unameParts[0] || 'Linux';
  const arch = unameParts[1] || 'x86_64';
  const os = (hostLines[2] || 'Linux').trim() || 'Linux';
  const cpuModel = (hostLines[3] || 'Linux CPU').trim() || 'Linux CPU';

  const ifaceIps: Record<string, string> = {};
  let primaryIp = '';
  for (const ipLine of hostLines.slice(4)) {
    const parts = ipLine.trim().split(/\s+/);
    if (parts.length >= 2) {
      const ipClean = parts[1].split('/')[0];
      ifaceIps[parts[0]] = ipClean;
      if (!primaryIp && ipClean !== '127.0.0.1') primaryIp = ipClean;
    }
  }

  // --- UPTIME & LOAD ---
  const uptimeParts = (sections.UPTIME?.[0] || '0').trim().split(/\s+/);
  const uptimeSeconds = Math.floor(Number.parseFloat(uptimeParts[0] || '0') || 0);

  const loadParts = (sections.LOAD?.[0] || '0 0 0').trim().split(/\s+/);
  const loadAvg: [number, number, number] = [
    Number.parseFloat(loadParts[0] || '0') || 0,
    Number.parseFloat(loadParts[1] || '0') || 0,
    Number.parseFloat(loadParts[2] || '0') || 0,
  ];

  // --- CPU ---
  const curCpu: Record<string, RawCpuSample> = {};
  for (const line of sections.CPU ?? []) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 5 || !parts[0].startsWith('cpu')) continue;
    const nums = parts.slice(1, 11).map((n) => Number.parseInt(n, 10) || 0);
    while (nums.length < 8) nums.push(0);
    const user = nums[0] + nums[1];
    const system = nums[2] + nums[5] + nums[6];
    const idle = nums[3] + nums[4];
    const iowait = nums[4];
    const total = nums.slice(0, 8).reduce((a, b) => a + b, 0);
    curCpu[parts[0]] = { user, system, idle, iowait, total };
  }

  const calcPct = (prev: RawCpuSample | undefined, cur: RawCpuSample | undefined) => {
    if (!cur) return 0;
    if (!prev) return 0;
    const dTotal = cur.total - prev.total;
    if (dTotal <= 0) return 0;
    const dIdle = Math.max(0, cur.idle - prev.idle);
    return round1(clamp(((dTotal - dIdle) / dTotal) * 100, 0, 100));
  };

  let totalPercent = 0;
  let userPercent = 0;
  let systemPercent = 0;
  let iowaitPercent = 0;
  if (curCpu.cpu && prevState?.prevCpu.cpu) {
    const prev = prevState.prevCpu.cpu;
    const cur = curCpu.cpu;
    const dTotal = Math.max(1, cur.total - prev.total);
    totalPercent = calcPct(prev, cur);
    userPercent = round1(clamp(((cur.user - prev.user) / dTotal) * 100, 0, 100));
    systemPercent = round1(clamp(((cur.system - prev.system) / dTotal) * 100, 0, 100));
    iowaitPercent = round1(clamp(((cur.iowait - prev.iowait) / dTotal) * 100, 0, 100));
  }

  const coreKeys = Object.keys(curCpu)
    .filter((k) => k !== 'cpu' && /^cpu\d+$/.test(k))
    .sort((a, b) => Number.parseInt(a.slice(3), 10) - Number.parseInt(b.slice(3), 10));
  const cores = coreKeys.map((k) => calcPct(prevState?.prevCpu[k], curCpu[k]));

  // --- TEMP ---
  let temperatureC: number | undefined;
  for (const tLine of sections.TEMP ?? []) {
    const [zType, rawTemp] = tLine.split(':');
    const val = Number.parseInt((rawTemp || '').trim(), 10);
    if (!Number.isNaN(val) && val > 5000 && val < 130000) {
      const c = round1(val / 1000);
      if (/x86_pkg|cpu|coretemp|k10temp|soc/i.test(zType || '')) {
        temperatureC = c;
        break;
      }
      if (temperatureC === undefined) temperatureC = c;
    }
  }

  // --- MEMORY ---
  const memMap: Record<string, number> = {};
  for (const line of sections.MEM ?? []) {
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim();
    const num = Number.parseInt(line.slice(idx + 1).trim().split(/\s+/)[0] || '0', 10);
    if (!Number.isNaN(num)) memMap[key] = num * 1024;
  }
  const totalBytes = memMap.MemTotal || 0;
  const availableBytes = memMap.MemAvailable ?? memMap.MemFree ?? 0;
  const buffersBytes = memMap.Buffers || 0;
  const cachedBytes = (memMap.Cached || 0) + (memMap.SReclaimable || 0);
  const usedBytes = Math.max(0, totalBytes - availableBytes);
  const swapTotalBytes = memMap.SwapTotal || 0;
  const swapFree = memMap.SwapFree || 0;
  const swapUsedBytes = Math.max(0, swapTotalBytes - swapFree);

  // --- DISKS ---
  const disks: DiskPartition[] = [];
  const seenDevices = new Set<string>();
  for (const line of sections.DF ?? []) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 7) continue;
    const [device, fsType, totalStr, usedStr, availStr, , ...mountParts] = parts;
    if (!device.startsWith('/') || seenDevices.has(device)) continue;
    seenDevices.add(device);
    const total = Number.parseInt(totalStr, 10) || 0;
    const used = Number.parseInt(usedStr, 10) || 0;
    const avail = Number.parseInt(availStr, 10) || 0;
    if (total <= 0) continue;
    disks.push({
      device,
      fsType,
      mountpoint: mountParts.join(' '),
      totalBytes: total,
      usedBytes: used,
      availBytes: avail,
      usedPercent: round1((used / total) * 100),
    });
  }

  // --- DISK IO ---
  let diskReadBytes = 0;
  let diskWriteBytes = 0;
  for (const line of sections.DISKIO ?? []) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 14) continue;
    const devName = parts[2];
    if (/^(loop|ram|dm-)/.test(devName)) continue;
    if (/^(sd|vd|hd|xvd)[a-z]+\d+$/.test(devName)) continue;
    if (/^nvme\d+n\d+p\d+$/.test(devName)) continue;
    diskReadBytes += (Number.parseInt(parts[5], 10) || 0) * 512;
    diskWriteBytes += (Number.parseInt(parts[9], 10) || 0) * 512;
  }
  const readBytesPerSec = prevState
    ? Math.max(0, Math.round((diskReadBytes - prevState.prevDiskReadBytes) / dtSec))
    : 0;
  const writeBytesPerSec = prevState
    ? Math.max(0, Math.round((diskWriteBytes - prevState.prevDiskWriteBytes) / dtSec))
    : 0;

  // --- NETWORK ---
  const curNet: Record<string, { rx: number; tx: number }> = {};
  const network: NetworkInterfaceMetrics[] = [];
  for (const line of sections.NET ?? []) {
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const iface = line.slice(0, idx).trim();
    if (!iface || iface === 'lo') continue;
    const cols = line.slice(idx + 1).trim().split(/\s+/);
    if (cols.length < 9) continue;
    const rx = Number.parseInt(cols[0], 10) || 0;
    const tx = Number.parseInt(cols[8], 10) || 0;
    curNet[iface] = { rx, tx };
    const prev = prevState?.prevNet[iface];
    const rxRate = prev ? Math.max(0, Math.round((rx - prev.rx) / dtSec)) : 0;
    const txRate = prev ? Math.max(0, Math.round((tx - prev.tx) / dtSec)) : 0;
    network.push({
      iface,
      ip: ifaceIps[iface] || '',
      rxBytesPerSec: rxRate,
      txBytesPerSec: txRate,
      rxTotalBytes: rx,
      txTotalBytes: tx,
      state: ifaceIps[iface] ? 'UP' : 'DOWN',
    });
  }

  const snapshot: SystemMetricsSnapshot = {
    timestamp: nowMs,
    mode: 'agentless',
    intervalMs,
    host: {
      hostname,
      os,
      kernel,
      arch,
      uptimeSeconds,
      ip: primaryIp || '127.0.0.1',
      cpuModel,
      cpuCount: Math.max(1, cores.length),
    },
    cpu: {
      totalPercent,
      userPercent,
      systemPercent,
      iowaitPercent,
      cores,
      loadAvg,
      temperatureC,
    },
    memory: {
      totalBytes,
      usedBytes,
      availableBytes,
      cachedBytes,
      buffersBytes,
      usedPercent: totalBytes > 0 ? round1((usedBytes / totalBytes) * 100) : 0,
      swapTotalBytes,
      swapUsedBytes,
      swapPercent: swapTotalBytes > 0 ? round1((swapUsedBytes / swapTotalBytes) * 100) : 0,
    },
    disks,
    diskIo: {
      readBytesPerSec,
      writeBytesPerSec,
    },
    network,
  };

  return {
    snapshot,
    nextState: {
      prevTimeMs: nowMs,
      prevCpu: curCpu,
      prevDiskReadBytes: diskReadBytes,
      prevDiskWriteBytes: diskWriteBytes,
      prevNet: curNet,
    },
  };
}

export function parseProcessList(output: string): ProcessInfo[] {
  const result: ProcessInfo[] = [];
  const lines = output.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('PID')) continue;
    // pid ppid user pcpu pmem rss stat etime args...
    const match = trimmed.match(
      /^(\d+)\s+(\d+)\s+(\S+)\s+([\d.]+)\s+([\d.]+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(.+)$/
    );
    if (!match) continue;
    result.push({
      pid: Number.parseInt(match[1], 10),
      ppid: Number.parseInt(match[2], 10),
      user: match[3],
      cpuPercent: Number.parseFloat(match[4]) || 0,
      memPercent: Number.parseFloat(match[5]) || 0,
      rssBytes: (Number.parseInt(match[6], 10) || 0) * 1024,
      state: match[7],
      started: match[8],
      command: match[9],
    });
  }
  return result;
}

export function parseSystemdServices(output: string): SystemdService[] {
  const result: SystemdService[] = [];
  for (const line of output.split(/\r?\n/)) {
    const clean = line.replace(/^[●\s]+/, '').trim();
    if (!clean) continue;
    const parts = clean.split(/\s+/);
    if (parts.length < 4 || !parts[0].endsWith('.service')) continue;
    result.push({
      name: parts[0],
      loadState: parts[1],
      activeState: parts[2],
      subState: parts[3],
      description: parts.slice(4).join(' '),
    });
  }
  return result;
}

export function parseDockerPsAndStats(
  psOutput: string,
  statsOutput: string
): DockerContainer[] {
  const statsMap = new Map<string, { cpuPercent?: number; memUsage?: string; memPercent?: number }>();
  for (const line of statsOutput.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const [id, cpuStr, memUsage, memPctStr] = line.split('\t');
    if (!id) continue;
    statsMap.set(id.trim().slice(0, 12), {
      cpuPercent: Number.parseFloat((cpuStr || '').replace('%', '')) || 0,
      memUsage: (memUsage || '').trim(),
      memPercent: Number.parseFloat((memPctStr || '').replace('%', '')) || 0,
    });
  }

  const containers: DockerContainer[] = [];
  for (const line of psOutput.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const [id, name, image, status, stateRaw, ports, created] = line.split('\t');
    if (!id) continue;
    const shortId = id.trim().slice(0, 12);
    const stat = statsMap.get(shortId);
    const normalizedState = (stateRaw || '').toLowerCase().trim();
    const state: DockerContainer['state'] =
      normalizedState === 'running' ||
      normalizedState === 'exited' ||
      normalizedState === 'paused' ||
      normalizedState === 'restarting' ||
      normalizedState === 'created'
        ? normalizedState
        : 'other';

    containers.push({
      id: shortId,
      name: (name || shortId).replace(/^\//, ''),
      image: image || '',
      status: status || state,
      state,
      ports: ports || '',
      created: created || '',
      cpuPercent: stat?.cpuPercent,
      memUsage: stat?.memUsage,
      memPercent: stat?.memPercent,
    });
  }
  return containers;
}

export function formatPosixPermissions(mode: number, isDir: boolean, isSymlink: boolean): string {
  const prefix = isSymlink ? 'l' : isDir ? 'd' : '-';
  const perms = [
    mode & 0o400 ? 'r' : '-',
    mode & 0o200 ? 'w' : '-',
    mode & 0o100 ? 'x' : '-',
    mode & 0o040 ? 'r' : '-',
    mode & 0o020 ? 'w' : '-',
    mode & 0o010 ? 'x' : '-',
    mode & 0o004 ? 'r' : '-',
    mode & 0o002 ? 'w' : '-',
    mode & 0o001 ? 'x' : '-',
  ].join('');
  return prefix + perms;
}

/**
 * Extract current working directory from terminal stream via OSC 7 or common shell prompts.
 */
export function detectCwdFromTerminalChunk(chunk: string, username: string): string | null {
  // 1. Standard OSC 7: ESC ] 7 ; file://hostname/path BEL (or ESC \)
  const osc7 = chunk.match(/\x1b\]7;file:\/\/[^/\x07\x1b]*(\/[^\x07\x1b]*)(?:\x07|\x1b\\)/);
  if (osc7?.[1]) {
    try {
      return decodeURIComponent(osc7[1]);
    } catch {
      return osc7[1];
    }
  }

  // 2. Strip ANSI escapes and check standard Linux prompt: user@host:/path$ or [user@host /path]#
  const stripped = chunk.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '');
  const promptMatch = stripped.match(/[\w.-]+@[\w.-]+:(\/[^\s$#]*|~(?:\/[^\s$#]*)?)\s*[$#]\s*$/);
  if (promptMatch?.[1]) {
    const rawPath = promptMatch[1];
    if (rawPath === '~') {
      return username === 'root' ? '/root' : `/home/${username}`;
    }
    if (rawPath.startsWith('~/')) {
      const home = username === 'root' ? '/root' : `/home/${username}`;
      return `${home}${rawPath.slice(1)}`;
    }
    return rawPath;
  }

  return null;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}
