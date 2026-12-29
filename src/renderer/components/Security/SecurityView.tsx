import React, { useCallback, useEffect, useId, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Cpu,
  FileLock2,
  Flame,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  Network,
  Package,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users,
  UserX,
} from 'lucide-react';
import type { SecurityAuditSnapshot } from '../../../shared/types';
import { useI18n } from '../../i18n';

interface SecurityViewProps {
  sessionId: string;
  serverName: string;
  onAskAi: (prompt: string) => void;
  onNotify: (msg: string, tone?: 'ok' | 'error' | 'info') => void;
}

export const SecurityView: React.FC<SecurityViewProps> = ({
  sessionId,
  serverName,
  onAskAi,
  onNotify,
}) => {
  const { t, fmt } = useI18n();
  const portsCaptionId = useId();
  const [audit, setAudit] = useState<SecurityAuditSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [showRawFw, setShowRawFw] = useState(false);
  const [findingFilter, setFindingFilter] = useState<'all' | 'crit' | 'warn' | 'other'>('all');

  const handleCopyMarkdownReport = useCallback(async () => {
    if (!audit) return;
    const exposed = audit.ports.filter((p) => p.exposed);
    const lines = [
      `# Rapport d'audit sécurité — ${serverName}`,
      ``,
      `- **Date** : ${new Date(audit.timestamp).toLocaleString('fr-FR')}`,
      `- **Score** : **${audit.score}/100 (${audit.grade})**`,
      `- **Pare-feu** : ${audit.firewall.engine.toUpperCase()} (${audit.firewall.active ? 'Actif' : 'Inactif'})`,
      `- **Fail2ban** : ${audit.fail2ban.active ? `Actif (${audit.fail2ban.totalCurrentlyBanned} IP bannies)` : 'Inactif'}`,
      `- **Ports exposés** : ${exposed.length} (${exposed.map((p) => `${p.protocol}/${p.port} ${p.process}`).join(', ') || 'aucun'})`,
      `- **Échecs SSH (48h)** : ${audit.failedLoginsCount}`,
      `- **Mises à jour sécurité** : ${audit.updates.securityCount} / ${audit.updates.totalUpgradable} (${audit.updates.manager})`,
      ``,
      `## Points de vigilance (${audit.findings.length})`,
      ...audit.findings.map((f) => `- **[${f.severity.toUpperCase()}]** ${f.title} — ${f.detail}`),
    ];
    if (audit.usersAudit) {
      lines.push(
        ``,
        `## Comptes & Privilèges`,
        `- UID 0 : ${audit.usersAudit.uidZeroAccounts.join(', ') || 'root'}`,
        `- Groupe sudo/wheel : ${audit.usersAudit.sudoUsers.join(', ') || 'aucun'}`,
        `- Groupe docker : ${audit.usersAudit.dockerUsers.join(', ') || 'aucun'}`
      );
    }
    if (audit.tlsCerts && audit.tlsCerts.length > 0) {
      lines.push(
        ``,
        `## Certificats TLS`,
        ...audit.tlsCerts.map((c) => `- \`${c.domain}\` : expire le ${c.expiresAt} (${c.daysRemaining}j restants)`)
      );
    }
    await window.termind.clipboardWriteText(lines.join('\n'));
    onNotify(t.security.reportCopied, 'ok');
  }, [audit, serverName, onNotify, t.security.reportCopied]);

  const runAudit = useCallback(async () => {
    setLoading(true);
    try {
      const res = await window.termind.getSecurityAudit(sessionId);
      setAudit(res);
    } catch (err) {
      onNotify(
        `Erreur audit sécurité : ${err instanceof Error ? err.message : String(err)}`,
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [sessionId, onNotify]);

  useEffect(() => {
    void runAudit();
  }, [runAudit]);

  if (loading && !audit) {
    return (
      <div className="view-scroll" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ textAlign: 'center', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
          <Loader2 size={26} color="var(--accent)" className="spin" />
          <div>{fmt(t.security.scanning, { server: serverName })}</div>
        </div>
      </div>
    );
  }

  if (!audit) {
    return (
      <div className="view-scroll" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <button type="button" className="btn btn-primary" onClick={() => void runAudit()}>
          <Shield size={14} /> Lancer l’audit de sécurité
        </button>
      </div>
    );
  }

  const scoreColor =
    audit.score >= 80 ? 'var(--ok)' : audit.score >= 60 ? 'var(--warn)' : 'var(--crit)';
  const exposedPorts = audit.ports.filter((p) => p.exposed);

  return (
    <div className="view-scroll">
      {/* Top Security Posture Hero */}
      <div className="host-banner">
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <div
            style={{
              width: 66,
              height: 66,
              borderRadius: 14,
              border: `2px solid ${scoreColor}`,
              background: 'var(--bg-canvas)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <span className="num" style={{ fontSize: 22, fontWeight: 800, color: scoreColor, lineHeight: 1 }}>
              {audit.grade}
            </span>
            <span className="mono num" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
              {audit.score}/100
            </span>
          </div>

          <div>
            <div className="host-banner-title">
              {audit.score >= 80 ? (
                <ShieldCheck size={18} color="var(--ok)" />
              ) : (
                <ShieldAlert size={18} color={scoreColor} />
              )}
              <span>{fmt(t.security.postureTitle, { server: serverName })}</span>
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
              {t.security.lastScan}: {new Date(audit.timestamp).toLocaleTimeString()} ({audit.durationMs} ms) •{' '}
              {fmt(t.security.exposedPortsCount, { count: exposedPorts.length })} •{' '}
              {fmt(t.security.failedSshCount, { count: audit.failedLoginsCount })} •{' '}
              {fmt(t.security.secUpdatesCount, { count: audit.updates.securityCount })}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-ai"
            onClick={() =>
              onAskAi(
                'Run get_security_audit and give me a prioritized action plan (with exact commands to approve) to harden this server.'
              )
            }
          >
            <Sparkles size={14} /> {t.security.analyzeAi}
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => void handleCopyMarkdownReport()}
            title={t.security.mdReport}
          >
            <Copy size={13} /> {t.security.mdReport}
          </button>
          <button type="button" className="btn" disabled={loading} onClick={() => void runAudit()}>
            <RefreshCw size={13} className={loading ? 'spin' : ''} /> {t.security.reRunAudit}
          </button>
        </div>
      </div>

      {/* Findings & Recommendations */}
      {audit.findings.length > 0 && (() => {
        const critCount = audit.findings.filter((f) => f.severity === 'crit').length;
        const warnCount = audit.findings.filter((f) => f.severity === 'warn').length;
        const visibleFindings = audit.findings.filter((f) => {
          if (findingFilter === 'all') return true;
          if (findingFilter === 'crit') return f.severity === 'crit';
          if (findingFilter === 'warn') return f.severity === 'warn';
          return f.severity === 'info' || f.severity === 'ok';
        });
        return (
        <div className="card" style={{ marginBottom: 14 }}>
          <div className="card-header" style={{ flexWrap: 'wrap', gap: 8 }}>
            <div className="card-title">
              <AlertTriangle size={15} color="var(--warn)" />
              {t.security.findingsTitle} ({visibleFindings.length}/{audit.findings.length})
            </div>
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              {(
                [
                  ['all', fmt(t.security.filterAll, { count: audit.findings.length })],
                  ['crit', fmt(t.security.filterCrit, { count: critCount })],
                  ['warn', fmt(t.security.filterWarn, { count: warnCount })],
                  ['other', t.security.filterOther],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`btn btn-sm ${findingFilter === key ? 'btn-primary' : ''}`}
                  onClick={() => setFindingFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {visibleFindings.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '6px 2px' }}>
                Aucun point dans cette catégorie.
              </div>
            ) : visibleFindings.map((f) => (
              <div
                key={f.id}
                style={{
                  padding: '9px 12px',
                  borderRadius: 8,
                  background: 'var(--bg-surface)',
                  border: `1px solid ${
                    f.severity === 'crit'
                      ? 'rgba(251, 113, 133, 0.45)'
                      : f.severity === 'warn'
                        ? 'rgba(251, 191, 36, 0.35)'
                        : 'var(--border)'
                  }`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 9, minInlineSize: 0, flex: 1 }}>
                  <span
                    className={`badge ${
                      f.severity === 'crit'
                        ? 'badge-crit'
                        : f.severity === 'warn'
                          ? 'badge-warn'
                          : f.severity === 'ok'
                            ? 'badge-ok'
                            : 'badge-info'
                    }`}
                    style={{ marginTop: 1 }}
                  >
                    {f.severity === 'crit'
                      ? 'Critique'
                      : f.severity === 'warn'
                        ? 'Attention'
                        : f.severity === 'ok'
                          ? 'Conforme'
                          : 'Info'}
                  </span>
                  <div style={{ minInlineSize: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 12.5 }}>{f.title}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                      {f.detail}
                    </div>
                  </div>
                </div>

                {f.remediationPrompt && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => onAskAi(f.remediationPrompt!)}
                  >
                    <Sparkles size={12} color="var(--ai-accent)" /> Corriger avec l’IA
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
        );
      })()}

      {/* Detailed 2-column Security Cards */}
      <div className="dashboard-grid">
        {/* Listening Ports */}
        <article className="card">
          <div className="card-header">
            <div className="card-title">
              <Network size={15} color="var(--accent)" />
              Ports en écoute ({audit.ports.length})
            </div>
            <span className={`badge ${exposedPorts.length > 4 ? 'badge-warn' : 'badge-info'} num`}>
              {exposedPorts.length} exposé(s)
            </span>
          </div>

          <div
            role="region"
            aria-labelledby={portsCaptionId}
            tabIndex={0}
            style={{ overflowX: 'auto', maxHeight: 270, overflowY: 'auto' }}
          >
            <table className="data-table" style={{ minInlineSize: 420 }}>
              <caption id={portsCaptionId}>Ports TCP et UDP ouverts sur le serveur</caption>
              <thead>
                <tr>
                  <th scope="col">Port</th>
                  <th scope="col">Adresse</th>
                  <th scope="col">Service / PID</th>
                  <th scope="col">Exposition</th>
                </tr>
              </thead>
              <tbody>
                {audit.ports.map((p, idx) => (
                  <tr key={`${p.protocol}-${p.address}-${p.port}-${idx}`}>
                    <td className="mono num" style={{ fontWeight: 700, color: 'var(--accent)' }}>
                      {p.protocol}/{p.port}
                    </td>
                    <td className="mono" style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                      {p.address}
                    </td>
                    <td className="mono" style={{ fontSize: 11.5 }}>
                      {p.process}
                      {p.pid ? <span style={{ color: 'var(--text-muted)' }}> ({p.pid})</span> : null}
                    </td>
                    <td>
                      <span className={`badge ${p.exposed ? 'badge-warn' : 'badge-ok'}`}>
                        {p.exposed ? 'Exposé réseau' : 'Local uniquement'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>

        {/* SSH Configuration Audit */}
        <article className="card">
          <div className="card-header">
            <div className="card-title">
              <KeyRound size={15} color="#818cf8" />
              Audit configuration SSH (sshd_config)
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            {audit.sshConfig.map((rule) => (
              <div
                key={rule.directive}
                style={{
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                  padding: '8px 10px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 3,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span className="mono" style={{ fontWeight: 600, fontSize: 12 }}>
                    {rule.directive} <span style={{ color: 'var(--accent)' }}>{rule.value}</span>
                  </span>
                  <span
                    className={`badge ${
                      rule.status === 'ok'
                        ? 'badge-ok'
                        : rule.status === 'warn'
                          ? 'badge-warn'
                          : 'badge-crit'
                    }`}
                  >
                    {rule.status === 'ok' ? 'Conforme' : rule.status === 'warn' ? 'À durcir' : 'Critique'}
                  </span>
                </div>
                <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  {rule.recommendation}
                </span>
              </div>
            ))}
          </div>
        </article>

        {/* Firewall & Fail2ban */}
        <article className="card">
          <div className="card-header">
            <div className="card-title">
              <Flame size={15} color="var(--warn)" />
              Pare-feu & Protection Fail2ban
            </div>
            <span className={`badge ${audit.firewall.active ? 'badge-ok' : 'badge-crit'}`}>
              {audit.firewall.engine.toUpperCase()} : {audit.firewall.active ? 'Actif' : 'Inactif'}
            </span>
          </div>

          <div
            style={{
              background: 'var(--bg-surface)',
              border: '1px solid var(--border)',
              borderRadius: 8,
              padding: 10,
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>Règles pare-feu</span>
              {audit.firewall.rawOutput && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setShowRawFw((v) => !v)}
                >
                  {showRawFw ? 'Masquer brut' : 'Voir sortie brute'}
                </button>
              )}
            </div>
            {audit.firewall.defaultPolicy && (
              <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                Politique : {audit.firewall.defaultPolicy}
              </div>
            )}
            {showRawFw ? (
              <pre className="log-pre" style={{ maxHeight: 160, background: 'var(--bg-terminal)', borderRadius: 6 }}>
                {audit.firewall.rawOutput}
              </pre>
            ) : audit.firewall.rules.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                {audit.firewall.rules.slice(0, 12).map((r, i) => (
                  <div key={i} className="mono" style={{ fontSize: 11.5, color: 'var(--text-primary)' }}>
                    {r}
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                Aucune règle lisible (vérifiez UFW/firewalld ou les droits sudo).
              </div>
            )}
          </div>

          {/* Fail2ban */}
          <div
            style={{
              background: 'var(--bg-surface)',
              border: '1px solid var(--border)',
              borderRadius: 8,
              padding: 10,
              display: 'flex',
              flexDirection: 'column',
              gap: 7,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 12, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Lock size={13} color="var(--ok)" /> Fail2ban IPS
              </span>
              <span className={`badge ${audit.fail2ban.active ? 'badge-ok' : 'badge-warn'}`}>
                {audit.fail2ban.active
                  ? `${audit.fail2ban.totalCurrentlyBanned} IP bannie(s)`
                  : audit.fail2ban.installed
                    ? 'Installé (inactif)'
                    : 'Non installé'}
              </span>
            </div>

            {audit.fail2ban.jails.length > 0 && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(165px, 1fr))', gap: 7 }}>
                {audit.fail2ban.jails.map((j) => (
                  <div
                    key={j.name}
                    style={{
                      padding: '7px 9px',
                      borderRadius: 6,
                      background: 'var(--bg-card)',
                      border: '1px solid var(--border)',
                    }}
                  >
                    <div className="mono" style={{ fontWeight: 700, fontSize: 12 }}>
                      {j.name}
                    </div>
                    <div className="mono num" style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 3 }}>
                      Bannies : <strong style={{ color: 'var(--crit)' }}>{j.currentlyBanned}</strong> • Total :{' '}
                      {j.totalBanned}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </article>

        {/* Auth Failures & Security Updates */}
        <article className="card">
          <div className="card-header">
            <div className="card-title">
              <UserX size={15} color="var(--crit)" />
              Tentatives SSH (48h) & Mises à jour
            </div>
            <span className={`badge ${audit.failedLoginsCount > 15 ? 'badge-warn' : 'badge-muted'} num`}>
              {audit.failedLoginsCount} échec(s)
            </span>
          </div>

          {audit.topAttackers.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <div className="host-meta-label">IP sources d’échecs SSH</div>
              {audit.topAttackers.slice(0, 6).map((a) => (
                <div
                  key={a.ip}
                  style={{
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border)',
                    borderRadius: 7,
                    padding: '6px 10px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: 11.5,
                  }}
                >
                  <div>
                    <span className="mono" style={{ fontWeight: 700, color: 'var(--crit)' }}>
                      {a.ip}
                    </span>
                    {a.targetUsers.length > 0 && (
                      <span className="mono" style={{ color: 'var(--text-muted)', marginLeft: 8 }}>
                        ({a.targetUsers.join(', ')})
                      </span>
                    )}
                  </div>
                  <span className="badge badge-crit num">{a.attempts} essais</span>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ fontSize: 12, color: 'var(--ok)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <CheckCircle2 size={14} /> Aucune tentative SSH suspecte détectée sur les dernières 48h.
            </div>
          )}

          {/* Security Updates */}
          <div
            style={{
              paddingTop: 10,
              borderTop: '1px solid var(--border)',
              display: 'flex',
              flexDirection: 'column',
              gap: 7,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 12, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Package size={14} color="var(--warn)" /> Mises à jour ({audit.updates.manager})
              </span>
              <span className={`badge ${audit.updates.securityCount > 0 ? 'badge-warn' : 'badge-ok'} num`}>
                {audit.updates.securityCount} sécurité / {audit.updates.totalUpgradable} total
              </span>
            </div>

            {audit.updates.packages.length > 0 ? (
              <div style={{ maxHeight: 145, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
                {audit.updates.packages.slice(0, 15).map((pkg) => (
                  <div
                    key={pkg.name}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      fontSize: 11.5,
                      padding: '4px 8px',
                      borderRadius: 6,
                      background: 'var(--bg-surface)',
                    }}
                  >
                    <span className="mono">{pkg.name}</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span className="mono" style={{ color: 'var(--text-muted)', fontSize: 11 }}>
                        {pkg.version}
                      </span>
                      {pkg.isSecurity && <span className="badge badge-crit">Sécurité</span>}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Système à jour (aucun paquet en attente détecté).
              </div>
            )}
          </div>
        </article>

        {/* Privileged Accounts & Access */}
        {audit.usersAudit && (
          <article className="card">
            <div className="card-header">
              <div className="card-title">
                <Users size={15} color="var(--accent)" />
                Comptes privilégiés & Accès
              </div>
              <span
                className={`badge ${
                  audit.usersAudit.uidZeroAccounts.some((u) => u !== 'root') ||
                  audit.usersAudit.emptyPasswordAccounts.length > 0
                    ? 'badge-crit'
                    : 'badge-ok'
                }`}
              >
                {audit.usersAudit.uidZeroAccounts.length} UID 0
              </span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 7, fontSize: 11.5 }}>
              <div className="sec-kv-row">
                <span style={{ color: 'var(--text-secondary)' }}>Comptes UID 0</span>
                <span className="mono" style={{ fontWeight: 600 }}>
                  {audit.usersAudit.uidZeroAccounts.join(', ') || 'root'}
                </span>
              </div>
              <div className="sec-kv-row">
                <span style={{ color: 'var(--text-secondary)' }}>Groupe sudo / wheel</span>
                <span className="mono" style={{ color: 'var(--warn)' }}>
                  {audit.usersAudit.sudoUsers.join(', ') || 'aucun'}
                </span>
              </div>
              <div className="sec-kv-row">
                <span style={{ color: 'var(--text-secondary)' }}>Groupe docker (équivalent root)</span>
                <span className="mono" style={{ color: 'var(--accent)' }}>
                  {audit.usersAudit.dockerUsers.join(', ') || 'aucun'}
                </span>
              </div>
              <div className="sec-kv-row">
                <span style={{ color: 'var(--text-secondary)' }}>Shells interactifs</span>
                <span className="mono">
                  {audit.usersAudit.interactiveUsers.slice(0, 8).join(', ') || '—'}
                </span>
              </div>
              <div className="sec-kv-row">
                <span style={{ color: 'var(--text-secondary)' }}>Clés SSH autorisées (~/.ssh)</span>
                <span className="badge badge-info num">{audit.usersAudit.authorizedKeysCount} clé(s)</span>
              </div>
              {audit.usersAudit.emptyPasswordAccounts.length > 0 && (
                <div style={{ color: 'var(--crit)', fontWeight: 600 }}>
                  Comptes sans mot de passe : {audit.usersAudit.emptyPasswordAccounts.join(', ')}
                </div>
              )}
            </div>
          </article>
        )}

        {/* Kernel Hardening (sysctl) & MAC */}
        {audit.hardening && (
          <article className="card">
            <div className="card-header">
              <div className="card-title">
                <Cpu size={15} color="#a78bfa" />
                Durcissement noyau (sysctl) & MAC
              </div>
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                <span className={`badge ${audit.hardening.macEngine !== 'none' ? 'badge-ok' : 'badge-muted'}`}>
                  {audit.hardening.macEngine === 'none'
                    ? 'MAC : Aucun'
                    : `${audit.hardening.macEngine.toUpperCase()} : ${audit.hardening.macStatus}`}
                </span>
                <span className={`badge ${audit.hardening.autoUpdatesEnabled ? 'badge-ok' : 'badge-warn'}`}>
                  {audit.hardening.autoUpdatesEnabled ? 'MAJ auto ON' : 'MAJ auto OFF'}
                </span>
                {audit.hardening.rebootRequired && (
                  <span className="badge badge-warn">Reboot requis</span>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 5, maxHeight: 230, overflowY: 'auto' }}>
              {audit.hardening.sysctl.map((item) => (
                <div
                  key={item.key}
                  style={{
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border)',
                    borderRadius: 7,
                    padding: '6px 9px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: 11.5,
                  }}
                >
                  <div style={{ minInlineSize: 0 }}>
                    <div style={{ fontWeight: 500 }}>{item.label}</div>
                    <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                      {item.key} (attendu : {item.expected})
                    </div>
                  </div>
                  <span
                    className={`badge mono ${
                      item.status === 'ok'
                        ? 'badge-ok'
                        : item.status === 'warn'
                          ? 'badge-warn'
                          : 'badge-info'
                    }`}
                  >
                    {item.value}
                  </span>
                </div>
              ))}
            </div>
          </article>
        )}

        {/* TLS / SSL Certificates */}
        {audit.tlsCerts && audit.tlsCerts.length > 0 && (
          <article className="card">
            <div className="card-header">
              <div className="card-title">
                <Globe size={15} color="var(--ok)" />
                Certificats TLS / SSL ({audit.tlsCerts.length})
              </div>
              <span
                className={`badge ${
                  audit.tlsCerts.some((c) => c.status === 'crit')
                    ? 'badge-crit'
                    : audit.tlsCerts.some((c) => c.status === 'warn')
                      ? 'badge-warn'
                      : 'badge-ok'
                }`}
              >
                {audit.tlsCerts.filter((c) => c.status !== 'ok').length} alerte(s)
              </span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {audit.tlsCerts.map((cert) => (
                <div
                  key={cert.path}
                  style={{
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border)',
                    borderRadius: 7,
                    padding: '7px 10px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: 11.5,
                  }}
                >
                  <div style={{ minInlineSize: 0 }}>
                    <div className="mono" style={{ fontWeight: 600 }}>{cert.domain}</div>
                    <div className="mono trunc" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                      Expire le {cert.expiresAt} · {cert.path}
                    </div>
                  </div>
                  <span
                    className={`badge num ${
                      cert.status === 'crit'
                        ? 'badge-crit'
                        : cert.status === 'warn'
                          ? 'badge-warn'
                          : 'badge-ok'
                    }`}
                  >
                    {cert.daysRemaining < 0
                      ? `Expiré (${Math.abs(cert.daysRemaining)}j)`
                      : `J-${cert.daysRemaining}`}
                  </span>
                </div>
              ))}
            </div>
          </article>
        )}

        {/* Critical File Permissions */}
        {audit.filePermissions && audit.filePermissions.length > 0 && (
          <article className="card">
            <div className="card-header">
              <div className="card-title">
                <FileLock2 size={15} color="var(--warn)" />
                Permissions fichiers sensibles
              </div>
              <span
                className={`badge ${
                  audit.filePermissions.some((p) => p.status === 'crit')
                    ? 'badge-crit'
                    : audit.filePermissions.some((p) => p.status === 'warn')
                      ? 'badge-warn'
                      : 'badge-ok'
                }`}
              >
                {audit.filePermissions.filter((p) => p.status === 'ok').length}/{audit.filePermissions.length} OK
              </span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              {audit.filePermissions.map((fp) => (
                <div
                  key={fp.path}
                  style={{
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border)',
                    borderRadius: 7,
                    padding: '6px 9px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: 11.5,
                  }}
                >
                  <div style={{ minInlineSize: 0 }}>
                    <div className="mono" style={{ fontWeight: 600 }}>{fp.path}</div>
                    <div style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
                      {fp.owner} · {fp.detail}
                    </div>
                  </div>
                  <span
                    className={`badge mono ${
                      fp.status === 'crit'
                        ? 'badge-crit'
                        : fp.status === 'warn'
                          ? 'badge-warn'
                          : 'badge-ok'
                    }`}
                  >
                    {fp.mode}
                  </span>
                </div>
              ))}
            </div>
          </article>
        )}
      </div>

      {/* Recent Auth Log Raw Lines */}
      {audit.recentAuthErrors.length > 0 && (
        <div className="card" style={{ marginTop: 14 }}>
          <div className="card-header">
            <div className="card-title">
              <Shield size={15} color="var(--text-secondary)" />
              Derniers événements d’échec SSH (auth.log / journalctl)
            </div>
          </div>
          <pre
            className="log-pre"
            style={{
              background: 'var(--bg-terminal)',
              border: '1px solid var(--border)',
              borderRadius: 8,
              maxHeight: 190,
            }}
          >
            {audit.recentAuthErrors.join('\n')}
          </pre>
        </div>
      )}
    </div>
  );
};
