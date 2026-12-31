#!/usr/bin/env python3
"""
Termind Agent — Lightweight Linux Telemetry Daemon (Zero External Dependencies)
Listens strictly on 127.0.0.1:47291 so Termind tunnels to it over SSH port forwarding.
Provides high-frequency (500ms) CPU, per-core, RAM/Swap, Disk I/O, Network & Temperature metrics.
"""

import http.server
import json
import os
import platform
import signal
import socket
import sys
import threading
import time

VERSION = "1.0.0"
DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 47291
SAMPLE_INTERVAL = 0.5


def read_file(path: str, default: str = "") -> str:
    try:
        with open(path, "r", encoding="utf-8", errors="ignore") as f:
            return f.read()
    except OSError:
        return default


def parse_os_name() -> str:
    content = read_file("/etc/os-release")
    for line in content.splitlines():
        if line.startswith("PRETTY_NAME="):
            return line.split("=", 1)[1].strip().strip('"')
    return f"{platform.system()} {platform.release()}"


def parse_cpu_model() -> str:
    content = read_file("/proc/cpuinfo")
    for line in content.splitlines():
        if line.lower().startswith("model name") or line.lower().startswith("hardware"):
            parts = line.split(":", 1)
            if len(parts) == 2:
                return parts[1].strip()
    return platform.processor() or "Linux CPU"


def read_cpu_stat():
    lines = read_file("/proc/stat").splitlines()
    stats = {}
    for line in lines:
        if not line.startswith("cpu"):
            continue
        parts = line.split()
        label = parts[0]
        vals = [int(x) for x in parts[1:11]]
        while len(vals) < 10:
            vals.append(0)
        # user, nice, system, idle, iowait, irq, softirq, steal
        idle = vals[3] + vals[4]
        total = sum(vals[:8])
        stats[label] = {
            "user": vals[0] + vals[1],
            "system": vals[2] + vals[5] + vals[6],
            "idle": idle,
            "iowait": vals[4],
            "total": total,
        }
    return stats


def read_temperature():
    base = "/sys/class/thermal"
    if not os.path.isdir(base):
        return None
    best = None
    for entry in sorted(os.listdir(base)):
        if not entry.startswith("thermal_zone"):
            continue
        temp_raw = read_file(os.path.join(base, entry, "temp")).strip()
        if temp_raw.isdigit():
            c = int(temp_raw) / 1000.0
            if 5.0 < c < 130.0:
                zone_type = read_file(os.path.join(base, entry, "type")).strip().lower()
                if any(k in zone_type for k in ("x86_pkg", "cpu", "k10temp", "coretemp", "soc")):
                    return round(c, 1)
                if best is None:
                    best = round(c, 1)
    return best


def read_memory():
    raw = read_file("/proc/meminfo")
    info = {}
    for line in raw.splitlines():
        if ":" not in line:
            continue
        k, v = line.split(":", 1)
        num = v.strip().split()[0]
        if num.isdigit():
            info[k.strip()] = int(num) * 1024

    total = info.get("MemTotal", 0)
    avail = info.get("MemAvailable", info.get("MemFree", 0))
    buffers = info.get("Buffers", 0)
    cached = info.get("Cached", 0) + info.get("SReclaimable", 0)
    used = max(0, total - avail)
    swap_total = info.get("SwapTotal", 0)
    swap_free = info.get("SwapFree", 0)
    swap_used = max(0, swap_total - swap_free)

    return {
        "totalBytes": total,
        "usedBytes": used,
        "availableBytes": avail,
        "cachedBytes": cached,
        "buffersBytes": buffers,
        "usedPercent": round((used / total) * 100.0, 1) if total > 0 else 0.0,
        "swapTotalBytes": swap_total,
        "swapUsedBytes": swap_used,
        "swapPercent": round((swap_used / swap_total) * 100.0, 1) if swap_total > 0 else 0.0,
    }


