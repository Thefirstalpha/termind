import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Edit3,
  History,
  Loader2,
  MessageSquarePlus,
  Play,
  RotateCcw,
  Send,
  Settings2,
  ShieldAlert,
  Sparkles,
  Square,
  Terminal as TerminalIcon,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AiAutonomyMode,
  AiConfig,
  AiConversationSummary,
  AiMessage,
  AiToolCallRecord,
} from '../../../shared/types';
import { formatDateShort } from '../../utils/format';
import { AiMarkdown } from './AiMarkdown';

interface AiCopilotPanelProps {
  sessionId: string;
  serverName: string;
  currentCwd: string;
  config: AiConfig;
  width?: number;
  conversations: AiConversationSummary[];
  activeConversationId: string | null;
  runningConversationIds: Record<string, string | null>;
  messages: AiMessage[];
  activeRunId: string | null;
  onSelectConversation: (conversationId: string) => void;
  onCreateConversation: () => void;
  onRenameConversation: (conversationId: string, title: string) => void;
  onDeleteConversation: (conversationId: string) => void;
  onChangeAutonomy: (mode: AiAutonomyMode) => void;
  onOpenSettings: () => void;
  onSendPrompt: (prompt: string) => void;
  onRetry: () => void;
  onContinueMaxSteps: (extraSteps: number) => void;
  onAbortRun: (runId: string) => void;
  onKillTool: (runId: string, toolCallId: string) => void;
  onResolveApproval: (
    runId: string,
    toolCallId: string,
    approved: boolean,
    editedCommand?: string,
    options?: { useSudo?: boolean; sudoPassword?: string; noTimeout?: boolean }
  ) => void;
  onClearHistory: () => void;
  onOpenLogs: () => void;
  onInsertInTerminal: (command: string) => void;
  onClose: () => void;
}

const QUICK_PROMPTS = [
  'Fais un bilan complet de la santé du serveur (CPU, RAM, disques, services).',
  'Lance un audit de sécurité complet et identifie les failles prioritaires.',
  'Y a-t-il des services systemd en échec ? Analyse les logs et propose une correction.',
  'Vérifie les conteneurs Docker et leurs performances.',
];

function formatElapsed(ms: number): string {
  if (ms < 1000) return `${Math.max(0, Math.round(ms))} ms`;
  const sec = ms / 1000;
  if (sec < 60) return `${sec.toFixed(1)} s`;
  const min = Math.floor(sec / 60);
  const rem = Math.floor(sec % 60);
  return `${min}m ${rem}s`;
}

function useElapsedMs(startedAt?: number, active = false): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active || !startedAt) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(id);
  }, [active, startedAt]);
  if (!startedAt) return 0;
  return Math.max(0, now - startedAt);
}

