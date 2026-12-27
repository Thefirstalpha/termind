import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Loader2,
  Send,
  Settings2,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AiAutonomyMode,
  AiConfig,
  AiMessage,
  AiToolCallRecord,
} from '../../../shared/types';

interface AiCopilotPanelProps {
  sessionId: string;
  serverName: string;
  currentCwd: string;
  config: AiConfig;
  messages: AiMessage[];
  activeRunId: string | null;
  onChangeAutonomy: (mode: AiAutonomyMode) => void;
  onOpenSettings: () => void;
  onSendPrompt: (prompt: string) => void;
  onResolveApproval: (
    runId: string,
    toolCallId: string,
    approved: boolean,
    editedCommand?: string
  ) => void;
  onClearHistory: () => void;
  onOpenLogs: () => void;
  onClose: () => void;
}

const QUICK_PROMPTS = [
  'Fais un bilan complet de la santé du serveur (CPU, RAM, disques, services).',
  'Lance un audit de sécurité complet et identifie les failles prioritaires.',
  'Y a-t-il des services systemd en échec ? Analyse les logs et propose une correction.',
  'Vérifie les conteneurs Docker et leurs performances.',
];

function renderSimpleMarkdown(text: string): React.ReactNode {
  const parts = text.split(/(```[\s\S]*?```)/g);
  return parts.map((segment, idx) => {
    if (segment.startsWith('```') && segment.endsWith('```')) {
      const inner = segment.replace(/^```[a-zA-Z0-9_-]*\n?/, '').replace(/```$/, '');
      return (
        <pre key={idx}>
          <code>{inner}</code>
        </pre>
      );
    }
    // Inline code and bold
    const lines = segment.split('\n');
    return (
      <div key={idx} style={{ whiteSpace: 'pre-wrap' }}>
        {lines.map((line, lIdx) => {
          const tokens = line.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
          return (
            <React.Fragment key={lIdx}>
              {tokens.map((tok, tIdx) => {
                if (tok.startsWith('`') && tok.endsWith('`')) {
                  return <code key={tIdx}>{tok.slice(1, -1)}</code>;
                }
                if (tok.startsWith('**') && tok.endsWith('**')) {
                  return <strong key={tIdx}>{tok.slice(2, -2)}</strong>;
                }
                return <React.Fragment key={tIdx}>{tok}</React.Fragment>;
              })}
              {lIdx < lines.length - 1 && <br />}
            </React.Fragment>
          );
        })}
      </div>
    );
  });
}

const ToolCallCard: React.FC<{
  tc: AiToolCallRecord;
  runId: string | null;
  onResolveApproval: (
    runId: string,
    toolCallId: string,
    approved: boolean,
    editedCommand?: string
  ) => void;
}> = ({ tc, runId, onResolveApproval }) => {
  const [expanded, setExpanded] = useState(tc.status === 'pending_approval');
  const [editedCmd, setEditedCmd] = useState(String(tc.args.command ?? ''));

  useEffect(() => {
    if (tc.status === 'pending_approval') setExpanded(true);
  }, [tc.status]);

  const isPending = tc.status === 'pending_approval';
  const isCritical = tc.riskLevel === 'critical';
  const isShellTool = tc.name === 'run_command' || tc.name === 'run_read_command';

  return (
    <div
      className={`tool-card ${isPending ? (isCritical ? 'critical' : 'pending') : ''}`}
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
          {tc.status === 'completed' && <CheckCircle2 size={13} color="var(--ok)" />}
          {tc.status === 'rejected' && <XCircle size={13} color="var(--text-muted)" />}
          {tc.status === 'error' && <AlertTriangle size={13} color="var(--crit)" />}
          {tc.status === 'pending_approval' && (
            <ShieldAlert size={13} color={isCritical ? 'var(--crit)' : 'var(--warn)'} />
          )}
          <span className="mono trunc" style={{ fontSize: 11.5 }}>
            {tc.summary}
          </span>
        </div>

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
                  <input
                    id={`cmd-${tc.id}`}
                    className="input-box mono"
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

              <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={!runId}
                  onClick={() => runId && onResolveApproval(runId, tc.id, false)}
                >
                  <X size={12} /> Refuser
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${isCritical ? 'btn-danger' : 'btn-ok'}`}
                  disabled={!runId}
                  onClick={() =>
                    runId &&
                    onResolveApproval(
                      runId,
                      tc.id,
                      true,
                      isShellTool ? editedCmd : undefined
                    )
                  }
                >
                  <Check size={12} /> Approuver & Exécuter
                </button>
              </div>
            </>
          )}

          {tc.output && (
            <pre
              className="mono"
              style={{
                margin: 0,
                padding: 7,
                background: '#070b11',
                borderRadius: 6,
                maxHeight: 190,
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
  messages,
  activeRunId,
  onChangeAutonomy,
  onOpenSettings,
  onSendPrompt,
  onResolveApproval,
  onClearHistory,
  onOpenLogs,
  onClose,
}) => {
  const [input, setInput] = useState('');
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const isRunning = activeRunId !== null;

  const submit = () => {
    const trimmed = input.trim();
    if (!trimmed || isRunning) return;
    setInput('');
    onSendPrompt(trimmed);
  };

  return (
    <aside className="ai-panel" aria-label="Copilote IA Termind">
      <div className="ai-header">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <Sparkles size={15} color="var(--ai-accent)" />
            <strong style={{ fontSize: 13 }}>Copilote IA</strong>
            <button
              type="button"
              className="badge badge-ai mono"
              style={{ cursor: 'pointer', maxWidth: 145 }}
              onClick={onOpenSettings}
              title="Configurer le fournisseur et le modèle IA"
            >
              <span className="trunc">
                {config.provider}:{config.model}
              </span>
            </button>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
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
              title="Effacer la conversation"
              aria-label="Effacer la conversation"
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
          messages.map((msg) => (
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
                          onResolveApproval={onResolveApproval}
                        />
                      ))}
                    </div>
                  )}

                  {(msg.content || msg.isStreaming || msg.error) && (
                    <div className="ai-bubble assistant">
                      {msg.content ? (
                        renderSimpleMarkdown(msg.content)
                      ) : msg.isStreaming ? (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--text-secondary)' }}>
                          <Loader2 size={13} className="spin" /> Analyse du serveur en cours...
                        </span>
                      ) : null}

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
                          <div style={{ display: 'flex', gap: 5 }}>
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
          ))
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
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            {isRunning ? 'Exécution de l’agent IA...' : 'Ctrl+Shift+A pour masquer'}
          </span>
          <button
            type="button"
            className="btn btn-sm btn-ai"
            disabled={!input.trim() || isRunning}
            onClick={submit}
          >
            {isRunning ? <Loader2 size={13} className="spin" /> : <Send size={13} />}
            Envoyer
          </button>
        </div>
      </div>
    </aside>
  );
};