def read_disks():
    ignored_fs = {
        "proc", "sysfs", "tmpfs", "devtmpfs", "devpts", "cgroup", "cgroup2",
        "pstore", "securityfs", "debugfs", "tracefs", "overlay", "squashfs",
        "autofs", "mqueue", "hugetlbfs", "fusectl", "configfs", "nsfs", "ramfs", "rpc_pipefs"
    }
    seen_devs = set()
    disks = []
    for line in read_file("/proc/mounts").splitlines():
        parts = line.split()
        if len(parts) < 3:
            continue
        dev, mount, fstype = parts[0], parts[1], parts[2]
        if fstype in ignored_fs or not dev.startswith("/"):
            continue
        if dev in seen_devs:
            continue
        seen_devs.add(dev)
        try:
            st = os.statvfs(mount)
            total = st.f_blocks * st.f_frsize
            avail = st.f_bavail * st.f_frsize
            free = st.f_bfree * st.f_frsize
            used = max(0, total - free)
            if total == 0:
                continue
            disks.append({
                "device": dev,
                "mountpoint": mount,
                "fsType": fstype,
                "totalBytes": total,
                "usedBytes": used,
                "availBytes": avail,
                "usedPercent": round((used / total) * 100.0, 1),
            })
        except OSError:
            continue
    return disks


def read_disk_sectors():
    read_sec = 0
    write_sec = 0
    for line in read_file("/proc/diskstats").splitlines():
        parts = line.split()
        if len(parts) < 14:
            continue
        name = parts[2]
        # Filter physical/virtual disks (avoid double counting partitions like sda1 if sda exists)
        if name.startswith(("loop", "ram", "dm-")):
            continue
        if (name.startswith(("sd", "vd", "hd", "xvd")) and name[-1].isdigit()):
            continue
        if name.startswith("nvme") and "p" in name:
            continue
        read_sec += int(parts[5])
        write_sec += int(parts[9])
    return read_sec * 512, write_sec * 512


def read_net_dev():
    result = {}
    for line in read_file("/proc/net/dev").splitlines()[2:]:
        if ":" not in line:
            continue
        iface, data = line.split(":", 1)
        iface = iface.strip()
        if iface == "lo":
            continue
        cols = data.split()
        if len(cols) >= 9:
            result[iface] = (int(cols[0]), int(cols[8]))
    return result


def detect_primary_ip() -> str:
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except OSError:
        return "127.0.0.1"


