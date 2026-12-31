import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeftRight,
  Bot,
  Box,
  Columns2,
  Cpu,
  Download,
  FileCode2,
  FolderTree,
  Gauge,
  Globe,
  HardDrive,
  KeyRound,
  Layers,
  ListChecks,
  LogOut,
  Maximize2,
  Minus,
  Palette,
  PanelLeft,
  Plus,
  ScrollText,
  Server,
  Settings2,
  ShieldCheck,
  Sparkles,
  Square,
  Terminal as TerminalIcon,
  X,
  Zap,
} from 'lucide-react';
import type {
  ActiveSessionInfo,
  AiAutonomyMode,
  AiConfig,
  AiConversationSummary,
  AiMessage,
  AppUpdateInfo,
  LogEntry,
  MacroShortcut,
  ServerProfile,
  SftpEntry,
  SystemMetricsSnapshot,
  TerminalSecret,
} from '../shared/types';
import {
  buildEnvironmentInitScript,
  eventToShortcutString,
} from '../shared/environments';
import { ServerSidebar } from './components/Sidebar/ServerSidebar';
import { TerminalPane } from './components/Terminal/TerminalPane';
import { SftpExplorer } from './components/Files/SftpExplorer';
import { FileEditor } from './components/Files/FileEditor';
import { SystemDashboard } from './components/Monitor/SystemDashboard';
import { ProcessesView } from './components/Admin/ProcessesView';
import { ServicesView } from './components/Admin/ServicesView';
import { DockerView } from './components/Admin/DockerView';
import { SecurityView } from './components/Security/SecurityView';
import { LogsViewer } from './components/Logs/LogsViewer';
import { AiCopilotPanel } from './components/Ai/AiCopilotPanel';
import { MacroDrawer } from './components/Macros/MacroDrawer';
import { MacroModal } from './components/Macros/MacroModal';
import { SecretModal } from './components/Macros/SecretModal';
import { QuickActionPopover, type PopoverAnchorPos } from './components/Macros/QuickActionPopover';
import { ProfileModal } from './components/Modals/ProfileModal';
import { SshConfigModal } from './components/Modals/SshConfigModal';
import { OnboardingModal } from './components/Modals/OnboardingModal';
import { UpdateModal } from './components/Modals/UpdateModal';
import { ResizeHandle } from './components/Common/ResizeHandle';
import { AgentModal } from './components/Modals/AgentModal';
import { AiSettingsModal } from './components/Modals/AiSettingsModal';
import { ConfirmDialog } from './components/Modals/ConfirmDialog';
import { useI18n } from './i18n';
import { formatRate } from './utils/format';

type WorkspaceView = 'terminal' | 'dashboard' | 'processes' | 'services' | 'docker' | 'security';

interface TerminalTabItem {
  kind: 'terminal';
  id: string;
  title: string;
}

interface EditorTabItem {
  kind: 'editor';
  id: string;
  filePath: string;
  title: string;
  initialContent: string;
  dirty: boolean;
}

type DeckTab = TerminalTabItem | EditorTabItem;

interface SessionUiState {
  activeView: WorkspaceView;
  sftpVisible: boolean;
  sftpSync: boolean;
  terminalCwd: string;
  tabs: DeckTab[];
  activeTabId: string | null;
  fontSize: number;
  metricsHistory: SystemMetricsSnapshot[];
  activeAiConversationId: string | null;
}

interface ToastItem {
  id: number;
  message: string;
  tone: 'ok' | 'error' | 'info';
}

const DEFAULT_AI_CONFIG: AiConfig = {
  provider: 'ollama',
  baseUrl: 'http://localhost:11434',
  model: 'llama3.1:8b',
  autonomyMode: 'hybrid',
  temperature: 0.2,
  maxSteps: 10,
  hasApiKey: false,
};

const MAX_HISTORY_POINTS = 60;

function readStoredNumber(key: string, fallback: number, min: number, max: number): number {
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? Number.parseFloat(raw) : Number.NaN;
    if (Number.isFinite(parsed)) return Math.max(min, Math.min(max, parsed));
  } catch {
    // ignore storage error
  }
  return fallback;
}

