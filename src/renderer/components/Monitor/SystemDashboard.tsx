import React from 'react';
import {
  Activity,
  Cpu,
  HardDrive,
  MemoryStick,
  Network,
  Server,
  Thermometer,
  Zap,
} from 'lucide-react';
import type { SystemMetricsSnapshot } from '../../../shared/types';
import { formatBytes, formatRate, formatUptime, percentTone } from '../../utils/format';
import { SparklineChart } from './SparklineChart';

interface SystemDashboardProps {
  snapshot: SystemMetricsSnapshot | null;
  history: SystemMetricsSnapshot[];
  onOpenAgentModal: () => void;
}

export const SystemDashboard: React.FC<SystemDashboardProps> = ({
  snapshot,
  history,
  onOpenAgentModal,
}) => {
  if (!snapshot) {
    return (
      <div className="view-scroll" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
          <Activity size={28} color="var(--accent)" style={{ marginBottom: 8 }} />
          <div>Collecte des métriques système en cours...</div>
        </div>
      </div>
    );
  }

  const cpuSeries = history.map((h) => h.cpu.totalPercent);
  const memSeries = history.map((h) => h.memory.usedPercent);
  const rxSeries = history.map((h) =>
    h.network.reduce((sum, n) => sum + n.rxBytesPerSec, 0)
  );
  const txSeries = history.map((h) =>
    h.network.reduce((sum, n) => sum + n.txBytesPerSec, 0)
  );

  const totalRx = snapshot.network.reduce((s, n) => s + n.rxBytesPerSec, 0);
  const totalTx = snapshot.network.reduce((s, n) => s + n.txBytesPerSec, 0);

  const memTotal = Math.max(1, snapshot.memory.totalBytes);
  const usedPct = (snapshot.memory.usedBytes / memTotal) * 100;
  const cachedPct = Math.min(100 - usedPct, (snapshot.memory.cachedBytes / memTotal) * 100);
  const bufPct = Math.min(100 - usedPct - cachedPct, (snapshot.memory.buffersBytes / memTotal) * 100);

  return (
    <div className="view-scroll">
      {/* Server Identity Banner */}
      <div className="host-banner">
        <div>
          <div className="host-banner-title">
            <Server size={18} color="var(--accent)" />
            <span>{snapshot.host.hostname}</span>
            <span className="badge badge-info mono">{snapshot.host.ip}</span>
            <button
              type="button"
              className={`badge ${snapshot.mode === 'agent' ? 'badge-ok' : 'badge-muted'}`}
              style={{ cursor: 'pointer', border: '1px solid var(--border-strong)' }}
              onClick={onOpenAgentModal}
              title="Configurer le mode de télémétrie (SSH sans agent / Agent haute précision)"
            >
              <Zap size={11} />
              {snapshot.mode === 'agent'
                ? `Agent ${snapshot.intervalMs}ms`
                : snapshot.mode === 'demo'
                  ? 'Mode Démo'
                  : `SSH sans agent (${(snapshot.intervalMs / 1000).toFixed(0)}s)`}
            </button>
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
            {snapshot.host.os} • Noyau <span className="mono">{snapshot.host.kernel}</span> ({snapshot.host.arch}) •{' '}
            {snapshot.host.cpuModel}
          </div>
        </div>

        <div className="host-meta-grid">
          <div className="host-meta-item">
            <span className="host-meta-label">Uptime</span>
            <span className="mono num" style={{ color: 'var(--ok)', fontWeight: 600 }}>
              {formatUptime(snapshot.host.uptimeSeconds)}
            </span>
          </div>
          <div className="host-meta-item">
            <span className="host-meta-label">Charge (1 / 5 / 15m)</span>
            <span className="mono num" style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
              {snapshot.cpu.loadAvg.map((v) => v.toFixed(2)).join('  ')}
            </span>
          </div>
          {snapshot.cpu.temperatureC !== undefined && (
            <div className="host-meta-item">
              <span className="host-meta-label">Température</span>
              <span
                className="mono num"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
                  color: snapshot.cpu.temperatureC > 78 ? 'var(--crit)' : 'var(--warn)',
                  fontWeight: 600,
                }}
              >
                <Thermometer size={12} /> {snapshot.cpu.temperatureC.toFixed(1)} °C
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Main 2x2 Monitor Cards */}
      <div className="dashboard-grid">
        {/* CPU Card */}
        <article className="card">
          <div className="card-header">
            <div className="card-title">
              <Cpu size={15} color="var(--accent)" />
              Processeur ({snapshot.host.cpuCount} cœurs)
            </div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }} className="mono num">
                usr {snapshot.cpu.userPercent.toFixed(1)}% • sys {snapshot.cpu.systemPercent.toFixed(1)}% • io{' '}
                {snapshot.cpu.iowaitPercent.toFixed(1)}%
              </span>
              <span
                className="metric-big"
                style={{
                  color:
                    percentTone(snapshot.cpu.totalPercent) === 'crit'
                      ? 'var(--crit)'
                      : percentTone(snapshot.cpu.totalPercent) === 'warn'
                        ? 'var(--warn)'
                        : 'var(--accent)',
                }}
              >
                {snapshot.cpu.totalPercent.toFixed(1)}%
              </span>
            </div>
          </div>

          <SparklineChart
            ariaLabel="Historique d'utilisation CPU"
            max={100}
            height={84}
            series={[{ values: cpuSeries, color: '#22d3ee' }]}
          />

          <div className="cores-grid">
            {snapshot.cpu.cores.map((pct, idx) => (
              <div key={idx} className="core-cell">
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5 }}>
                  <span style={{ color: 'var(--text-muted)' }}>CPU {idx}</span>
                  <span className="mono num">{pct.toFixed(0)}%</span>
                </div>
                <div className="progress-track" style={{ height: 5 }}>
                  <div
                    className={`progress-fill ${percentTone(pct)}`}
                    style={{ width: `${Math.min(100, pct)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </article>

        {/* RAM & Swap Card */}
        <article className="card">
          <div className="card-header">
            <div className="card-title">
              <MemoryStick size={15} color="#818cf8" />
              Mémoire vive & Swap
            </div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
              <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }} className="mono num">
                {formatBytes(snapshot.memory.usedBytes)} / {formatBytes(snapshot.memory.totalBytes)}
              </span>
              <span
                className="metric-big"
                style={{
                  color:
                    percentTone(snapshot.memory.usedPercent) === 'crit'
                      ? 'var(--crit)'
                      : '#a5b4fc',
                }}
              >
                {snapshot.memory.usedPercent.toFixed(1)}%
              </span>
            </div>
          </div>

          <SparklineChart
            ariaLabel="Historique d'utilisation mémoire RAM"
            max={100}
            height={84}
            series={[{ values: memSeries, color: '#818cf8' }]}
          />

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, marginBottom: 5 }}>
              <span style={{ color: 'var(--text-secondary)' }}>Répartition RAM</span>
              <span className="mono num" style={{ color: 'var(--text-muted)' }}>
                Disponible : {formatBytes(snapshot.memory.availableBytes)}
              </span>
            </div>
            <div className="progress-track" style={{ height: 10 }}>
              <div
                style={{ width: `${usedPct}%`, background: '#818cf8', transition: 'width 260ms ease' }}
                title={`Utilisée : ${formatBytes(snapshot.memory.usedBytes)}`}
              />
              <div
                style={{ width: `${cachedPct}%`, background: '#38bdf8', opacity: 0.75 }}
                title={`Cache : ${formatBytes(snapshot.memory.cachedBytes)}`}
              />
              <div
                style={{ width: `${bufPct}%`, background: '#34d399', opacity: 0.75 }}
                title={`Buffers : ${formatBytes(snapshot.memory.buffersBytes)}`}
              />
            </div>
            <div
              style={{
                display: 'flex',
                gap: 14,
                marginTop: 7,
                fontSize: 11,
                color: 'var(--text-secondary)',
                flexWrap: 'wrap',
              }}
            >
              <span>
                <span style={{ color: '#818cf8' }}>●</span> Utilisée {formatBytes(snapshot.memory.usedBytes)}
              </span>
              <span>
                <span style={{ color: '#38bdf8' }}>●</span> Cache {formatBytes(snapshot.memory.cachedBytes)}
              </span>
              <span>
                <span style={{ color: '#34d399' }}>●</span> Buffers {formatBytes(snapshot.memory.buffersBytes)}
              </span>
            </div>
          </div>

          <div
            style={{
              paddingTop: 8,
              borderTop: '1px solid var(--border)',
              display: 'flex',
              flexDirection: 'column',
              gap: 5,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5 }}>
              <span style={{ color: 'var(--text-secondary)' }}>Swap</span>
              <span className="mono num">
                {formatBytes(snapshot.memory.swapUsedBytes)} / {formatBytes(snapshot.memory.swapTotalBytes)} (
                {snapshot.memory.swapPercent.toFixed(1)}%)
              </span>
            </div>
            <div className="progress-track">
              <div
                className={`progress-fill ${percentTone(snapshot.memory.swapPercent)}`}
                style={{ width: `${Math.min(100, snapshot.memory.swapPercent)}%` }}
              />
            </div>
          </div>
        </article>

        {/* Disks & Partitions Card */}
        <article className="card">
          <div className="card-header">
            <div className="card-title">
              <HardDrive size={15} color="var(--warn)" />
              Répartition disques & I/O
            </div>
            <div className="mono num" style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
              <span style={{ color: 'var(--ok)' }}>R {formatRate(snapshot.diskIo.readBytesPerSec)}</span>
              {'  •  '}
              <span style={{ color: 'var(--warn)' }}>W {formatRate(snapshot.diskIo.writeBytesPerSec)}</span>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
            {snapshot.disks.length === 0 ? (
              <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>Aucune partition montée détectée.</div>
            ) : (
              snapshot.disks.map((d) => {
                const tone = percentTone(d.usedPercent);
                return (
                  <div
                    key={d.mountpoint + d.device}
                    style={{
                      background: 'var(--bg-surface)',
                      border: '1px solid var(--border)',
                      borderRadius: 8,
                      padding: '9px 11px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7, minInlineSize: 0 }}>
                        <span className="mono" style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                          {d.mountpoint}
                        </span>
                        <span className="badge badge-muted mono">{d.fsType}</span>
                        <span className="mono trunc" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          {d.device}
                        </span>
                      </div>
                      <span
                        className={`badge ${tone === 'crit' ? 'badge-crit' : tone === 'warn' ? 'badge-warn' : 'badge-ok'} num`}
                      >
                        {d.usedPercent.toFixed(1)}%
                      </span>
                    </div>

                    <div className="progress-track" style={{ height: 8 }}>
                      <div
                        className={`progress-fill ${tone}`}
                        style={{ width: `${Math.min(100, d.usedPercent)}%` }}
                      />
                    </div>

                    <div
                      className="mono num"
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        fontSize: 11,
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <span>Utilisé : {formatBytes(d.usedBytes)}</span>
                      <span>Libre : {formatBytes(d.availBytes)}</span>
                      <span>Total : {formatBytes(d.totalBytes)}</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </article>

        {/* Network Card */}
        <article className="card">
          <div className="card-header">
            <div className="card-title">
              <Network size={15} color="#34d399" />
              Réseau & Interfaces
            </div>
            <div className="mono num" style={{ fontSize: 11.5 }}>
              <span style={{ color: '#22d3ee' }}>↓ {formatRate(totalRx)}</span>
              {'  •  '}
              <span style={{ color: '#c084fc' }}>↑ {formatRate(totalTx)}</span>
            </div>
          </div>

          <SparklineChart
            ariaLabel="Débit réseau entrant et sortant"
            height={84}
            series={[
              { values: rxSeries, color: '#22d3ee', fillOpacity: 0.25 },
              { values: txSeries, color: '#c084fc', fillOpacity: 0.2 },
            ]}
          />

          <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            {snapshot.network.map((iface) => (
              <div
                key={iface.iface}
                style={{
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                  padding: '8px 11px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span
                    className="session-tab-dot"
                    style={{ background: iface.state === 'UP' ? 'var(--ok)' : 'var(--text-muted)' }}
                  />
                  <span className="mono" style={{ fontWeight: 700 }}>
                    {iface.iface}
                  </span>
                  {iface.ip && (
                    <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                      {iface.ip}
                    </span>
                  )}
                </div>

                <div className="mono num" style={{ display: 'flex', gap: 14, fontSize: 11.5 }}>
                  <span style={{ color: '#22d3ee' }}>↓ {formatRate(iface.rxBytesPerSec)}</span>
                  <span style={{ color: '#c084fc' }}>↑ {formatRate(iface.txBytesPerSec)}</span>
                  <span style={{ color: 'var(--text-muted)' }}>
                    Σ {formatBytes(iface.rxTotalBytes)} / {formatBytes(iface.txTotalBytes)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </article>
      </div>
    </div>
  );
};