const AiPhaseBanner: React.FC<{ msg: AiMessage }> = ({ msg }) => {
  const elapsed = useElapsedMs(msg.phaseStartedAt, Boolean(msg.isStreaming));
  const phase = msg.phase ?? 'thinking';

  if (phase === 'executing_tool') {
    return (
      <div className="ai-phase-banner tool">
        <div className="ai-phase-icon">
          <TerminalIcon size={13} />
        </div>
        <div style={{ minInlineSize: 0, flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span className="ai-phase-title">Exécution sur le serveur</span>
            {msg.currentStep && msg.maxSteps && (
              <span className="badge badge-info num" style={{ fontSize: 10, padding: '0 5px' }}>
                Étape {msg.currentStep}/{msg.maxSteps}
              </span>
            )}
            <span className="ai-live-dot" />
          </div>
          {msg.phaseDetail && (
            <div className="mono trunc" style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>
              {msg.phaseDetail}
            </div>
          )}
        </div>
        <span className="mono num ai-phase-timer">
          <Clock size={10} /> {formatElapsed(elapsed)}
        </span>
      </div>
    );
  }

  if (phase === 'awaiting_approval') {
    return (
      <div className="ai-phase-banner approval">
        <div className="ai-phase-icon">
          <ShieldAlert size={13} />
        </div>
        <div style={{ minInlineSize: 0, flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span className="ai-phase-title">En attente de votre validation</span>
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>
            Approuvez, modifiez ou refusez l’action proposée ci-dessus pour poursuivre.
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="ai-phase-banner thinking">
      <div className="ai-phase-icon">
        <Brain size={13} />
      </div>
      <div style={{ minInlineSize: 0, flex: 1 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span className="ai-phase-title">Réflexion du modèle IA</span>
          {msg.currentStep && msg.maxSteps && (
            <span className="badge badge-ai num" style={{ fontSize: 10, padding: '0 5px' }}>
              Étape {msg.currentStep}/{msg.maxSteps}
            </span>
          )}
          <Loader2 size={11} className="spin" color="var(--ai-accent)" />
        </div>
        {msg.phaseDetail && (
          <div className="mono trunc" style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>
            {msg.phaseDetail}
          </div>
        )}
      </div>
      <span className="mono num ai-phase-timer">
        <Clock size={10} /> {formatElapsed(elapsed)}
      </span>
    </div>
  );
};

const ToolCallCard: React.FC<{
  tc: AiToolCallRecord;
  runId: string | null;
  onKillTool: (runId: string, toolCallId: string) => void;
  onResolveApproval: (
    runId: string,
    toolCallId: string,
    approved: boolean,
    editedCommand?: string,
    options?: { useSudo?: boolean; sudoPassword?: string; noTimeout?: boolean }
  ) => void;
}> = ({ tc, runId, onKillTool, onResolveApproval }) => {
  const isRunning = tc.status === 'running';
  const [expanded, setExpanded] = useState(
    tc.status === 'pending_approval' || tc.status === 'running'
  );
  const [editedCmd, setEditedCmd] = useState(String(tc.args.command ?? ''));
  const [useSudoWrite, setUseSudoWrite] = useState(() =>
    Boolean(tc.args.use_sudo) || /^\/(etc|usr|var|opt|lib|boot|root)\//.test(String(tc.args.path ?? ''))
  );
  const [noTimeout, setNoTimeout] = useState(() => Boolean(tc.noTimeout));
  const [sudoPassword, setSudoPassword] = useState('');
  const outputRef = useRef<HTMLPreElement>(null);
  const liveElapsed = useElapsedMs(tc.startedAt, isRunning);

  useEffect(() => {
    if (tc.status === 'pending_approval' || tc.status === 'running') {
      setExpanded(true);
    }
  }, [tc.status]);

  // Auto-scroll live command output to the bottom as chunks stream in
  useEffect(() => {
    if (isRunning && outputRef.current) {
      outputRef.current.scrollTop = outputRef.current.scrollHeight;
    }
  }, [isRunning, tc.output]);

  const isPending = tc.status === 'pending_approval';
  const isCritical = tc.riskLevel === 'critical';
  const isShellTool = tc.name === 'run_command' || tc.name === 'run_read_command';
  const displayDuration = isRunning ? liveElapsed : tc.durationMs;

  return (
    <div
      className={`tool-card ${
        isPending ? (isCritical ? 'critical' : 'pending') : isRunning ? 'running' : ''
      }`}
    >
      <button
        type="button"
        className="tool-card-head"
        style={{ width: '100%', textAlign: 'left' }}
        onClick={() => setExpanded((e) => !e)}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minInlineSize: 0, flex: 1 }}>
          {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          {tc.status === 'running' && <Loader2 size={13} className="spin" color="var(--accent)" />}
          {tc.status === 'completed' && (
            <CheckCircle2
              size={13}
              color={tc.exitCode && tc.exitCode !== 0 ? 'var(--warn)' : 'var(--ok)'}
            />
          )}
          {tc.status === 'rejected' && <XCircle size={13} color="var(--text-muted)" />}
          {tc.status === 'error' && <AlertTriangle size={13} color="var(--crit)" />}
          {tc.status === 'pending_approval' && (
            <ShieldAlert size={13} color={isCritical ? 'var(--crit)' : 'var(--warn)'} />
          )}
          <span className="mono trunc" style={{ fontSize: 11.5 }}>
            {tc.summary}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
          {isRunning && (
            <span className="badge badge-info" style={{ fontSize: 9.5, padding: '0 5px', gap: 4 }}>
              <span className="ai-live-dot" /> LIVE
            </span>
          )}
          {tc.noTimeout && (
            <span className="badge badge-muted" style={{ fontSize: 9.5, padding: '0 5px' }}>
              No limit
            </span>
          )}
          {typeof displayDuration === 'number' && displayDuration > 0 && (
            <span className="mono num" style={{ fontSize: 10, color: 'var(--text-muted)' }}>
              {formatElapsed(displayDuration)}
            </span>
          )}
          {!isRunning && typeof tc.exitCode === 'number' && (
            <span
              className={`badge mono ${tc.exitCode === 0 ? 'badge-ok' : 'badge-crit'}`}
              style={{ fontSize: 9.5, padding: '0 5px' }}
            >
              exit {tc.exitCode}
            </span>
          )}
          <span
            className={`badge ${
              tc.riskLevel === 'critical'
                ? 'badge-crit'
                : tc.riskLevel === 'moderate'
                  ? 'badge-warn'
                  : 'badge-ok'
            }`}
          >
            {tc.riskLevel === 'critical'
              ? 'Critique'
              : tc.riskLevel === 'moderate'
                ? 'Action'
                : 'Lecture'}
          </span>
        </div>
      </button>

      {expanded && (
        <div className="tool-card-body">
          {isPending && (
            <>
              <div
                style={{
                  fontSize: 11.5,
                  color: isCritical ? 'var(--crit)' : 'var(--warn)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <AlertTriangle size={13} />
                <span>
                  {isCritical ? 'ACTION CRITIQUE — ' : 'Validation requise : '}
                  {tc.riskReason || 'Action modifiant le serveur'}
                </span>
              </div>

              {isShellTool ? (
                <div className="field">
                  <label htmlFor={`cmd-${tc.id}`}>Commande à exécuter (modifiable)</label>
                  <textarea
                    id={`cmd-${tc.id}`}
                    className="input-box mono"
                    spellCheck={false}
                    rows={Math.min(
                      10,
                      Math.max(
                        2,
                        Math.ceil(editedCmd.length / 54) + (editedCmd.match(/\n/g)?.length ?? 0)
                      )
                    )}
                    style={{
                      height: 'auto',
                      minHeight: 52,
                      maxHeight: 260,
                      padding: '7px 9px',
                      fontSize: 11.5,
                      lineHeight: 1.45,
                      whiteSpace: 'pre-wrap',
                      wordBreak: 'break-word',
                      resize: 'vertical',
                    }}
                    value={editedCmd}
                    onChange={(e) => setEditedCmd(e.target.value)}
                  />
                </div>
              ) : tc.name === 'write_file' ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span className="mono" style={{ fontSize: 11, color: 'var(--accent)' }}>
                    {String(tc.args.path ?? '')}
                  </span>
                  <pre
                    className="mono"
                    style={{
                      margin: 0,
                      padding: 7,
                      background: '#070b11',
                      borderRadius: 6,
                      maxHeight: 150,
                      overflow: 'auto',
                      fontSize: 11,
                    }}
                  >
                    {String(tc.args.content ?? '')}
                  </pre>
                </div>
              ) : (
                <pre
                  className="mono"
                  style={{
                    margin: 0,
                    padding: 7,
                    background: '#070b11',
                    borderRadius: 6,
                    fontSize: 11,
                    overflowX: 'auto',
                  }}
                >
                  {JSON.stringify(tc.args, null, 2)}
                </pre>
              )}

              {isShellTool && (
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 11.5,
                    color: 'var(--text-primary)',
                    cursor: 'pointer',
                    userSelect: 'none',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={noTimeout}
                    onChange={(e) => setNoTimeout(e.target.checked)}
                  />
                  <span>
                    Sans limite de temps (<strong>No limit</strong> — désactive le timeout 60s)
                  </span>
                </label>
              )}

              {tc.name === 'write_file' && (
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 11.5,
                    color: 'var(--text-primary)',
                    cursor: 'pointer',
                    userSelect: 'none',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={useSudoWrite}
                    onChange={(e) => setUseSudoWrite(e.target.checked)}
                  />
                  <span>Autoriser l’écriture avec <strong>sudo</strong> (root)</span>
                </label>
              )}

              {((tc.name === 'write_file' && useSudoWrite) ||
                (isShellTool && /\bsudo\b/.test(editedCmd))) && (
                <div className="field" style={{ gap: 3 }}>
                  <label htmlFor={`sudo-${tc.id}`} style={{ fontSize: 11 }}>
                    Mot de passe sudo (optionnel — utilise le Coffre / NOPASSWD si vide)
                  </label>
                  <input
                    id={`sudo-${tc.id}`}
                    type="password"
                    className="input-box mono"
                    style={{ height: 28, fontSize: 11.5 }}
                    placeholder="Laisser vide pour utiliser le Coffre (Ctrl+Shift+P) ou sudo sans mot de passe"
                    value={sudoPassword}
                    onChange={(e) => setSudoPassword(e.target.value)}
                    autoComplete="off"
                  />
                </div>
              )}

              <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={!runId}
                  onClick={() => {
                    setSudoPassword('');
                    if (runId) onResolveApproval(runId, tc.id, false);
                  }}
                >
                  <X size={12} /> Refuser
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${isCritical ? 'btn-danger' : 'btn-ok'}`}
                  disabled={!runId}
                  onClick={() => {
                    if (!runId) return;
                    const pw = sudoPassword || undefined;
                    setSudoPassword('');
                    onResolveApproval(
                      runId,
                      tc.id,
                      true,
                      isShellTool ? editedCmd : undefined,
                      {
                        useSudo: tc.name === 'write_file' ? useSudoWrite : undefined,
                        sudoPassword: pw,
                        noTimeout: isShellTool ? noTimeout : undefined,
                      }
                    );
                  }}
                >
                  <Check size={12} /> {tc.name === 'write_file' && useSudoWrite ? 'Approuver (sudo)' : 'Approuver & Exécuter'}
                </button>
              </div>
            </>
          )}

          {!isPending && isShellTool && Boolean(tc.args.command) && (
            <pre
              className="mono"
              style={{
                margin: 0,
                padding: '6px 8px',
                background: '#0b1220',
                border: '1px solid var(--border)',
                borderRadius: 6,
                fontSize: 11,
                color: '#7dd3fc',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                userSelect: 'text',
              }}
            >
              $ {String(tc.args.command)}
            </pre>
          )}

          {isRunning && !tc.output && (
            <div
              className="mono"
              style={{
                padding: '7px 9px',
                background: '#070b11',
                borderRadius: 6,
                fontSize: 11,
                color: 'var(--text-muted)',
                display: 'flex',
                alignItems: 'center',
                gap: 7,
              }}
            >
              <Loader2 size={11} className="spin" color="var(--accent)" />
              <span>En attente du retour de la commande sur le serveur...</span>
            </div>
          )}

          {tc.output && (
            <pre
              ref={outputRef}
              className="mono"
              style={{
                margin: 0,
                padding: 7,
                background: '#070b11',
                borderRadius: 6,
                maxHeight: 220,
                overflow: 'auto',
                fontSize: 11,
                color: '#cbd5e1',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
              }}
            >
              {tc.output}
            </pre>
          )}

          {isRunning && runId && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                {tc.noTimeout
                  ? 'Mode sans limite actif — utilisez Kill si la commande se bloque.'
                  : 'Timeout par défaut : 60 s'}
              </span>
              <button
                type="button"
                className="btn btn-sm btn-danger"
                onClick={() => onKillTool(runId, tc.id)}
                title="Tuer uniquement cette commande en cours (l'agent IA recevra la sortie partielle et continuera)"
              >
                <Square size={10} fill="currentColor" /> Kill commande
              </button>
            </div>
          )}

          {tc.error && (
            <div style={{ color: 'var(--crit)', fontSize: 11.5 }}>{tc.error}</div>
          )}
        </div>
      )}
    </div>
  );
};

export const AiCopilotPanel: React.FC<AiCopilotPanelProps> = ({
  serverName,
  currentCwd,
  config,
  width,
  conversations,
  activeConversationId,
  runningConversationIds,
  messages,
  activeRunId,
  onSelectConversation,
  onCreateConversation,
  onRenameConversation,
  onDeleteConversation,
  onChangeAutonomy,
  onOpenSettings,
  onSendPrompt,
  onRetry,
  onContinueMaxSteps,
  onAbortRun,
  onKillTool,
  onResolveApproval,
  onClearHistory,
  onOpenLogs,
  onInsertInTerminal,
  onClose,
}) => {
  const [input, setInput] = useState('');
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, activeConversationId]);

  const activeConv = conversations.find((c) => c.id === activeConversationId) ?? null;
  const isRunning = activeRunId !== null;

  const submit = () => {
    const trimmed = input.trim();
    if (!trimmed || isRunning) return;
    setInput('');
    onSendPrompt(trimmed);
  };

  const commitRename = () => {
    if (renamingId && renameValue.trim()) {
      onRenameConversation(renamingId, renameValue.trim());
    }
    setRenamingId(null);
    setRenameValue('');
  };

  return (
    <aside
      className="ai-panel"
      style={width ? { width } : undefined}
      aria-label="Copilote IA Termind"
    >
      <div className="ai-header">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, minInlineSize: 0 }}>
            <Sparkles size={15} color="var(--ai-accent)" style={{ flexShrink: 0 }} />
            <strong style={{ fontSize: 13 }}>Copilote IA</strong>
            <button
              type="button"
              className="badge badge-ai mono"
              style={{ cursor: 'pointer', maxWidth: 135 }}
              onClick={onOpenSettings}
              title="Configurer le fournisseur et le modèle IA"
            >
              <span className="trunc">
                {config.provider}:{config.model}
              </span>
            </button>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
            <button
              type="button"
              className="icon-btn"
              onClick={onOpenSettings}
              title="Paramètres IA"
              aria-label="Paramètres IA"
            >
              <Settings2 size={14} />
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={onClearHistory}
              title="Vider les messages de cette session"
              aria-label="Vider cette session"
            >
              <Trash2 size={13} />
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={onClose}
              title="Masquer le panneau IA"
              aria-label="Masquer le panneau IA"
            >
              <X size={14} />
            </button>
          </div>
        </div>

        {/* Multi-Session AI Bar */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <button
            type="button"
            className="btn btn-sm"
            style={{
              flex: 1,
              justifyContent: 'space-between',
              minInlineSize: 0,
              background: sessionsOpen ? 'var(--bg-active)' : 'var(--bg-canvas)',
            }}
            onClick={() => setSessionsOpen((v) => !v)}
            title="Basculer entre les sessions IA enregistrées pour ce serveur"
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minInlineSize: 0 }}>
              <History size={12} color="var(--ai-accent)" style={{ flexShrink: 0 }} />
              <span className="trunc" style={{ fontSize: 11.5 }}>
                {activeConv?.title || 'Nouvelle session'}
              </span>
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
              <span className="badge badge-muted num" style={{ fontSize: 10, padding: '0 5px' }}>
                {conversations.length}
              </span>
              <ChevronDown
                size={12}
                style={{
                  transform: sessionsOpen ? 'rotate(180deg)' : undefined,
                  transition: 'transform 120ms ease',
                }}
              />
            </span>
          </button>

          <button
            type="button"
            className="btn btn-sm btn-ai"
            onClick={() => {
              onCreateConversation();
              setSessionsOpen(false);
            }}
            title="Créer une nouvelle session de chat IA"
          >
            <MessageSquarePlus size={12} /> Nouvelle
          </button>
        </div>

        {/* Expandable Persistent Sessions Drawer */}
        {sessionsOpen && (
          <div
            style={{
              background: 'var(--bg-canvas)',
              border: '1px solid var(--border-strong)',
              borderRadius: 8,
              padding: 6,
              maxHeight: 220,
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: 3,
            }}
          >
            {conversations.length === 0 ? (
              <div style={{ padding: 10, fontSize: 11.5, color: 'var(--text-muted)', textAlign: 'center' }}>
                Aucune session enregistrée pour ce serveur.
              </div>
            ) : (
              conversations.map((conv) => {
                const isAct = conv.id === activeConversationId;
                const convRunning = Boolean(runningConversationIds[conv.id]);
                const isRenaming = renamingId === conv.id;
                return (
                  <div
                    key={conv.id}
                    className={`server-item ${isAct ? 'active' : ''}`}
                    style={{ padding: '6px 7px', marginBottom: 0, gap: 7 }}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      if (!isRenaming) {
                        onSelectConversation(conv.id);
                        setSessionsOpen(false);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (!isRenaming && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault();
                        onSelectConversation(conv.id);
                        setSessionsOpen(false);
                      }
                    }}
                  >
                    {convRunning ? (
                      <Loader2 size={12} className="spin" color="var(--ai-accent)" style={{ flexShrink: 0 }} />
                    ) : (
                      <span
                        className="session-tab-dot"
                        style={{
                          width: 6,
                          height: 6,
                          background: isAct ? 'var(--ai-accent)' : 'var(--text-muted)',
                        }}
                      />
                    )}

                    <div className="server-item-info">
                      {isRenaming ? (
                        <input
                          className="input-box"
                          style={{ height: 22, fontSize: 11.5, padding: '0 6px' }}
                          value={renameValue}
                          autoFocus
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => setRenameValue(e.target.value)}
                          onBlur={commitRename}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === 'Enter') commitRename();
                            else if (e.key === 'Escape') {
                              setRenamingId(null);
                              setRenameValue('');
                            }
                          }}
                        />
                      ) : (
                        <>
                          <span className="trunc" style={{ fontSize: 11.5, fontWeight: isAct ? 600 : 500 }}>
                            {conv.title}
                          </span>
                          <span style={{ fontSize: 10, color: 'var(--text-muted)' }} className="num">
                            {conv.messageCount} msg • {formatDateShort(conv.updatedAt)}
                          </span>
                        </>
                      )}
                    </div>

                    {!isRenaming && (
                      <div
                        className="server-item-actions"
                        style={{ display: isAct ? 'flex' : undefined }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: 22, height: 22 }}
                          title="Renommer la session"
                          onClick={() => {
                            setRenamingId(conv.id);
                            setRenameValue(conv.title);
                          }}
                        >
                          <Edit3 size={11} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn danger"
                          style={{ width: 22, height: 22 }}
                          title="Supprimer cette session IA"
                          onClick={() => onDeleteConversation(conv.id)}
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        <div className="ai-mode-bar" role="group" aria-label="Niveau d'autonomie IA">
          {(
            [
              ['hybrid', 'Hybride', 'Lecture auto, actions validées'],
              ['strict', 'Strict', 'Validation sur chaque outil'],
              ['autopilot', 'Autopilote', 'Auto sauf commandes critiques'],
            ] as const
          ).map(([mode, lbl, tip]) => (
            <button
              key={mode}
              type="button"
              className={`ai-mode-btn ${config.autonomyMode === mode ? `active ${mode}` : ''}`}
              title={tip}
              onClick={() => onChangeAutonomy(mode)}
            >
              {lbl}
            </button>
          ))}
        </div>
      </div>

      <div ref={listRef} className="ai-messages">
        {messages.length === 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingTop: 6 }}>
            <div className="card" style={{ padding: 12, gap: 6 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <Bot size={16} color="var(--ai-accent)" />
                <strong style={{ fontSize: 12.5 }}>Pilote serveur actif sur {serverName}</strong>
              </div>
              <p style={{ margin: 0, fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                Demandez-moi de diagnostiquer des pannes, inspecter des logs, gérer systemd/Docker ou
                corriger des fichiers de configuration.
                {config.autonomyMode === 'hybrid' &&
                  ' En mode Hybride, je diagnostique librement et vous valide chaque modification.'}
              </p>
              <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                CWD : {currentCwd}
              </div>
            </div>

            <div className="quick-chips">
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  className="quick-chip"
                  onClick={() => onSendPrompt(q)}
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg, idx) => {
            const isLastMessage = idx === messages.length - 1;
            return (
            <div key={msg.id} className="ai-msg">
              {msg.role === 'user' ? (
                <div className="ai-bubble user">{msg.content}</div>
              ) : (
                <>
                  {msg.toolCalls && msg.toolCalls.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {msg.toolCalls.map((tc) => (
                        <ToolCallCard
                          key={tc.id}
                          tc={tc}
                          runId={activeRunId}
                          onKillTool={onKillTool}
                          onResolveApproval={onResolveApproval}
                        />
                      ))}
                    </div>
                  )}

                  {msg.thinkingSummary && (
                    <details className="ai-thinking-details">
                      <summary>
                        <Brain size={11} color="var(--ai-accent)" />
                        <span>Raisonnement du modèle</span>
                      </summary>
                      <div className="ai-thinking-body">{msg.thinkingSummary}</div>
                    </details>
                  )}

                  {msg.isStreaming && <AiPhaseBanner msg={msg} />}

                  {(msg.content || msg.error || msg.maxStepsReached) && (
                    <div className="ai-bubble assistant">
                      {msg.content ? (
                        <AiMarkdown
                          content={msg.content}
                          onInsertInTerminal={onInsertInTerminal}
                        />
                      ) : null}

                      {msg.maxStepsReached && !msg.error && (
                        <div
                          style={{
                            marginTop: 8,
                            paddingTop: 8,
                            borderTop: '1px solid var(--border)',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 6,
                            flexWrap: 'wrap',
                          }}
                        >
                          <span style={{ fontSize: 11.5, color: 'var(--warn)' }}>
                            Limite d’étapes atteinte — l’agent peut continuer
                          </span>
                          {isLastMessage && (
                            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                              <button
                                type="button"
                                className="btn btn-sm btn-ai"
                                disabled={isRunning}
                                onClick={() => onContinueMaxSteps(10)}
                                title="Autoriser 10 étapes supplémentaires pour terminer la tâche"
                              >
                                <Play size={11} /> +10 étapes
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm"
                                disabled={isRunning}
                                onClick={() => onContinueMaxSteps(25)}
                                title="Autoriser 25 étapes supplémentaires pour les tâches longues"
                              >
                                +25
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      {msg.error && (
                        <div
                          style={{
                            marginTop: 8,
                            paddingTop: 8,
                            borderTop: '1px solid var(--border)',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 6,
                            flexWrap: 'wrap',
                          }}
                        >
                          <span style={{ fontSize: 11.5, color: 'var(--crit)' }}>
                            Trace complète disponible dans les journaux
                          </span>
                          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                            {isLastMessage && (
                              <button
                                type="button"
                                className="btn btn-sm btn-ai"
                                disabled={isRunning}
                                onClick={onRetry}
                                title="Relancer la dernière requête IA sans ré-exécuter les outils déjà terminés"
                              >
                                <RotateCcw size={12} /> Réessayer
                              </button>
                            )}
                            <button type="button" className="btn btn-sm" onClick={onOpenLogs}>
                              Voir logs
                            </button>
                            <button type="button" className="btn btn-sm" onClick={onOpenSettings}>
                              Configurer IA
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
            );
          })
        )}
      </div>

      <div className="ai-composer">
        <textarea
          className="ai-textarea"
          placeholder={`Piloter ${serverName}... (Entrée pour envoyer, Maj+Entrée pour nouvelle ligne)`}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
          <span style={{ fontSize: 11, color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            {(() => {
              if (!isRunning) return 'Ctrl+Shift+A pour masquer';
              const last = messages[messages.length - 1];
              const p = last?.phase;
              if (p === 'executing_tool') {
                return (
                  <>
                    <TerminalIcon size={11} color="var(--accent)" />
                    <span style={{ color: 'var(--accent)' }}>Commande en cours sur le serveur...</span>
                  </>
                );
              }
              if (p === 'awaiting_approval') {
                return (
                  <>
                    <ShieldAlert size={11} color="var(--warn)" />
                    <span style={{ color: 'var(--warn)' }}>En attente de validation...</span>
                  </>
                );
              }
              return (
                <>
                  <Loader2 size={11} className="spin" color="var(--ai-accent)" />
                  <span style={{ color: '#c7d2fe' }}>Réflexion IA...</span>
                </>
              );
            })()}
          </span>
          {isRunning && activeRunId ? (
            <button
              type="button"
              className="btn btn-sm btn-danger"
              onClick={() => onAbortRun(activeRunId)}
              title="Interrompre immédiatement la requête IA en cours"
            >
              <Square size={11} fill="currentColor" />
              Arrêter
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-sm btn-ai"
              disabled={!input.trim()}
              onClick={submit}
            >
              <Send size={13} />
              Envoyer
            </button>
          )}
        </div>
      </div>
    </aside>
  );
};