export const App: React.FC = () => {
  const { locale, setLocale, t, packs, fmt } = useI18n();
  const [profiles, setProfiles] = useState<ServerProfile[]>([]);
  const [sessions, setSessions] = useState<ActiveSessionInfo[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [sessionStateMap, setSessionStateMap] = useState<Record<string, SessionUiState>>({});
  const [connectingProfileId, setConnectingProfileId] = useState<string | null>(null);

  // Resizable layout widths & cross-server split terminal state
  const [sidebarWidth, setSidebarWidth] = useState(() =>
    readStoredNumber('termind:sidebarWidth', 248, 180, 460)
  );
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sftpWidth, setSftpWidth] = useState(() =>
    readStoredNumber('termind:sftpWidth', 310, 190, 580)
  );
  const [aiWidth, setAiWidth] = useState(() =>
    readStoredNumber('termind:aiWidth', 390, 280, 820)
  );
  const [splitRatio, setSplitRatio] = useState(() =>
    readStoredNumber('termind:splitRatio', 50, 22, 78)
  );
  const [splitPane, setSplitPane] = useState<{ sessionId: string; terminalId: string } | null>(
    null
  );
  const splitStageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem('termind:sidebarWidth', String(Math.round(sidebarWidth)));
      window.localStorage.setItem('termind:sftpWidth', String(Math.round(sftpWidth)));
      window.localStorage.setItem('termind:aiWidth', String(Math.round(aiWidth)));
      window.localStorage.setItem('termind:splitRatio', String(Math.round(splitRatio)));
    } catch {
      // ignore
    }
  }, [sidebarWidth, sftpWidth, aiWidth, splitRatio]);

  const [aiOpen, setAiOpen] = useState(true);
  const [aiConfig, setAiConfig] = useState<AiConfig>(DEFAULT_AI_CONFIG);
  const [aiSettingsOpen, setAiSettingsOpen] = useState(false);
  const [agentModalOpen, setAgentModalOpen] = useState(false);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);

  // Persistent multi-session AI state (keyed by profileId & conversationId)
  const [aiConversationsByProfile, setAiConversationsByProfile] = useState<
    Record<string, AiConversationSummary[]>
  >({});
  const [aiMessagesByConv, setAiMessagesByConv] = useState<Record<string, AiMessage[]>>({});
  const [aiActiveRunByConv, setAiActiveRunByConv] = useState<Record<string, string | null>>({});

  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [logsOpen, setLogsOpen] = useState(false);
  const [selectedLogId, setSelectedLogId] = useState<string | null>(null);
  const [unreadErrors, setUnreadErrors] = useState(0);
  const logsOpenRef = useRef(false);
  logsOpenRef.current = logsOpen;

  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [profileModalTab, setProfileModalTab] = useState<'connection' | 'environments'>('connection');
  const [profileModalDefaultSshConfig, setProfileModalDefaultSshConfig] = useState(false);
  const [editingProfile, setEditingProfile] = useState<ServerProfile | null>(null);
  const [deleteProfileTarget, setDeleteProfileTarget] = useState<ServerProfile | null>(null);
  const [sshConfigModalOpen, setSshConfigModalOpen] = useState(false);

  const [macros, setMacros] = useState<MacroShortcut[]>([]);
  const [macroDrawerOpen, setMacroDrawerOpen] = useState(false);
  const [macroDrawerTab, setMacroDrawerTab] = useState<'macros' | 'secrets'>('macros');
  const [quickPopoverOpen, setQuickPopoverOpen] = useState(false);
  const [quickPopoverMode, setQuickPopoverMode] = useState<'macros' | 'secrets'>('macros');
  const [quickPopoverPos, setQuickPopoverPos] = useState<PopoverAnchorPos | null>(null);

  const computeTerminalCursorAnchor = useCallback((): PopoverAnchorPos | null => {
    const activeEl = document.activeElement as HTMLElement | null;
    let textarea: HTMLElement | null =
      activeEl && activeEl.classList.contains('xterm-helper-textarea') ? activeEl : null;

    if (!textarea) {
      const candidates = document.querySelectorAll<HTMLElement>(
        '.terminal-instance .xterm-helper-textarea'
      );
      for (const el of candidates) {
        const container = el.closest('.terminal-instance') as HTMLElement | null;
        if (container && container.offsetParent !== null) {
          textarea = el;
          break;
        }
      }
    }
    if (!textarea) return null;

    const rect = textarea.getBoundingClientRect();
    if (rect.left === 0 && rect.top === 0) return null;

    const popW = 390;
    const estH = 350;
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - popW - 12));
    const spaceBelow = window.innerHeight - rect.bottom;

    if (spaceBelow < estH && rect.top > estH) {
      return { left, bottom: Math.max(12, window.innerHeight - rect.top + 6) };
    }
    return { left, top: Math.max(46, Math.min(rect.bottom + 6, window.innerHeight - 160)) };
  }, []);

  const openQuickPopover = useCallback(
    (mode: 'macros' | 'secrets', toggleIfSame = true) => {
      if (toggleIfSame && quickPopoverOpen && quickPopoverMode === mode) {
        setQuickPopoverOpen(false);
        return;
      }
      setQuickPopoverPos(computeTerminalCursorAnchor());
      setQuickPopoverMode(mode);
      setQuickPopoverOpen(true);
    },
    [quickPopoverOpen, quickPopoverMode, computeTerminalCursorAnchor]
  );
  const [macroModalOpen, setMacroModalOpen] = useState(false);
  const [editingMacro, setEditingMacro] = useState<MacroShortcut | null>(null);
  const [deleteMacroTarget, setDeleteMacroTarget] = useState<MacroShortcut | null>(null);

  const [terminalSecrets, setTerminalSecrets] = useState<TerminalSecret[]>([]);
  const [secretModalOpen, setSecretModalOpen] = useState(false);
  const [editingSecret, setEditingSecret] = useState<TerminalSecret | null>(null);
  const [deleteSecretTarget, setDeleteSecretTarget] = useState<TerminalSecret | null>(null);

  const [isMaximized, setIsMaximized] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastCounter = useRef(1);

  // First-launch setup wizard, Appearance modal & isolated Demo Pack state
  const [isFirstLaunch, setIsFirstLaunch] = useState(() => {
    try {
      return window.localStorage.getItem('termind:onboarded') !== '1';
    } catch {
      return false;
    }
  });
  const [onboardingOpen, setOnboardingOpen] = useState(() => {
    try {
      return window.localStorage.getItem('termind:onboarded') !== '1';
    } catch {
      return false;
    }
  });
  const [demoMode, setDemoMode] = useState(() => {
    try {
      return window.localStorage.getItem('termind:demoMode') === '1';
    } catch {
      return false;
    }
  });

  const openLogsAt = useCallback((logId?: string | null) => {
    setLogsOpen(true);
    setUnreadErrors(0);
    if (logId) setSelectedLogId(logId);
  }, []);

  const notify = useCallback((message: string, tone: 'ok' | 'error' | 'info' = 'info') => {
    const id = toastCounter.current++;
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, tone === 'error' ? 7000 : 4200);
  }, []);

  const updateSessionState = useCallback(
    (sessionId: string, updater: (prev: SessionUiState) => SessionUiState) => {
      setSessionStateMap((prev) => {
        const cur = prev[sessionId];
        if (!cur) return prev;
        return { ...prev, [sessionId]: updater(cur) };
      });
    },
    []
  );

  // Initial load
  useEffect(() => {
    void window.termind.listProfiles().then(setProfiles);
    void window.termind.getAiConfig().then(setAiConfig);
    void window.termind.windowIsMaximized().then(setIsMaximized);
    void window.termind.listLogs().then(setLogs);
    void window.termind.listMacros().then(setMacros);
    void window.termind.listTerminalSecrets().then(setTerminalSecrets);
    void window.termind.getAppVersion().then((v) =>
      setUpdateInfo((prev) => prev ?? { currentVersion: v, updateAvailable: false, status: 'idle' })
    );
    const unsubUpdate = window.termind.onUpdateStatus((info) => {
      setUpdateInfo(info);
    });
    return () => {
      unsubUpdate();
    };
  }, []);

  // Capture renderer uncaught errors / unhandled promise rejections without truncation
  useEffect(() => {
    const onError = (ev: ErrorEvent) => {
      void window.termind.logFromRenderer({
        level: 'error',
        category: 'app',
        source: 'system',
        title: `Erreur interface : ${ev.message || 'Erreur JS'}`,
        message: ev.message || 'Erreur inconnue dans le renderer',
        errorDetail: {
          name: ev.error?.name || 'Error',
          message: ev.error?.message || ev.message || 'Erreur inconnue',
          stack: ev.error?.stack || `${ev.filename}:${ev.lineno}:${ev.colno}`,
        },
      });
    };
    const onRejection = (ev: PromiseRejectionEvent) => {
      const reason = ev.reason;
      const msg = reason instanceof Error ? reason.message : String(reason);
      void window.termind.logFromRenderer({
        level: 'error',
        category: 'app',
        source: 'system',
        title: 'Promesse rejetée (Interface)',
        message: msg,
        errorDetail: {
          name: reason instanceof Error ? reason.name : 'UnhandledRejection',
          message: msg,
          stack: reason instanceof Error ? reason.stack : undefined,
        },
      });
    };
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, []);

  // Subscribe to real-time audit log entries
  useEffect(() => {
    return window.termind.onLogEntry((entry) => {
      setLogs((prev) => [...prev.slice(-2499), entry]);
      if (entry.level === 'error' && !logsOpenRef.current) {
        setUnreadErrors((n) => n + 1);
      }
    });
  }, []);

  // Global keyboard shortcuts: Ctrl+Shift+A (AI), Ctrl+Shift+L (Logs)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setAiOpen((prev) => !prev);
      } else if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        setLogsOpen((prev) => {
          if (!prev) setUnreadErrors(0);
          return !prev;
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Subscribe to Electron main events
  useEffect(() => {
    const unsubMetrics = window.termind.onMetrics(({ sessionId, snapshot }) => {
      setSessionStateMap((prev) => {
        const cur = prev[sessionId];
        if (!cur) return prev;
        const nextHistory = [...cur.metricsHistory, snapshot].slice(-MAX_HISTORY_POINTS);
        return { ...prev, [sessionId]: { ...cur, metricsHistory: nextHistory } };
      });
      setSessions((prev) =>
        prev.map((s) =>
          s.sessionId === sessionId && s.telemetryMode !== snapshot.mode
            ? { ...s, telemetryMode: snapshot.mode }
            : s
        )
      );
    });

    const unsubCwd = window.termind.onTerminalCwd(({ sessionId, cwd }) => {
      setSessionStateMap((prev) => {
        const cur = prev[sessionId];
        if (!cur || cur.terminalCwd === cwd) return prev;
        return { ...prev, [sessionId]: { ...cur, terminalCwd: cwd } };
      });
    });

    const unsubStatus = window.termind.onSessionStatus(({ sessionId, status, telemetryMode, error }) => {
      setSessions((prev) =>
        prev.map((s) =>
          s.sessionId === sessionId
            ? { ...s, status, telemetryMode: telemetryMode ?? s.telemetryMode, error }
            : s
        )
      );
      if (status === 'error' && error) {
        notify(`Erreur session : ${error}`, 'error');
      }
    });

    const unsubAi = window.termind.onAiEvent((ev) => {
      const convId = ev.conversationId;
      if (ev.message && convId) {
        setAiMessagesByConv((prev) => {
          const list = prev[convId] ?? [];
          const exists = list.some((m) => m.id === ev.message!.id);
          const next = exists
            ? list.map((m) => (m.id === ev.message!.id ? ev.message! : m))
            : [...list, ev.message!];
          return { ...prev, [convId]: next };
        });
      }
      if (convId) {
        setAiActiveRunByConv((prev) => ({
          ...prev,
          [convId]: ev.type === 'run_complete' || ev.type === 'run_error' ? null : ev.runId,
        }));
      }
      if (ev.conversationSummary) {
        const sum = ev.conversationSummary;
        setAiConversationsByProfile((prev) => {
          const list = prev[sum.profileId] ?? [];
          const exists = list.some((c) => c.id === sum.id);
          const next = exists
            ? list.map((c) => (c.id === sum.id ? sum : c))
            : [sum, ...list];
          next.sort((a, b) => b.updatedAt - a.updatedAt);
          return { ...prev, [sum.profileId]: next };
        });
      }
      if (ev.type === 'tool_pending') {
        setAiOpen(true);
      }
    });

    return () => {
      unsubMetrics();
      unsubCwd();
      unsubStatus();
      unsubAi();
    };
  }, [notify]);

  const activeSession = useMemo(
    () => sessions.find((s) => s.sessionId === activeSessionId) ?? null,
    [sessions, activeSessionId]
  );

  const activeUi = activeSessionId ? sessionStateMap[activeSessionId] ?? null : null;
  const activeSnapshot =
    activeUi && activeUi.metricsHistory.length > 0
      ? activeUi.metricsHistory[activeUi.metricsHistory.length - 1]
      : null;

  const activeAiConversations = activeSession
    ? aiConversationsByProfile[activeSession.profileId] ?? []
    : [];
  const activeConversationId = activeUi?.activeAiConversationId ?? null;
  const activeAiMessages = activeConversationId ? aiMessagesByConv[activeConversationId] ?? [] : [];
  const activeAiRunId = activeConversationId ? aiActiveRunByConv[activeConversationId] ?? null : null;

  const pendingApprovalsCount = useMemo(() => {
    if (!activeSession) return 0;
    const convs = aiConversationsByProfile[activeSession.profileId] ?? [];
    let total = 0;
    for (const c of convs) {
      const msgs = aiMessagesByConv[c.id] ?? [];
      for (const m of msgs) {
        total += m.toolCalls?.filter((tc) => tc.status === 'pending_approval').length ?? 0;
      }
    }
    return total;
  }, [activeSession, aiConversationsByProfile, aiMessagesByConv]);

  const loadConversationMessages = useCallback(async (conversationId: string) => {
    const detail = await window.termind.aiGetConversation(conversationId);
    if (detail) {
      setAiMessagesByConv((prev) => ({ ...prev, [conversationId]: detail.messages }));
    }
  }, []);

  // Connect to a profile (optionally with a specific connection environment) and open initial terminal
  const handleConnectProfile = useCallback(
    async (profile: ServerProfile, environmentId?: string) => {
      setConnectingProfileId(profile.id);
      try {
        const info = await window.termind.connectSession(profile.id, environmentId);

        if (info.connectionMode === 'sftp_only') {
          setSessions((prev) => [...prev, info]);
          setSessionStateMap((prev) => ({
            ...prev,
            [info.sessionId]: {
              activeView: 'terminal',
              sftpVisible: true,
              sftpSync: false,
              terminalCwd: info.cwd,
              tabs: [],
              activeTabId: null,
              fontSize: 13.5,
              metricsHistory: [],
              activeAiConversationId: null,
            },
          }));
          setLogsOpen(false);
          setActiveSessionId(info.sessionId);
          notify(`Stockage SFTP connecté : ${profile.name}`, 'ok');
          return;
        }

        const { terminalId } = await window.termind.openTerminal(
          info.sessionId,
          110,
          30,
          info.startupCommand
        );
        const initialTerm: TerminalTabItem = {
          kind: 'terminal',
          id: terminalId,
          title: info.environmentName || 'bash #1',
        };
        const initialSnap = await window.termind.getMetricsSnapshot(info.sessionId);

        // Load persisted AI conversations for this server profile (or create first session)
        let convList = await window.termind.aiListConversations(profile.id);
        if (convList.length === 0) {
          const created = await window.termind.aiCreateConversation(profile.id);
          convList = [created];
        }
        const initialConvId = convList[0].id;
        setAiConversationsByProfile((prev) => ({ ...prev, [profile.id]: convList }));
        void loadConversationMessages(initialConvId);

        setSessions((prev) => [...prev, info]);
        setSessionStateMap((prev) => ({
          ...prev,
          [info.sessionId]: {
            activeView: 'terminal',
            sftpVisible: true,
            sftpSync: true,
            terminalCwd: info.cwd,
            tabs: [initialTerm],
            activeTabId: terminalId,
            fontSize: 13.5,
            metricsHistory: initialSnap ? [initialSnap] : [],
            activeAiConversationId: initialConvId,
          },
        }));
        setLogsOpen(false);
        setActiveSessionId(info.sessionId);
        notify(
          `Connecté à ${profile.name}${info.environmentName ? ` · ${info.environmentName}` : ''}`,
          'ok'
        );
      } catch (err) {
        notify(err instanceof Error ? err.message : String(err), 'error');
      } finally {
        setConnectingProfileId(null);
      }
    },
    [notify, loadConversationMessages]
  );

  const handleRunMacro = useCallback(
    (macro: MacroShortcut, forceInsertOnly = false) => {
      if (!activeSessionId || !activeSession) {
        notify('Connectez-vous à un serveur pour exécuter une macro.', 'info');
        return;
      }
      const st = sessionStateMap[activeSessionId];
      if (!st) return;

      const targetTerm =
        st.tabs.find((t) => t.kind === 'terminal' && t.id === st.activeTabId) ||
        st.tabs.find((t) => t.kind === 'terminal');

      const shouldExec = macro.autoExecute && !forceInsertOnly;
      const payload = shouldExec ? `${macro.command.replace(/\r?\n$/, '')}\n` : macro.command;

      setLogsOpen(false);
      if (targetTerm) {
        updateSessionState(activeSessionId, (cur) => ({
          ...cur,
          activeView: 'terminal',
          activeTabId: targetTerm.id,
        }));
        void window.termind.writeTerminal(activeSessionId, targetTerm.id, payload);
      } else {
        void window.termind
          .openTerminal(activeSessionId, 110, 30, shouldExec ? macro.command : undefined)
          .then(({ terminalId }) => {
            updateSessionState(activeSessionId, (cur) => ({
              ...cur,
              activeView: 'terminal',
              tabs: [...cur.tabs, { kind: 'terminal', id: terminalId, title: macro.name }],
              activeTabId: terminalId,
            }));
            if (!shouldExec) {
              setTimeout(() => void window.termind.writeTerminal(activeSessionId, terminalId, payload), 180);
            }
          });
      }

      void window.termind.recordMacroUsage(macro.id);
      setMacros((prev) =>
        prev.map((m) => (m.id === macro.id ? { ...m, usageCount: (m.usageCount || 0) + 1 } : m))
      );
      void window.termind.logFromRenderer({
        level: 'info',
        category: 'command',
        source: 'user',
        sessionId: activeSessionId,
        serverName: activeSession.profileName,
        title: `Macro ${shouldExec ? 'exécutée' : 'insérée'} : ${macro.name}`,
        message: macro.command,
        meta: { macroId: macro.id, shortcut: macro.shortcut, autoExecute: shouldExec },
      });
      notify(
        `${shouldExec ? 'Macro exécutée' : 'Commande insérée'} : ${macro.name}`,
        'info'
      );
    },
    [activeSessionId, activeSession, sessionStateMap, updateSessionState, notify]
  );

  const handleInjectSecret = useCallback(
    async (secret: TerminalSecret) => {
      if (!activeSessionId || !activeSession) {
        notify('Connectez-vous à un serveur pour injecter un mot de passe.', 'info');
        return;
      }
      const st = sessionStateMap[activeSessionId];
      if (!st) return;

      const targetTerm =
        st.tabs.find((t) => t.kind === 'terminal' && t.id === st.activeTabId) ||
        st.tabs.find((t) => t.kind === 'terminal');

      if (!targetTerm) {
        notify('Aucun onglet terminal ouvert sur cette session.', 'info');
        return;
      }

      try {
        setLogsOpen(false);
        updateSessionState(activeSessionId, (cur) => ({
          ...cur,
          activeView: 'terminal',
          activeTabId: targetTerm.id,
        }));
        await window.termind.injectTerminalSecret(activeSessionId, targetTerm.id, secret.id);
        setTerminalSecrets((prev) =>
          prev.map((s) => (s.id === secret.id ? { ...s, usageCount: (s.usageCount || 0) + 1 } : s))
        );
        notify(
          `Mot de passe injecté (••••••••) : ${secret.name}${secret.autoSubmit ? ' + Entrée' : ''}`,
          'ok'
        );
      } catch (err) {
        notify(err instanceof Error ? err.message : String(err), 'error');
      }
    },
    [activeSessionId, activeSession, sessionStateMap, updateSessionState, notify]
  );

  const handleCopySecret = useCallback(
    async (secret: TerminalSecret) => {
      try {
        await window.termind.copyTerminalSecret(secret.id);
        setTerminalSecrets((prev) =>
          prev.map((s) => (s.id === secret.id ? { ...s, usageCount: (s.usageCount || 0) + 1 } : s))
        );
        notify(`Mot de passe copié dans le presse-papiers : ${secret.name}`, 'info');
      } catch (err) {
        notify(err instanceof Error ? err.message : String(err), 'error');
      }
    },
    [notify]
  );

  // Match custom macro & password shortcuts globally (Ctrl+Alt+1, etc.) + Ctrl+Shift+M / Ctrl+Shift+P
  const runMacroRef = useRef(handleRunMacro);
  runMacroRef.current = handleRunMacro;
  const macrosRef = useRef(macros);
  macrosRef.current = macros;
  const injectSecretRef = useRef(handleInjectSecret);
  injectSecretRef.current = handleInjectSecret;
  const secretsRef = useRef(terminalSecrets);
  secretsRef.current = terminalSecrets;
  const activeSessionRef = useRef(activeSession);
  activeSessionRef.current = activeSession;
  const openQuickPopoverRef = useRef(openQuickPopover);
  openQuickPopoverRef.current = openQuickPopover;

  useEffect(() => {
    const onMacroKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        openQuickPopoverRef.current('macros', true);
        return;
      }
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        openQuickPopoverRef.current('secrets', true);
        return;
      }
      // Do not trigger shortcuts while a modal dialog is open or user is typing in a text input/textarea
      if (document.querySelector('dialog[open]')) return;
      const target = e.target as HTMLElement | null;
      const inRegularInput =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') &&
        !target.classList.contains('xterm-helper-textarea');
      if (inRegularInput) return;

      const combo = eventToShortcutString(e);
      if (!combo) return;

      const curSess = activeSessionRef.current;
      if (!curSess) return;
      // Prefer profile-scoped macro first, then global macro
      const macroMatch =
        macrosRef.current.find(
          (m) => m.shortcut === combo && m.scopeProfileId === curSess.profileId
        ) || macrosRef.current.find((m) => m.shortcut === combo && !m.scopeProfileId);

      if (macroMatch) {
        e.preventDefault();
        runMacroRef.current(macroMatch);
        return;
      }

      // Otherwise check DPAPI-encrypted terminal passwords (profile-scoped first, then global)
      const secretMatch =
        secretsRef.current.find(
          (s) => s.shortcut === combo && s.scopeProfileId === curSess.profileId
        ) || secretsRef.current.find((s) => s.shortcut === combo && !s.scopeProfileId);

      if (secretMatch) {
        e.preventDefault();
        void injectSecretRef.current(secretMatch);
      }
    };
    window.addEventListener('keydown', onMacroKey, true);
    return () => window.removeEventListener('keydown', onMacroKey, true);
  }, []);

  const handleCloseSession = async (sessionId: string) => {
    await window.termind.disconnectSession(sessionId);
    setSplitPane((prev) => (prev?.sessionId === sessionId ? null : prev));
    setSessions((prev) => {
      const remaining = prev.filter((s) => s.sessionId !== sessionId);
      if (activeSessionId === sessionId) {
        setActiveSessionId(remaining[0]?.sessionId ?? null);
      }
      return remaining;
    });
    setSessionStateMap((prev) => {
      const copy = { ...prev };
      delete copy[sessionId];
      return copy;
    });
  };

  const handleNewTerminalTab = async (
    sessionId: string,
    initialCommand?: string,
    customTitle?: string
  ) => {
    try {
      const { terminalId } = await window.termind.openTerminal(
        sessionId,
        110,
        30,
        initialCommand
      );
      updateSessionState(sessionId, (cur) => {
        const termCount = cur.tabs.filter((t) => t.kind === 'terminal').length + 1;
        const tab: TerminalTabItem = {
          kind: 'terminal',
          id: terminalId,
          title: customTitle || `bash #${termCount}`,
        };
        return {
          ...cur,
          activeView: 'terminal',
          tabs: [...cur.tabs, tab],
          activeTabId: terminalId,
        };
      });
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleCloseDeckTab = (sessionId: string, tab: DeckTab) => {
    if (tab.kind === 'terminal') {
      void window.termind.closeTerminal(sessionId, tab.id);
      setSplitPane((prev) =>
        prev && prev.sessionId === sessionId && prev.terminalId === tab.id ? null : prev
      );
    }
    updateSessionState(sessionId, (cur) => {
      const remaining = cur.tabs.filter((t) => t.id !== tab.id);
      const nextActive =
        cur.activeTabId === tab.id ? remaining[remaining.length - 1]?.id ?? null : cur.activeTabId;
      return { ...cur, tabs: remaining, activeTabId: nextActive };
    });
  };

  const handleSplitWithSession = useCallback(
    async (targetSessionId: string) => {
      const targetState = sessionStateMap[targetSessionId];
      if (!targetState) return;
      const existingTerm =
        targetState.tabs.find(
          (t) => t.kind === 'terminal' && t.id === targetState.activeTabId
        ) || targetState.tabs.find((t) => t.kind === 'terminal');

      let termId = existingTerm?.id;
      if (!termId) {
        const opened = await window.termind.openTerminal(targetSessionId, 90, 30);
        termId = opened.terminalId;
        updateSessionState(targetSessionId, (cur) => ({
          ...cur,
          tabs: [...cur.tabs, { kind: 'terminal', id: termId!, title: 'bash #1' }],
          activeTabId: cur.activeTabId || termId!,
        }));
      }

      setSplitPane({ sessionId: targetSessionId, terminalId: termId });
      if (activeSessionId) {
        updateSessionState(activeSessionId, (cur) => ({ ...cur, activeView: 'terminal' }));
      }
      setLogsOpen(false);
    },
    [sessionStateMap, activeSessionId, updateSessionState]
  );

  const handleToggleSplit = useCallback(async () => {
    if (splitPane) {
      setSplitPane(null);
      return;
    }
    if (!activeSessionId || !activeUi) return;

    // 1. Prefer another connected server's terminal if 2+ servers are connected!
    const otherSession = sessions.find((s) => s.sessionId !== activeSessionId);
    if (otherSession) {
      await handleSplitWithSession(otherSession.sessionId);
      return;
    }

    // 2. Otherwise use another terminal tab on the same server if one exists
    const otherTab = activeUi.tabs.find(
      (t) => t.kind === 'terminal' && t.id !== activeUi.activeTabId
    );
    if (otherTab) {
      setSplitPane({ sessionId: activeSessionId, terminalId: otherTab.id });
      return;
    }

    // 3. Otherwise open a brand-new terminal tab on the current server and put it on the right
    try {
      const { terminalId } = await window.termind.openTerminal(activeSessionId, 90, 30);
      const count = activeUi.tabs.filter((t) => t.kind === 'terminal').length + 1;
      updateSessionState(activeSessionId, (cur) => ({
        ...cur,
        tabs: [...cur.tabs, { kind: 'terminal', id: terminalId, title: `bash #${count}` }],
      }));
      setSplitPane({ sessionId: activeSessionId, terminalId });
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'error');
    }
  }, [splitPane, activeSessionId, activeUi, sessions, handleSplitWithSession, updateSessionState, notify]);

  const handleSwapSplit = useCallback(() => {
    if (!splitPane || !activeSessionId || !activeUi) return;
    const leftTab = activeUi.tabs.find(
      (t) => t.kind === 'terminal' && t.id === activeUi.activeTabId
    );
    const prevRight = splitPane;
    setActiveSessionId(prevRight.sessionId);
    updateSessionState(prevRight.sessionId, (cur) => ({
      ...cur,
      activeView: 'terminal',
      activeTabId: prevRight.terminalId,
    }));
    if (leftTab) {
      setSplitPane({ sessionId: activeSessionId, terminalId: leftTab.id });
    }
  }, [splitPane, activeSessionId, activeUi, updateSessionState]);

  const handleOpenRemoteFile = async (sessionId: string, entry: SftpEntry) => {
    const existing = sessionStateMap[sessionId]?.tabs.find(
      (t) => t.kind === 'editor' && t.filePath === entry.path
    );
    if (existing) {
      updateSessionState(sessionId, (cur) => ({
        ...cur,
        activeView: 'terminal',
        activeTabId: existing.id,
      }));
      return;
    }

    try {
      const res = await window.termind.sftpReadFile(sessionId, entry.path);
      const tabId = `editor:${entry.path}`;
      const tab: EditorTabItem = {
        kind: 'editor',
        id: tabId,
        filePath: entry.path,
        title: entry.name,
        initialContent: res.content,
        dirty: false,
      };
      updateSessionState(sessionId, (cur) => ({
        ...cur,
        activeView: 'terminal',
        tabs: [...cur.tabs, tab],
        activeTabId: tabId,
      }));
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleSyncTerminalToDir = (sessionId: string, dirPath: string) => {
    const st = sessionStateMap[sessionId];
    if (!st) return;
    const targetTerm =
      st.tabs.find((t) => t.kind === 'terminal' && t.id === st.activeTabId) ||
      st.tabs.find((t) => t.kind === 'terminal');
    if (targetTerm) {
      const escaped = dirPath.replace(/'/g, "'\\''");
      void window.termind.writeTerminal(sessionId, targetTerm.id, `cd '${escaped}'\n`);
      updateSessionState(sessionId, (cur) => ({ ...cur, activeTabId: targetTerm.id }));
    }
  };

  const handleCreateAiConversation = async () => {
    if (!activeSession) return;
    const created = await window.termind.aiCreateConversation(activeSession.profileId);
    setAiConversationsByProfile((prev) => ({
      ...prev,
      [activeSession.profileId]: [created, ...(prev[activeSession.profileId] ?? [])],
    }));
    setAiMessagesByConv((prev) => ({ ...prev, [created.id]: [] }));
    updateSessionState(activeSession.sessionId, (cur) => ({
      ...cur,
      activeAiConversationId: created.id,
    }));
  };

  const handleSelectAiConversation = async (conversationId: string) => {
    if (!activeSession) return;
    updateSessionState(activeSession.sessionId, (cur) => ({
      ...cur,
      activeAiConversationId: conversationId,
    }));
    await loadConversationMessages(conversationId);
  };

  const handleRenameAiConversation = async (conversationId: string, title: string) => {
    const updated = await window.termind.aiRenameConversation(conversationId, title);
    if (!updated) return;
    setAiConversationsByProfile((prev) => ({
      ...prev,
      [updated.profileId]: (prev[updated.profileId] ?? []).map((c) =>
        c.id === updated.id ? updated : c
      ),
    }));
  };

  const handleDeleteAiConversation = async (conversationId: string) => {
    if (!activeSession) return;
    await window.termind.aiDeleteConversation(conversationId);
    setAiMessagesByConv((prev) => {
      const copy = { ...prev };
      delete copy[conversationId];
      return copy;
    });
    const remaining = (aiConversationsByProfile[activeSession.profileId] ?? []).filter(
      (c) => c.id !== conversationId
    );
    if (remaining.length === 0) {
      const fresh = await window.termind.aiCreateConversation(activeSession.profileId);
      setAiConversationsByProfile((prev) => ({ ...prev, [activeSession.profileId]: [fresh] }));
      setAiMessagesByConv((prev) => ({ ...prev, [fresh.id]: [] }));
      updateSessionState(activeSession.sessionId, (cur) => ({
        ...cur,
        activeAiConversationId: fresh.id,
      }));
    } else {
      setAiConversationsByProfile((prev) => ({
        ...prev,
        [activeSession.profileId]: remaining,
      }));
      if (activeConversationId === conversationId) {
        updateSessionState(activeSession.sessionId, (cur) => ({
          ...cur,
          activeAiConversationId: remaining[0].id,
        }));
        await loadConversationMessages(remaining[0].id);
      }
    }
  };

  const handleSendAiPrompt = async (prompt: string) => {
    if (!activeSessionId || !activeSession || !activeUi) return;
    const targetConvId = activeUi.activeAiConversationId || '';
    const res = await window.termind.aiSendPrompt(
      activeSessionId,
      targetConvId,
      prompt,
      activeUi.terminalCwd
    );

    const convId = res.conversationId;
    if (activeUi.activeAiConversationId !== convId) {
      updateSessionState(activeSessionId, (cur) => ({
        ...cur,
        activeAiConversationId: convId,
      }));
    }
    setAiMessagesByConv((prev) => {
      const existing = prev[convId] ?? [];
      if (existing.some((m) => m.id === res.userMessage.id)) return prev;
      const merged = [...existing, res.userMessage].sort((a, b) => a.timestamp - b.timestamp);
      return { ...prev, [convId]: merged };
    });
    setAiActiveRunByConv((prev) => ({ ...prev, [convId]: res.runId }));
    setAiConversationsByProfile((prev) => {
      const list = prev[res.summary.profileId] ?? [];
      const exists = list.some((c) => c.id === res.summary.id);
      const next = exists
        ? list.map((c) => (c.id === res.summary.id ? res.summary : c))
        : [res.summary, ...list];
      next.sort((a, b) => b.updatedAt - a.updatedAt);
      return { ...prev, [res.summary.profileId]: next };
    });
  };

  const handleRetryAi = async () => {
    if (!activeSessionId || !activeSession || !activeUi?.activeAiConversationId) return;
    const convId = activeUi.activeAiConversationId;
    try {
      const res = await window.termind.aiRetry(activeSessionId, convId, activeUi.terminalCwd);
      setAiActiveRunByConv((prev) => ({ ...prev, [convId]: res.runId }));
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleContinueAi = async (extraSteps: number) => {
    if (!activeSessionId || !activeSession || !activeUi?.activeAiConversationId) return;
    const convId = activeUi.activeAiConversationId;
    try {
      const res = await window.termind.aiContinue(
        activeSessionId,
        convId,
        extraSteps,
        activeUi.terminalCwd
      );
      setAiActiveRunByConv((prev) => ({ ...prev, [convId]: res.runId }));
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handleChangeAutonomy = async (mode: AiAutonomyMode) => {
    const saved = await window.termind.saveAiConfig({
      provider: aiConfig.provider,
      baseUrl: aiConfig.baseUrl,
      model: aiConfig.model,
      autonomyMode: mode,
      temperature: aiConfig.temperature,
      maxSteps: aiConfig.maxSteps,
    });
    setAiConfig(saved);
  };

  const handleDeleteProfileConfirm = async () => {
    if (!deleteProfileTarget) return;
    await window.termind.deleteProfile(deleteProfileTarget.id);
    setProfiles((prev) => prev.filter((p) => p.id !== deleteProfileTarget.id));
    notify(`Profil supprimé : ${deleteProfileTarget.name}`, 'info');
    setDeleteProfileTarget(null);
  };

  const demoProfile = profiles.find((p) => p.isDemo);
  const visibleProfiles = useMemo(
    () => (demoMode ? profiles.filter((p) => p.isDemo) : profiles.filter((p) => !p.isDemo)),
    [profiles, demoMode]
  );

  const handleExitDemo = useCallback(async () => {
    const demoSessions = sessions.filter((s) => s.isDemo);
    for (const ds of demoSessions) {
      await window.termind.disconnectSession(ds.sessionId);
    }
    if (demoSessions.length > 0) {
      const removedIds = new Set(demoSessions.map((d) => d.sessionId));
      setSplitPane((prev) => (prev && removedIds.has(prev.sessionId) ? null : prev));
      setSessions((prev) => {
        const remaining = prev.filter((s) => !removedIds.has(s.sessionId));
        if (activeSessionId && removedIds.has(activeSessionId)) {
          setActiveSessionId(remaining[0]?.sessionId ?? null);
        }
        return remaining;
      });
      setSessionStateMap((prev) => {
        const copy = { ...prev };
        for (const id of removedIds) delete copy[id];
        return copy;
      });
    }
    setDemoMode(false);
    try {
      window.localStorage.setItem('termind:demoMode', '0');
    } catch {
      // ignore
    }
  }, [sessions, activeSessionId]);

  const handleCompleteOnboarding = useCallback(
    async (useDemoPack: boolean) => {
      try {
        window.localStorage.setItem('termind:onboarded', '1');
        window.localStorage.setItem('termind:demoMode', useDemoPack ? '1' : '0');
      } catch {
        // ignore
      }
      setIsFirstLaunch(false);
      setOnboardingOpen(false);

      if (useDemoPack) {
        setDemoMode(true);
        if (demoProfile && !sessions.some((s) => s.isDemo)) {
          void handleConnectProfile(demoProfile);
        }
      } else if (demoMode) {
        await handleExitDemo();
      } else {
        setDemoMode(false);
      }
    },
    [demoMode, demoProfile, sessions, handleConnectProfile, handleExitDemo]
  );

  return (
    <div className="app-shell">
      {/* Custom Titlebar with Windows Terminal-style Session Tabs */}
      <header className="titlebar">
        <div className="titlebar-left">
          <div className="brand-mark">
            <img
              src="./icon.svg"
              alt=""
              width={22}
              height={22}
              style={{ display: 'block', borderRadius: 5 }}
            />
            <span>TERMIND</span>
          </div>

          <div className="session-tabs" role="tablist" aria-label="Sessions serveur ouvertes">
            {sessions.map((s) => {
              const st = sessionStateMap[s.sessionId];
              const last = st?.metricsHistory[st.metricsHistory.length - 1];
              const isAct = s.sessionId === activeSessionId;
              return (
                <div
                  key={s.sessionId}
                  role="tab"
                  aria-selected={isAct}
                  tabIndex={0}
                  className={`session-tab ${isAct ? 'active' : ''}`}
                  onClick={() => {
                    setLogsOpen(false);
                    setActiveSessionId(s.sessionId);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      setLogsOpen(false);
                      setActiveSessionId(s.sessionId);
                    }
                  }}
                >
                  <span
                    className="session-tab-dot"
                    style={{ background: s.status === 'connected' ? s.color : 'var(--crit)' }}
                  />
                  <span className="trunc" style={{ fontSize: 12, fontWeight: isAct ? 600 : 500 }}>
                    {s.environmentName ? `${s.profileName} · ${s.environmentName}` : s.profileName}
                  </span>
                  {last && (
                    <span className="mono num" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                      {last.cpu.totalPercent.toFixed(0)}%
                    </span>
                  )}
                  <button
                    type="button"
                    className="session-tab-close"
                    aria-label={`Fermer ${s.profileName}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleCloseSession(s.sessionId);
                    }}
                  >
                    <X size={12} />
                  </button>
                </div>
              );
            })}
            {!demoMode && (
              <button
                type="button"
                className="icon-btn"
                title={t.titlebar.addServerTitle}
                aria-label={t.titlebar.addServerTitle}
                onClick={() => {
                  setEditingProfile(null);
                  setProfileModalOpen(true);
                }}
              >
                <Plus size={14} />
              </button>
            )}
          </div>
        </div>

        <div className="titlebar-right">
          {updateInfo &&
            (updateInfo.updateAvailable ||
              updateInfo.status === 'downloading' ||
              updateInfo.status === 'installing') && (
              <button
                type="button"
                className="tb-pill agent-active"
                onClick={() => setUpdateModalOpen(true)}
                title={
                  updateInfo.assetName
                    ? `Update Termind to v${updateInfo.latestVersion} (${updateInfo.assetName})`
                    : `Open release v${updateInfo.latestVersion}`
                }
              >
                <Download size={12} />
                <span>
                  {updateInfo.status === 'installing'
                    ? 'Installing...'
                    : updateInfo.status === 'downloading'
                      ? `${updateInfo.downloadPercent ?? 0}%`
                      : `Update v${updateInfo.latestVersion}`}
                </span>
              </button>
            )}

          {demoMode && (
            <button
              type="button"
              className="tb-pill"
              style={{
                borderColor: 'var(--warn)',
                background: 'var(--warn-dim)',
                color: 'var(--warn)',
              }}
              onClick={() => void handleExitDemo()}
              title={t.titlebar.exitDemoTitle}
            >
              <LogOut size={12} />
              <span>{t.titlebar.exitDemo}</span>
            </button>
          )}

          {activeSession && !activeSession.isDemo && activeSession.connectionMode !== 'sftp_only' && (
            <button
              type="button"
              className={`tb-pill ${activeSession.telemetryMode === 'agent' ? 'agent-active' : ''}`}
              onClick={() => setAgentModalOpen(true)}
              title={t.titlebar.telemetryTitle}
            >
              <Zap size={12} />
              <span>
                {activeSession.telemetryMode === 'agent'
                  ? t.titlebar.agent500ms
                  : t.titlebar.agentlessSsh}
              </span>
            </button>
          )}

          <button
            type="button"
            className="tb-pill"
            onClick={() => openQuickPopover('macros', true)}
            title={t.titlebar.macrosTitle}
          >
            <Zap size={12} color="var(--warn)" />
            <span>{t.titlebar.macros}</span>
          </button>

          <button
            type="button"
            className="tb-pill"
            onClick={() => openQuickPopover('secrets', true)}
            title={t.titlebar.vaultTitle}
          >
            <KeyRound size={12} color="var(--accent)" />
            <span>{t.titlebar.vault}</span>
          </button>

          <button
            type="button"
            className={`tb-pill ${logsOpen ? 'agent-active' : ''}`}
            style={
              unreadErrors > 0 && !logsOpen
                ? { borderColor: 'var(--crit)', background: 'var(--crit-dim)', color: 'var(--crit)' }
                : undefined
            }
            onClick={() => {
              setLogsOpen((v) => {
                if (!v) setUnreadErrors(0);
                return !v;
              });
            }}
            title={t.titlebar.logsTitle}
          >
            <ScrollText size={12} />
            <span>{t.titlebar.logs}</span>
            {unreadErrors > 0 && (
              <span className="badge badge-crit" style={{ padding: '0 5px', fontSize: 10 }}>
                {unreadErrors}
              </span>
            )}
          </button>

          <button
            type="button"
            className={`tb-pill ${aiOpen ? 'ai-active' : ''}`}
            onClick={() => setAiOpen((v) => !v)}
            title={t.titlebar.aiCopilotTitle}
          >
            <Sparkles size={12} />
            <span>{t.titlebar.aiCopilot}</span>
            {pendingApprovalsCount > 0 && (
              <span className="badge badge-warn" style={{ padding: '0 5px', fontSize: 10 }}>
                {pendingApprovalsCount}
              </span>
            )}
          </button>

          <button
            type="button"
            className="tb-pill"
            style={{ padding: '0 7px' }}
            onClick={() => {
              const idx = packs.findIndex((p) => p.code === locale);
              const next = packs[(idx + 1) % packs.length];
              setLocale(next.code);
            }}
            title={`${t.titlebar.switchLanguage} (${packs.map((p) => p.shortLabel).join(' / ')})`}
            aria-label={t.titlebar.switchLanguage}
          >
            <Globe size={12} color="var(--text-secondary)" />
            <span className="mono" style={{ fontSize: 10.5, fontWeight: 600 }}>
              {locale.toUpperCase()}
            </span>
          </button>

          <button
            type="button"
            className="icon-btn"
            onClick={() => setOnboardingOpen(true)}
            title={t.titlebar.appearanceTitle}
            aria-label={t.titlebar.appearanceTitle}
          >
            <Palette size={14} />
          </button>

          <button
            type="button"
            className="icon-btn"
            onClick={() => setAiSettingsOpen(true)}
            title={t.titlebar.aiSettingsTitle}
            aria-label={t.titlebar.aiSettingsTitle}
          >
            <Settings2 size={14} />
          </button>

          <div className="win-controls">
            <button
              type="button"
              className="win-btn"
              onClick={() => void window.termind.windowMinimize()}
              aria-label="Réduire"
            >
              <Minus size={14} />
            </button>
            <button
              type="button"
              className="win-btn"
              onClick={async () => {
                await window.termind.windowMaximize();
                setIsMaximized(await window.termind.windowIsMaximized());
              }}
              aria-label={isMaximized ? 'Restaurer' : 'Agrandir'}
            >
              {isMaximized ? <Square size={11} /> : <Maximize2 size={12} />}
            </button>
            <button
              type="button"
              className="win-btn close"
              onClick={() => void window.termind.windowClose()}
              aria-label="Fermer"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      </header>

      {/* Main 3-column Body */}
      <div className="app-body">
        <ServerSidebar
          profiles={visibleProfiles}
          sessions={sessions}
          activeSessionId={activeSessionId}
          activeMetrics={activeSnapshot}
          connectingProfileId={connectingProfileId}
          width={sidebarWidth}
          demoMode={demoMode}
          onExitDemo={() => void handleExitDemo()}
          onCollapsedChange={setSidebarCollapsed}
          onConnectProfile={(p, envId) => void handleConnectProfile(p, envId)}
          onSelectSession={(sid) => {
            setLogsOpen(false);
            setActiveSessionId(sid);
          }}
          onSplitSession={(sid) => void handleSplitWithSession(sid)}
          onNewProfile={() => {
            setEditingProfile(null);
            setProfileModalTab('connection');
            setProfileModalDefaultSshConfig(false);
            setProfileModalOpen(true);
          }}
          onOpenSshConfig={() => setSshConfigModalOpen(true)}
          onEditProfile={(p, initialTab = 'connection') => {
            setEditingProfile(p);
            setProfileModalTab(initialTab);
            setProfileModalDefaultSshConfig(p.source === 'ssh_config');
            setProfileModalOpen(true);
          }}
          onDeleteProfile={(p) => setDeleteProfileTarget(p)}
        />

        {!sidebarCollapsed && (
          <ResizeHandle
            direction="left"
            ariaLabel="Redimensionner la barre des serveurs"
            onDelta={(dx) => setSidebarWidth((w) => Math.max(180, Math.min(460, w + dx)))}
            onReset={() => setSidebarWidth(248)}
          />
        )}

        {/* Central Server Cockpit */}
        <main className="workspace-main" style={{ position: 'relative' }}>
          {logsOpen && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                zIndex: 30,
                background: 'var(--bg-canvas)',
                display: 'flex',
                flexDirection: 'column',
              }}
            >
              <LogsViewer
                logs={logs}
                activeSessionId={activeSessionId}
                initialSelectedLogId={selectedLogId}
                onClear={() => {
                  void window.termind.clearLogs();
                  setLogs([]);
                  setSelectedLogId(null);
                  setUnreadErrors(0);
                }}
                onClose={() => setLogsOpen(false)}
                onNotify={notify}
              />
            </div>
          )}

          {!activeSession || !activeUi ? (
            <div className="welcome-screen">
              <div className="welcome-card">
                <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                  <img
                    src="./icon.svg"
                    alt="Logo Termind"
                    width={46}
                    height={46}
                    style={{ display: 'block', borderRadius: 11 }}
                  />
                  <div>
                    <h1 style={{ margin: 0, fontSize: 20 }}>{t.welcome.title}</h1>
                    <p style={{ margin: '2px 0 0', color: 'var(--text-secondary)', fontSize: 13 }}>
                      {t.welcome.subtitle}
                    </p>
                  </div>
                </div>

                <div className="feature-grid">
                  <div className="feature-tile">
                    <TerminalIcon size={17} color="var(--accent)" style={{ flexShrink: 0, marginTop: 2 }} />
                    <div>
                      <strong style={{ fontSize: 12.5 }}>{t.welcome.featTerminalTitle}</strong>
                      <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                        {t.welcome.featTerminalDesc}
                      </div>
                    </div>
                  </div>
                  <div className="feature-tile">
                    <Gauge size={17} color="var(--ok)" style={{ flexShrink: 0, marginTop: 2 }} />
                    <div>
                      <strong style={{ fontSize: 12.5 }}>{t.welcome.featMonitorTitle}</strong>
                      <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                        {t.welcome.featMonitorDesc}
                      </div>
                    </div>
                  </div>
                  <div className="feature-tile">
                    <HardDrive size={17} color="var(--warn)" style={{ flexShrink: 0, marginTop: 2 }} />
                    <div>
                      <strong style={{ fontSize: 12.5 }}>{t.welcome.featAdminTitle}</strong>
                      <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                        {t.welcome.featAdminDesc}
                      </div>
                    </div>
                  </div>
                  <div className="feature-tile">
                    <Bot size={17} color="var(--ai-accent)" style={{ flexShrink: 0, marginTop: 2 }} />
                    <div>
                      <strong style={{ fontSize: 12.5 }}>{t.welcome.featAiTitle}</strong>
                      <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                        {t.welcome.featAiDesc}
                      </div>
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', paddingTop: 4 }}>
                  {demoMode ? (
                    <>
                      {demoProfile && (
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={connectingProfileId !== null}
                          onClick={() => void handleConnectProfile(demoProfile)}
                        >
                          <Sparkles size={14} /> {t.welcome.btnDemo}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn"
                        onClick={() => void handleExitDemo()}
                      >
                        <LogOut size={14} /> {t.titlebar.exitDemo}
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => {
                          setEditingProfile(null);
                          setProfileModalOpen(true);
                        }}
                      >
                        <Server size={14} /> {t.welcome.btnAddSsh}
                      </button>
                      <button
                        type="button"
                        className="btn"
                        onClick={() => setAiSettingsOpen(true)}
                      >
                        <Settings2 size={14} /> {t.welcome.btnConfigAi}
                      </button>
                    </>
                  )}
                </div>
                {demoMode && (
                  <p style={{ margin: 0, fontSize: 11.5, color: 'var(--warn)' }}>
                    {t.welcome.demoLockedHint}
                  </p>
                )}
              </div>
            </div>
          ) : (
            <>
              {/* Workspace View Bar */}
              <div className="workspace-bar">
                {activeSession.connectionMode === 'sftp_only' ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minInlineSize: 0 }}>
                    <span className="nav-pill active" style={{ cursor: 'default' }}>
                      <HardDrive size={14} />
                      <span>Stockage SFTP</span>
                    </span>
                    <span className="mono trunc" style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                      {activeSession.username}@{activeSession.host}
                    </span>
                  </div>
                ) : (
                  <nav className="nav-pills" aria-label="Vues du serveur actif">
                    {(
                      [
                        ['terminal', t.nav.terminal, TerminalIcon],
                        ['dashboard', t.nav.dashboard, Gauge],
                        ['processes', t.nav.processes, Cpu],
                        ['services', t.nav.services, ListChecks],
                        ['docker', t.nav.docker, Box],
                        ['security', t.nav.security, ShieldCheck],
                      ] as const
                    ).map(([key, label, Icon]) => (
                      <button
                        key={key}
                        type="button"
                        className={`nav-pill ${activeUi.activeView === key ? 'active' : ''}`}
                        onClick={() =>
                          updateSessionState(activeSession.sessionId, (cur) => ({
                            ...cur,
                            activeView: key,
                          }))
                        }
                      >
                        <Icon size={14} />
                        <span>{label}</span>
                      </button>
                    ))}
                  </nav>
                )}

                {activeSnapshot && (
                  <div className="live-strip" aria-label="Métriques en direct">
                    <span className="live-metric">
                      <Cpu size={12} color="var(--accent)" />
                      <span>CPU</span>
                      <strong className="mono" style={{ color: 'var(--text-primary)' }}>
                        {activeSnapshot.cpu.totalPercent.toFixed(0)}%
                      </strong>
                    </span>
                    <span className="live-metric">
                      <Activity size={12} color="#818cf8" />
                      <span>RAM</span>
                      <strong className="mono" style={{ color: 'var(--text-primary)' }}>
                        {activeSnapshot.memory.usedPercent.toFixed(0)}%
                      </strong>
                    </span>
                    <span className="live-metric mono" style={{ fontSize: 11 }}>
                      <span style={{ color: '#22d3ee' }}>
                        ↓{formatRate(activeSnapshot.network.reduce((s, n) => s + n.rxBytesPerSec, 0))}
                      </span>
                      <span style={{ color: '#c084fc' }}>
                        ↑{formatRate(activeSnapshot.network.reduce((s, n) => s + n.txBytesPerSec, 0))}
                      </span>
                    </span>
                  </div>
                )}
              </div>

              {/* Workspace Stage: keep all TerminalPanes mounted in one unified split stage so PTYs persist even when split across 2 distinct servers! */}
              <div className="workspace-content">
                {(() => {
                  const showTerminalCockpit = activeUi.activeView === 'terminal';
                  const validRightSplit =
                    splitPane &&
                    !(
                      splitPane.sessionId === activeSession.sessionId &&
                      splitPane.terminalId === activeUi.activeTabId
                    ) &&
                    Boolean(
                      sessionStateMap[splitPane.sessionId]?.tabs.some(
                        (t) => t.kind === 'terminal' && t.id === splitPane.terminalId
                      )
                    )
                      ? splitPane
                      : null;

                  const allTerminalChoices = sessions.flatMap((s) =>
                    (sessionStateMap[s.sessionId]?.tabs ?? [])
                      .filter((t): t is TerminalTabItem => t.kind === 'terminal')
                      .map((t) => ({
                        sessionId: s.sessionId,
                        terminalId: t.id,
                        serverName: s.environmentName
                          ? `${s.profileName} · ${s.environmentName}`
                          : s.profileName,
                        color: s.color,
                        title: t.title,
                      }))
                  );

                  const activeTabObj = activeUi.tabs.find((t) => t.id === activeUi.activeTabId) ?? null;
                  const isSftpOnlySession = activeSession.connectionMode === 'sftp_only';
                  const hasOpenEditor = isSftpOnlySession && activeUi.tabs.some((t) => t.kind === 'editor');

                  return (
                    <div
                      className="cockpit-split"
                      style={{ display: showTerminalCockpit ? 'flex' : 'none' }}
                    >
                      {(activeUi.sftpVisible || isSftpOnlySession) && (
                        <>
                          <SftpExplorer
                            key={activeSession.sessionId}
                            sessionId={activeSession.sessionId}
                            terminalCwd={activeUi.terminalCwd}
                            syncEnabled={isSftpOnlySession ? false : activeUi.sftpSync}
                            width={isSftpOnlySession && !hasOpenEditor ? undefined : sftpWidth}
                            sftpOnly={isSftpOnlySession}
                            fullWidth={isSftpOnlySession && !hasOpenEditor}
                            onToggleSync={() =>
                              updateSessionState(activeSession.sessionId, (cur) => ({
                                ...cur,
                                sftpSync: !cur.sftpSync,
                              }))
                            }
                            onOpenFile={(entry) =>
                              void handleOpenRemoteFile(activeSession.sessionId, entry)
                            }
                            onSyncTerminalToDir={(dir) =>
                              handleSyncTerminalToDir(activeSession.sessionId, dir)
                            }
                            onNotify={notify}
                          />
                          {(!isSftpOnlySession || hasOpenEditor) && (
                            <ResizeHandle
                              direction="left"
                              ariaLabel="Redimensionner l'explorateur SFTP"
                              onDelta={(dx) =>
                                setSftpWidth((w) => Math.max(190, Math.min(580, w + dx)))
                              }
                              onReset={() => setSftpWidth(310)}
                            />
                          )}
                        </>
                      )}

                      <div
                        className="terminal-deck"
                        style={isSftpOnlySession && !hasOpenEditor ? { display: 'none' } : undefined}
                      >
                        <div className="subtab-bar">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5, minInlineSize: 0, flex: 1 }}>
                            {!isSftpOnlySession && (
                              <button
                                type="button"
                                className={`icon-btn ${activeUi.sftpVisible ? 'active' : ''}`}
                                title={activeUi.sftpVisible ? 'Masquer l’explorateur SFTP' : 'Afficher l’explorateur SFTP'}
                                onClick={() =>
                                  updateSessionState(activeSession.sessionId, (cur) => ({
                                    ...cur,
                                    sftpVisible: !cur.sftpVisible,
                                  }))
                                }
                              >
                                {activeUi.sftpVisible ? <PanelLeft size={14} /> : <FolderTree size={14} />}
                              </button>
                            )}

                            <div className="subtabs">
                              {activeUi.tabs.map((tab) => {
                                const isTabAct = activeUi.activeTabId === tab.id;
                                return (
                                  <div
                                    key={tab.id}
                                    className={`subtab ${isTabAct ? 'active' : ''}`}
                                    role="button"
                                    tabIndex={0}
                                    onClick={() =>
                                      updateSessionState(activeSession.sessionId, (cur) => ({
                                        ...cur,
                                        activeTabId: tab.id,
                                      }))
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' || e.key === ' ') {
                                        updateSessionState(activeSession.sessionId, (cur) => ({
                                          ...cur,
                                          activeTabId: tab.id,
                                        }));
                                      }
                                    }}
                                  >
                                    {tab.kind === 'terminal' ? (
                                      <TerminalIcon size={12} color="var(--accent)" />
                                    ) : (
                                      <FileCode2 size={12} color="#fbbf24" />
                                    )}
                                    <span className="trunc">{tab.title}</span>
                                    {tab.kind === 'editor' && tab.dirty && (
                                      <span className="dirty-dot" title="Modifications non enregistrées" />
                                    )}
                                    <button
                                      type="button"
                                      className="session-tab-close"
                                      aria-label={`Fermer ${tab.title}`}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleCloseDeckTab(activeSession.sessionId, tab);
                                      }}
                                    >
                                      <X size={11} />
                                    </button>
                                  </div>
                                );
                              })}
                            </div>

                            {!isSftpOnlySession && (
                              <>
                                <button
                                  type="button"
                                  className="icon-btn"
                                  title="Ouvrir un nouvel onglet terminal SSH"
                                  onClick={() => void handleNewTerminalTab(activeSession.sessionId)}
                                >
                                  <Plus size={14} />
                                </button>

                                {(() => {
                                  const prof = profiles.find((p) => p.id === activeSession.profileId);
                                  const envs = prof?.environments ?? [];
                                  if (envs.length === 0) return null;
                                  return (
                                    <select
                                      className="input-box"
                                      style={{
                                        width: 'auto',
                                        maxWidth: 155,
                                        height: 24,
                                        fontSize: 11,
                                        padding: '0 6px',
                                      }}
                                      aria-label="Ouvrir un onglet terminal dans un environnement"
                                      value=""
                                      onChange={(e) => {
                                        const picked = envs.find((en) => en.id === e.target.value);
                                        if (!picked) return;
                                        const initCmd = buildEnvironmentInitScript(picked);
                                        void handleNewTerminalTab(
                                          activeSession.sessionId,
                                          initCmd,
                                          picked.name
                                        );
                                      }}
                                    >
                                      <option value="">+ Env...</option>
                                      {envs.map((en) => (
                                        <option key={en.id} value={en.id}>
                                          {en.name}
                                        </option>
                                      ))}
                                    </select>
                                  );
                                })()}
                              </>
                            )}
                          </div>

                          {!isSftpOnlySession && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                              <button
                                type="button"
                                className={`btn btn-sm ${validRightSplit ? 'btn-primary' : ''}`}
                                style={{ height: 24, padding: '0 8px', fontSize: 11 }}
                                onClick={() => void handleToggleSplit()}
                                title={t.terminal.splitTitle}
                              >
                                <Columns2 size={12} /> {validRightSplit ? t.terminal.splitActive : t.terminal.split}
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm"
                                style={{ height: 24, padding: '0 7px', fontSize: 11 }}
                                onClick={() => openQuickPopover('macros', true)}
                                title={t.titlebar.macrosTitle}
                              >
                                <Zap size={11} color="var(--warn)" /> {t.terminal.macros}
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm"
                                style={{ height: 24, padding: '0 7px', fontSize: 11 }}
                                onClick={() => openQuickPopover('secrets', true)}
                                title={t.titlebar.vaultTitle}
                              >
                                <KeyRound size={11} color="var(--accent)" /> {t.terminal.vault}
                              </button>
                              <button
                                type="button"
                                className="icon-btn"
                                style={{ width: 24, height: 24 }}
                                title="Configurer les environnements de ce serveur"
                                onClick={() => {
                                  const prof = profiles.find((p) => p.id === activeSession.profileId);
                                  if (prof) {
                                    setEditingProfile(prof);
                                    setProfileModalTab('environments');
                                    setProfileModalOpen(true);
                                  }
                                }}
                              >
                                <Layers size={13} />
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Unified Cross-Server Split Stage */}
                        <div ref={splitStageRef} className="terminal-split-stage">
                          {activeUi.tabs.length === 0 && (
                            <div
                              className="split-pane-shell"
                              style={{
                                order: 1,
                                flex: validRightSplit ? `0 0 calc(${splitRatio}% - 3px)` : '1 1 100%',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: 10,
                                color: 'var(--text-muted)',
                              }}
                            >
                              <span>Aucun terminal ouvert</span>
                              <button
                                type="button"
                                className="btn btn-primary"
                                onClick={() => void handleNewTerminalTab(activeSession.sessionId)}
                              >
                                <Plus size={14} /> Nouvel onglet terminal
                              </button>
                            </div>
                          )}

                          {/* Render ALL open TerminalPanes across ALL connected sessions in one flat stable list */}
                          {sessions.flatMap((sess) => {
                            const st = sessionStateMap[sess.sessionId];
                            if (!st) return [];
                            return st.tabs
                              .filter((t): t is TerminalTabItem => t.kind === 'terminal')
                              .map((tab) => {
                                const isLeft =
                                  showTerminalCockpit &&
                                  sess.sessionId === activeSession.sessionId &&
                                  activeUi.activeTabId === tab.id;
                                const isRight =
                                  showTerminalCockpit &&
                                  validRightSplit !== null &&
                                  validRightSplit.sessionId === sess.sessionId &&
                                  validRightSplit.terminalId === tab.id;
                                const isVisible = isLeft || isRight;

                                const shellStyle: React.CSSProperties = !isVisible
                                  ? { display: 'none' }
                                  : isLeft
                                    ? {
                                        order: 1,
                                        flex: validRightSplit
                                          ? `0 0 calc(${splitRatio}% - 3px)`
                                          : '1 1 100%',
                                      }
                                    : {
                                        order: 3,
                                        flex: '1 1 0%',
                                        borderLeft: '1px solid var(--border)',
                                      };

                                return (
                                  <div
                                    key={`term:${sess.sessionId}:${tab.id}`}
                                    className="split-pane-shell"
                                    style={shellStyle}
                                  >
                                    {isLeft && validRightSplit && (
                                      <div className="split-pane-header">
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minInlineSize: 0 }}>
                                          <span
                                            className="session-tab-dot"
                                            style={{ background: sess.color }}
                                          />
                                          <span className="trunc" style={{ fontWeight: 600 }}>
                                            {sess.environmentName
                                              ? `${sess.profileName} · ${sess.environmentName}`
                                              : sess.profileName}
                                          </span>
                                          <span className="mono" style={{ color: 'var(--text-muted)', fontSize: 10.5 }}>
                                            ({tab.title})
                                          </span>
                                        </div>
                                        <span className="badge badge-info" style={{ fontSize: 10 }}>
                                          Gauche
                                        </span>
                                      </div>
                                    )}

                                    {isRight && (
                                      <div className="split-pane-header">
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minInlineSize: 0, flex: 1 }}>
                                          <span
                                            className="session-tab-dot"
                                            style={{ background: sess.color }}
                                          />
                                          <select
                                            className="input-box"
                                            style={{
                                              height: 22,
                                              fontSize: 11,
                                              padding: '0 6px',
                                              maxWidth: 260,
                                            }}
                                            aria-label="Choisir le serveur et le terminal du volet droit"
                                            value={`${sess.sessionId}::${tab.id}`}
                                            onChange={async (e) => {
                                              const val = e.target.value;
                                              if (val.startsWith('NEW::')) {
                                                const targetSid = val.slice(5);
                                                const opened = await window.termind.openTerminal(
                                                  targetSid,
                                                  90,
                                                  30
                                                );
                                                const tCount =
                                                  (sessionStateMap[targetSid]?.tabs.filter(
                                                    (x) => x.kind === 'terminal'
                                                  ).length ?? 0) + 1;
                                                updateSessionState(targetSid, (cur) => ({
                                                  ...cur,
                                                  tabs: [
                                                    ...cur.tabs,
                                                    {
                                                      kind: 'terminal',
                                                      id: opened.terminalId,
                                                      title: `bash #${tCount}`,
                                                    },
                                                  ],
                                                }));
                                                setSplitPane({
                                                  sessionId: targetSid,
                                                  terminalId: opened.terminalId,
                                                });
                                              } else {
                                                const [sid, tid] = val.split('::');
                                                if (sid && tid) {
                                                  setSplitPane({ sessionId: sid, terminalId: tid });
                                                }
                                              }
                                            }}
                                          >
                                            <optgroup label="Terminaux ouverts (tous serveurs)">
                                              {allTerminalChoices.map((ch) => (
                                                <option
                                                  key={`${ch.sessionId}::${ch.terminalId}`}
                                                  value={`${ch.sessionId}::${ch.terminalId}`}
                                                  disabled={
                                                    ch.sessionId === activeSession.sessionId &&
                                                    ch.terminalId === activeUi.activeTabId
                                                  }
                                                >
                                                  {ch.serverName} — {ch.title}
                                                </option>
                                              ))}
                                            </optgroup>
                                            <optgroup label="+ Nouveau terminal sur...">
                                              {sessions.map((s) => (
                                                <option key={`NEW::${s.sessionId}`} value={`NEW::${s.sessionId}`}>
                                                  + Nouveau terminal ({s.profileName})
                                                </option>
                                              ))}
                                            </optgroup>
                                          </select>
                                        </div>

                                        <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
                                          <button
                                            type="button"
                                            className="icon-btn"
                                            style={{ width: 22, height: 22 }}
                                            title="Permuter gauche / droite"
                                            onClick={handleSwapSplit}
                                          >
                                            <ArrowLeftRight size={12} />
                                          </button>
                                          <button
                                            type="button"
                                            className="icon-btn"
                                            style={{ width: 22, height: 22 }}
                                            title="Fermer la vue split"
                                            onClick={() => setSplitPane(null)}
                                          >
                                            <X size={12} />
                                          </button>
                                        </div>
                                      </div>
                                    )}

                                    <div className="split-pane-body">
                                      <TerminalPane
                                        sessionId={sess.sessionId}
                                        terminalId={tab.id}
                                        visible={isVisible}
                                        fontSize={st.fontSize}
                                      />
                                    </div>
                                  </div>
                                );
                              });
                          })}

                          {/* Render active Editor tab on the left pane (can even be paired with a split terminal on the right!) */}
                          {showTerminalCockpit && activeTabObj?.kind === 'editor' && (
                            <div
                              key={`editor:${activeSession.sessionId}:${activeTabObj.id}`}
                              className="split-pane-shell"
                              style={{
                                order: 1,
                                flex: validRightSplit
                                  ? `0 0 calc(${splitRatio}% - 3px)`
                                  : '1 1 100%',
                              }}
                            >
                              <FileEditor
                                sessionId={activeSession.sessionId}
                                filePath={activeTabObj.filePath}
                                initialContent={activeTabObj.initialContent}
                                onDirtyChange={(dirty) =>
                                  updateSessionState(activeSession.sessionId, (cur) => ({
                                    ...cur,
                                    tabs: cur.tabs.map((t) =>
                                      t.id === activeTabObj.id && t.kind === 'editor'
                                        ? { ...t, dirty }
                                        : t
                                    ),
                                  }))
                                }
                                onNotify={notify}
                              />
                            </div>
                          )}

                          {/* Draggable Split Resizer */}
                          {showTerminalCockpit && validRightSplit && (
                            <ResizeHandle
                              direction="left"
                              style={{ order: 2 }}
                              ariaLabel="Redimensionner les deux terminaux côte à côte"
                              onDelta={(dx) => {
                                const totalW = splitStageRef.current?.clientWidth || 800;
                                const deltaPct = (dx / Math.max(200, totalW)) * 100;
                                setSplitRatio((r) => Math.max(22, Math.min(78, r + deltaPct)));
                              }}
                              onReset={() => setSplitRatio(50)}
                            />
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {activeUi.activeView === 'dashboard' && (
                  <SystemDashboard
                    snapshot={activeSnapshot}
                    history={activeUi.metricsHistory}
                    onOpenAgentModal={() => setAgentModalOpen(true)}
                  />
                )}

                {activeUi.activeView === 'processes' && (
                  <ProcessesView sessionId={activeSession.sessionId} onNotify={notify} />
                )}

                {activeUi.activeView === 'services' && (
                  <ServicesView sessionId={activeSession.sessionId} onNotify={notify} />
                )}

                {activeUi.activeView === 'docker' && (
                  <DockerView
                    sessionId={activeSession.sessionId}
                    onExecInTerminal={(cmd, label) =>
                      void handleNewTerminalTab(activeSession.sessionId, cmd, label)
                    }
                    onNotify={notify}
                  />
                )}

                {activeUi.activeView === 'security' && (
                  <SecurityView
                    sessionId={activeSession.sessionId}
                    serverName={activeSession.profileName}
                    onAskAi={(prompt) => {
                      setAiOpen(true);
                      void handleSendAiPrompt(prompt);
                    }}
                    onNotify={notify}
                  />
                )}
              </div>
            </>
          )}
        </main>

        {/* Right Dockable & Resizable AI Copilot Panel (hidden on SFTP-only storage) */}
        {aiOpen && activeSession && activeUi && activeSession.connectionMode !== 'sftp_only' && (
          <>
            <ResizeHandle
              direction="right"
              ariaLabel="Redimensionner le panneau Copilote IA"
              onDelta={(dx) => setAiWidth((w) => Math.max(280, Math.min(820, w + dx)))}
              onReset={() => setAiWidth(390)}
            />
            <AiCopilotPanel
              sessionId={activeSession.sessionId}
              serverName={activeSession.profileName}
              currentCwd={activeUi.terminalCwd}
              config={aiConfig}
              width={aiWidth}
              conversations={activeAiConversations}
            activeConversationId={activeConversationId}
            runningConversationIds={aiActiveRunByConv}
            messages={activeAiMessages}
            activeRunId={activeAiRunId}
            onSelectConversation={(id) => void handleSelectAiConversation(id)}
            onCreateConversation={() => void handleCreateAiConversation()}
            onRenameConversation={(id, title) => void handleRenameAiConversation(id, title)}
            onDeleteConversation={(id) => void handleDeleteAiConversation(id)}
            onChangeAutonomy={(mode) => void handleChangeAutonomy(mode)}
            onOpenSettings={() => setAiSettingsOpen(true)}
            onSendPrompt={(prompt) => void handleSendAiPrompt(prompt)}
            onRetry={() => void handleRetryAi()}
            onContinueMaxSteps={(extraSteps) => void handleContinueAi(extraSteps)}
            onAbortRun={(runId) => void window.termind.aiAbort(runId)}
            onKillTool={(runId, toolCallId) => void window.termind.aiKillTool(runId, toolCallId)}
            onResolveApproval={(runId, toolCallId, approved, editedCommand, options) => {
              void window.termind.aiResolveApproval(runId, toolCallId, approved, editedCommand, options);
            }}
            onClearHistory={async () => {
              if (!activeConversationId) return;
              const cleared = await window.termind.aiClearConversation(activeConversationId);
              setAiMessagesByConv((prev) => ({ ...prev, [activeConversationId]: [] }));
              setAiActiveRunByConv((prev) => ({ ...prev, [activeConversationId]: null }));
              if (cleared) {
                setAiConversationsByProfile((prev) => ({
                  ...prev,
                  [cleared.profileId]: (prev[cleared.profileId] ?? []).map((c) =>
                    c.id === cleared.id ? cleared : c
                  ),
                }));
              }
            }}
            onOpenLogs={() => {
              const latestError = [...logs].reverse().find((l) => l.level === 'error');
              openLogsAt(latestError?.id ?? null);
            }}
            onInsertInTerminal={(cmd) => {
              const st = sessionStateMap[activeSession.sessionId];
              const targetTerm =
                st?.tabs.find((t) => t.kind === 'terminal' && t.id === st.activeTabId) ||
                st?.tabs.find((t) => t.kind === 'terminal');
              if (targetTerm) {
                setLogsOpen(false);
                updateSessionState(activeSession.sessionId, (cur) => ({
                  ...cur,
                  activeView: 'terminal',
                  activeTabId: targetTerm.id,
                }));
                void window.termind.writeTerminal(activeSession.sessionId, targetTerm.id, cmd);
                notify('Commande insérée dans le terminal (appuyez sur Entrée pour exécuter).', 'info');
              }
            }}
            onClose={() => setAiOpen(false)}
          />
          </>
        )}
      </div>

      <QuickActionPopover
        open={quickPopoverOpen}
        mode={quickPopoverMode}
        anchorPos={quickPopoverPos}
        macros={macros}
        secrets={terminalSecrets}
        profiles={profiles}
        activeProfileId={activeSession?.profileId ?? null}
        hasActiveSession={activeSession !== null}
        onModeChange={setQuickPopoverMode}
        onClose={() => setQuickPopoverOpen(false)}
        onRunMacro={(m, forceInsert) => handleRunMacro(m, forceInsert)}
        onInjectSecret={(s) => void handleInjectSecret(s)}
        onCopySecret={(s) => void handleCopySecret(s)}
        onCreateMacro={() => {
          setEditingMacro(null);
          setMacroModalOpen(true);
        }}
        onCreateSecret={() => {
          setEditingSecret(null);
          setSecretModalOpen(true);
        }}
        onOpenManager={(tab) => {
          setMacroDrawerTab(tab);
          setMacroDrawerOpen(true);
        }}
      />

      <OnboardingModal
        open={onboardingOpen}
        isFirstLaunch={isFirstLaunch}
        currentDemoMode={demoMode}
        updateInfo={updateInfo}
        onCheckUpdates={() => void window.termind.checkForUpdates()}
        onInstallUpdate={() => {
          setOnboardingOpen(false);
          setUpdateModalOpen(true);
        }}
        onComplete={(useDemo) => void handleCompleteOnboarding(useDemo)}
        onClose={() => setOnboardingOpen(false)}
      />

      <UpdateModal
        open={updateModalOpen}
        updateInfo={updateInfo}
        onStartInstall={() => void window.termind.downloadAndInstallUpdate()}
        onOpenManual={() => void window.termind.openUpdateInstallerManual()}
        onCheckAgain={() => void window.termind.checkForUpdates()}
        onClose={() => setUpdateModalOpen(false)}
      />

      {/* Native <dialog> Modals */}
      <ProfileModal
        open={profileModalOpen}
        editing={editingProfile}
        initialTab={profileModalTab}
        defaultSaveToSshConfig={profileModalDefaultSshConfig}
        onClose={() => setProfileModalOpen(false)}
        onSaved={(saved) => {
          void window.termind.listProfiles().then(setProfiles);
          notify(
            saved.source === 'ssh_config'
              ? `Enregistré dans ~/.ssh/config : ${saved.name} (Host ${saved.sshHostAlias})`
              : `Profil enregistré : ${saved.name}`,
            'ok'
          );
        }}
      />

      <SshConfigModal
        open={sshConfigModalOpen}
        onClose={() => setSshConfigModalOpen(false)}
        onSyncedProfiles={setProfiles}
        onAddHostInSshConfig={() => {
          setEditingProfile(null);
          setProfileModalTab('connection');
          setProfileModalDefaultSshConfig(true);
          setProfileModalOpen(true);
        }}
        onEditHostAlias={(alias) => {
          const found = profiles.find((p) => p.source === 'ssh_config' && p.sshHostAlias === alias);
          if (found) {
            setEditingProfile(found);
            setProfileModalTab('connection');
            setProfileModalDefaultSshConfig(true);
            setProfileModalOpen(true);
          }
        }}
        onNotify={notify}
      />

      <MacroDrawer
        open={macroDrawerOpen}
        initialTab={macroDrawerTab}
        macros={macros}
        secrets={terminalSecrets}
        profiles={profiles}
        activeProfileId={activeSession?.profileId ?? null}
        hasActiveSession={activeSession !== null}
        onClose={() => setMacroDrawerOpen(false)}
        onRunMacro={(m, forceInsert) => handleRunMacro(m, forceInsert)}
        onCreateMacro={() => {
          setMacroDrawerOpen(false);
          setEditingMacro(null);
          setMacroModalOpen(true);
        }}
        onEditMacro={(m) => {
          setMacroDrawerOpen(false);
          setEditingMacro(m);
          setMacroModalOpen(true);
        }}
        onDeleteMacro={(m) => setDeleteMacroTarget(m)}
        onInjectSecret={(s) => void handleInjectSecret(s)}
        onCopySecret={(s) => void handleCopySecret(s)}
        onCreateSecret={() => {
          setMacroDrawerOpen(false);
          setEditingSecret(null);
          setSecretModalOpen(true);
        }}
        onEditSecret={(s) => {
          setMacroDrawerOpen(false);
          setEditingSecret(s);
          setSecretModalOpen(true);
        }}
        onDeleteSecret={(s) => setDeleteSecretTarget(s)}
      />

      <SecretModal
        open={secretModalOpen}
        editing={editingSecret}
        profiles={profiles}
        existingSecrets={terminalSecrets}
        existingMacros={macros}
        defaultProfileId={activeSession?.profileId}
        onClose={() => setSecretModalOpen(false)}
        onSaved={(saved) => {
          setTerminalSecrets((prev) => {
            const exists = prev.some((s) => s.id === saved.id);
            return exists ? prev.map((s) => (s.id === saved.id ? saved : s)) : [...prev, saved];
          });
          notify(`Mot de passe enregistré dans le coffre : ${saved.name}`, 'ok');
        }}
      />

      <ConfirmDialog
        open={deleteSecretTarget !== null}
        danger
        title={t.dialogs.deleteSecretTitle}
        message={
          deleteSecretTarget
            ? fmt(t.dialogs.deleteSecretMsg, { name: deleteSecretTarget.name })
            : ''
        }
        confirmLabel={t.common.delete}
        onConfirm={async () => {
          if (!deleteSecretTarget) return;
          await window.termind.deleteTerminalSecret(deleteSecretTarget.id);
          setTerminalSecrets((prev) => prev.filter((s) => s.id !== deleteSecretTarget.id));
          notify(`${t.dialogs.deleteSecretTitle}: ${deleteSecretTarget.name}`, 'info');
          setDeleteSecretTarget(null);
        }}
        onCancel={() => setDeleteSecretTarget(null)}
      />

      <MacroModal
        open={macroModalOpen}
        editing={editingMacro}
        profiles={profiles}
        existingMacros={macros}
        defaultProfileId={activeSession?.profileId}
        onClose={() => setMacroModalOpen(false)}
        onSaved={(saved) => {
          setMacros((prev) => {
            const exists = prev.some((m) => m.id === saved.id);
            return exists ? prev.map((m) => (m.id === saved.id ? saved : m)) : [...prev, saved];
          });
          notify(`Macro enregistrée : ${saved.name}`, 'ok');
        }}
      />

      <ConfirmDialog
        open={deleteMacroTarget !== null}
        danger
        title="Supprimer la macro"
        message={
          deleteMacroTarget
            ? `Supprimer définitivement la macro "${deleteMacroTarget.name}" ?`
            : ''
        }
        confirmLabel="Supprimer"
        onConfirm={async () => {
          if (!deleteMacroTarget) return;
          await window.termind.deleteMacro(deleteMacroTarget.id);
          setMacros((prev) => prev.filter((m) => m.id !== deleteMacroTarget.id));
          notify(`Macro supprimée : ${deleteMacroTarget.name}`, 'info');
          setDeleteMacroTarget(null);
        }}
        onCancel={() => setDeleteMacroTarget(null)}
      />

      <AgentModal
        open={agentModalOpen}
        sessionId={activeSessionId}
        serverName={activeSession?.profileName || ''}
        onClose={() => setAgentModalOpen(false)}
        onStatusUpdated={(st) => {
          if (activeSessionId) {
            setSessions((prev) =>
              prev.map((s) =>
                s.sessionId === activeSessionId ? { ...s, telemetryMode: st.activeMode } : s
              )
            );
          }
        }}
      />

      <AiSettingsModal
        open={aiSettingsOpen}
        config={aiConfig}
        onClose={() => setAiSettingsOpen(false)}
        onSaved={(cfg) => {
          setAiConfig(cfg);
          notify(`Moteur IA configuré : ${cfg.provider} (${cfg.model})`, 'ok');
        }}
      />

      <ConfirmDialog
        open={deleteProfileTarget !== null}
        danger
        title={
          deleteProfileTarget?.source === 'ssh_config'
            ? 'Retirer de ~/.ssh/config'
            : 'Supprimer le profil serveur'
        }
        message={
          deleteProfileTarget
            ? deleteProfileTarget.source === 'ssh_config'
              ? `Supprimer le bloc "Host ${deleteProfileTarget.sshHostAlias}" (${deleteProfileTarget.name}) de votre fichier ~/.ssh/config ? (Une sauvegarde ~/.ssh/config.termind.bak est conservée.)`
              : `Supprimer définitivement le profil "${deleteProfileTarget.name}" (${deleteProfileTarget.host}) et ses identifiants enregistrés ?`
            : ''
        }
        confirmLabel="Supprimer"
        onConfirm={() => void handleDeleteProfileConfirm()}
        onCancel={() => setDeleteProfileTarget(null)}
      />

      {/* Toast Notifications */}
      <div className="toast-stack" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.tone}`} style={{ justifyContent: 'space-between' }}>
            <span style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{t.message}</span>
            {t.tone === 'error' && (
              <button
                type="button"
                className="btn btn-sm"
                style={{ flexShrink: 0 }}
                onClick={() => {
                  const latestErr = [...logs].reverse().find((l) => l.level === 'error');
                  openLogsAt(latestErr?.id ?? null);
                }}
              >
                Logs
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