class MetricsSampler:
    def __init__(self):
        self.lock = threading.Lock()
        self.running = True
        self.hostname = socket.gethostname()
        self.os_name = parse_os_name()
        self.kernel = platform.release()
        self.arch = platform.machine()
        self.cpu_model = parse_cpu_model()
        self.ip = detect_primary_ip()
        self.prev_cpu = read_cpu_stat()
        self.prev_disk = read_disk_sectors()
        self.prev_net = read_net_dev()
        self.prev_time = time.monotonic()
        self.snapshot = self._build_snapshot(
            {"totalPercent": 0.0, "userPercent": 0.0, "systemPercent": 0.0, "iowaitPercent": 0.0, "cores": []},
            {"readBytesPerSec": 0, "writeBytesPerSec": 0},
            [],
        )

    def _build_snapshot(self, cpu_part, disk_io, net_list):
        uptime_raw = read_file("/proc/uptime").split()
        uptime_sec = int(float(uptime_raw[0])) if uptime_raw else 0
        load_raw = read_file("/proc/loadavg").split()
        load_avg = [float(load_raw[0]), float(load_raw[1]), float(load_raw[2])] if len(load_raw) >= 3 else [0.0, 0.0, 0.0]
        temp = read_temperature()
        cpu_obj = {
            **cpu_part,
            "loadAvg": load_avg,
        }
        if temp is not None:
            cpu_obj["temperatureC"] = temp

        return {
            "timestamp": int(time.time() * 1000),
            "mode": "agent",
            "intervalMs": int(SAMPLE_INTERVAL * 1000),
            "host": {
                "hostname": self.hostname,
                "os": self.os_name,
                "kernel": self.kernel,
                "arch": self.arch,
                "uptimeSeconds": uptime_sec,
                "ip": self.ip,
                "cpuModel": self.cpu_model,
                "cpuCount": max(1, len(cpu_part["cores"]) or (os.cpu_count() or 1)),
            },
            "cpu": cpu_obj,
            "memory": read_memory(),
            "disks": read_disks(),
            "diskIo": disk_io,
            "network": net_list,
        }

    def loop(self):
        while self.running:
            time.sleep(SAMPLE_INTERVAL)
            now = time.monotonic()
            dt = max(0.05, now - self.prev_time)
            cur_cpu = read_cpu_stat()
            cur_disk = read_disk_sectors()
            cur_net = read_net_dev()

            def calc_pct(prev, cur):
                d_total = max(1, cur["total"] - prev["total"])
                d_idle = max(0, cur["idle"] - prev["idle"])
                return round(max(0.0, min(100.0, ((d_total - d_idle) / d_total) * 100.0)), 1)

            agg_prev = self.prev_cpu.get("cpu")
            agg_cur = cur_cpu.get("cpu")
            if agg_prev and agg_cur:
                d_tot = max(1, agg_cur["total"] - agg_prev["total"])
                total_pct = calc_pct(agg_prev, agg_cur)
                user_pct = round(max(0.0, (agg_cur["user"] - agg_prev["user"]) / d_tot * 100.0), 1)
                sys_pct = round(max(0.0, (agg_cur["system"] - agg_prev["system"]) / d_tot * 100.0), 1)
                io_pct = round(max(0.0, (agg_cur["iowait"] - agg_prev["iowait"]) / d_tot * 100.0), 1)
            else:
                total_pct = user_pct = sys_pct = io_pct = 0.0

            core_keys = sorted(
                [k for k in cur_cpu.keys() if k != "cpu" and k[3:].isdigit()],
                key=lambda k: int(k[3:]),
            )
            cores = [
                calc_pct(self.prev_cpu.get(k, cur_cpu[k]), cur_cpu[k])
                for k in core_keys
            ]

            disk_io = {
                "readBytesPerSec": int(max(0, (cur_disk[0] - self.prev_disk[0]) / dt)),
                "writeBytesPerSec": int(max(0, (cur_disk[1] - self.prev_disk[1]) / dt)),
            }

            net_list = []
            for iface, (rx, tx) in cur_net.items():
                prx, ptx = self.prev_net.get(iface, (rx, tx))
                oper = read_file(f"/sys/class/net/{iface}/operstate", "unknown").strip() or "unknown"
                net_list.append({
                    "iface": iface,
                    "ip": self.ip if oper == "up" else "",
                    "rxBytesPerSec": int(max(0, (rx - prx) / dt)),
                    "txBytesPerSec": int(max(0, (tx - ptx) / dt)),
                    "rxTotalBytes": rx,
                    "txTotalBytes": tx,
                    "state": oper.upper(),
                })

            snap = self._build_snapshot(
                {
                    "totalPercent": total_pct,
                    "userPercent": user_pct,
                    "systemPercent": sys_pct,
                    "iowaitPercent": io_pct,
                    "cores": cores,
                },
                disk_io,
                net_list,
            )

            with self.lock:
                self.snapshot = snap
            self.prev_cpu = cur_cpu
            self.prev_disk = cur_disk
            self.prev_net = cur_net
            self.prev_time = now

    def get_snapshot(self):
        with self.lock:
            return self.snapshot


def main():
    if "--version" in sys.argv:
        print(f"termind-agent {VERSION}")
        return

    port = int(os.environ.get("TERMIND_AGENT_PORT", str(DEFAULT_PORT)))
    sampler = MetricsSampler()
    t = threading.Thread(target=sampler.loop, daemon=True)
    t.start()

    class Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self, format, *args):
            return

        def _send_json(self, code: int, payload):
            body = json.dumps(payload).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            if self.path == "/health":
                self._send_json(200, {
                    "ok": True,
                    "version": VERSION,
                    "sampleIntervalMs": int(SAMPLE_INTERVAL * 1000),
                })
            elif self.path == "/metrics":
                self._send_json(200, sampler.get_snapshot())
            else:
                self._send_json(404, {"error": "not found"})

    server = http.server.ThreadingHTTPServer((DEFAULT_HOST, port), Handler)  # NOSONAR - 127.0.0.1 loopback only, tunneled via SSH

    def handle_sig(*_):
        sampler.running = False
        threading.Thread(target=server.shutdown, daemon=True).start()

    signal.signal(signal.SIGTERM, handle_sig)
    signal.signal(signal.SIGINT, handle_sig)
    print(f"[termind-agent v{VERSION}] listening on {DEFAULT_HOST}:{port}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
