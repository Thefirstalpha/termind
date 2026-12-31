import crypto from 'node:crypto';
import type { BrowserWindow } from 'electron';
import {
  classifyAiTool,
  requiresUserApproval,
} from '../../shared/safety';
import type {
  AiConfig,
  AiConversationDetail,
  AiConversationSummary,
  AiMessage,
  AiModelHistoryItem,
  AiRunEvent,
  AiToolCallRecord,
  CommandRiskLevel,
} from '../../shared/types';
import type { StoredAiConversation, TermindStore } from '../storage/store';
import type { SessionManager } from '../session/SessionManager';
import { AuditLogger, extractErrorDetail } from '../logging/AuditLogger';

class ProviderHttpError extends Error {
  public readonly statusCode: number;
  public readonly rawResponse: string;
  public readonly endpoint: string;

  constructor(provider: string, statusCode: number, rawResponse: string, endpoint: string) {
    super(`${provider} HTTP ${statusCode}: ${rawResponse}`);
    this.name = 'ProviderHttpError';
    this.statusCode = statusCode;
    this.rawResponse = rawResponse;
    this.endpoint = endpoint;
  }
}

interface ToolSchema {
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, { type: string; description: string; enum?: string[] }>;
    required?: string[];
  };
}

interface ModelTurnResult {
  text: string;
  thoughtText?: string;
  toolCalls: Array<{
    id: string;
    name: string;
    args: Record<string, unknown>;
  }>;
  rawGeminiParts?: unknown[];
}

type InternalHistoryItem = AiModelHistoryItem;

interface PendingApproval {
  riskLevel: CommandRiskLevel;
  resolve: (decision: {
    approved: boolean;
    editedCommand?: string;
    useSudo?: boolean;
    sudoPassword?: string;
    noTimeout?: boolean;
  }) => void;
}

const TOOL_SCHEMAS: ToolSchema[] = [
  {
    name: 'get_system_overview',
    description: 'Récupère l’état temps réel du serveur Linux (hôte, OS, CPU global et par cœur, RAM, Swap, partitions disques, I/O, réseau, uptime, charge).',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'run_read_command',
    description: 'Exécute une commande shell Linux en lecture seule pour diagnostiquer le serveur (ex: df -h, ss -tulpn, grep, cat, nginx -t, uptime).',
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Commande Linux en lecture seule à exécuter.' },
      },
      required: ['command'],
    },
  },
  {
    name: 'run_command',
    description: 'Exécute une commande shell Linux pouvant modifier le serveur (installation de paquets, édition système, permissions, etc.).',
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Commande shell Linux à exécuter.' },
        reason: { type: 'string', description: 'Explication courte de ce que fait la commande.' },
      },
      required: ['command'],
    },
  },
  {
    name: 'list_directory',
    description: 'Liste les fichiers et dossiers d’un répertoire distant via SFTP.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Chemin absolu du répertoire (ex: /etc/nginx).' },
      },
      required: ['path'],
    },
  },
  {
    name: 'read_file',
    description: 'Lit le contenu d’un fichier distant via SFTP (fichier de config, script, log).',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Chemin absolu du fichier à lire.' },
      },
      required: ['path'],
    },
  },
  {
    name: 'write_file',
    description:
      'Écrit ou met à jour le contenu complet d’un fichier sur le serveur (via SFTP, ou via sudo pour les fichiers système protégés).',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Chemin absolu du fichier cible.' },
        content: { type: 'string', description: 'Nouveau contenu complet du fichier.' },
        use_sudo: {
          type: 'boolean',
          description:
            'Mettre à true pour écrire un fichier protégé appartenant à root (/etc/..., /var/..., /usr/...) avec sudo.',
        },
        reason: { type: 'string', description: 'Raison de la modification.' },
      },
      required: ['path', 'content'],
    },
  },
  {
    name: 'list_processes',
    description: 'Liste les processus actifs triés par consommation CPU (PID, utilisateur, CPU%, RAM%, commande).',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'kill_process',
    description: 'Envoie un signal SIGTERM ou SIGKILL à un processus identifié par son PID.',
    parameters: {
      type: 'object',
      properties: {
        pid: { type: 'number', description: 'Identifiant PID du processus.' },
        signal: { type: 'string', description: 'Signal à envoyer.', enum: ['SIGTERM', 'SIGKILL'] },
      },
      required: ['pid'],
    },
  },
  {
    name: 'list_services',
    description: 'Liste les services systemd et leur état (active, failed, inactive).',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'get_service_logs',
    description: 'Lit les derniers journaux journalctl d’un service systemd.',
    parameters: {
      type: 'object',
      properties: {
        service: { type: 'string', description: 'Nom du service systemd (ex: nginx.service).' },
        lines: { type: 'number', description: 'Nombre de lignes à récupérer (défaut 80).' },
      },
      required: ['service'],
    },
  },
  {
    name: 'manage_service',
    description: 'Démarre, arrête, redémarre ou recharge un service systemd.',
    parameters: {
      type: 'object',
      properties: {
        service: { type: 'string', description: 'Nom du service systemd.' },
        action: { type: 'string', description: 'Action systemd.', enum: ['start', 'stop', 'restart', 'reload'] },
      },
      required: ['service', 'action'],
    },
  },
  {
    name: 'list_docker_containers',
    description: 'Liste les conteneurs Docker et leurs statistiques CPU/RAM.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'get_docker_logs',
    description: 'Récupère les derniers logs d’un conteneur Docker.',
    parameters: {
      type: 'object',
      properties: {
        container: { type: 'string', description: 'Nom ou ID du conteneur.' },
        lines: { type: 'number', description: 'Nombre de lignes (défaut 80).' },
      },
      required: ['container'],
    },
  },
  {
    name: 'manage_docker',
    description: 'Démarre, arrête, redémarre ou met en pause un conteneur Docker.',
    parameters: {
      type: 'object',
      properties: {
        container: { type: 'string', description: 'Nom ou ID du conteneur.' },
        action: { type: 'string', description: 'Action Docker.', enum: ['start', 'stop', 'restart', 'pause', 'unpause'] },
      },
      required: ['container', 'action'],
    },
  },
  {
    name: 'get_security_audit',
    description: 'Lance un audit de sécurité complet du serveur Linux (score, ports ouverts, pare-feu, sshd_config, Fail2ban, tentatives d’intrusion SSH, mises à jour de sécurité).',
    parameters: { type: 'object', properties: {} },
  },
];

function summarizeToolCall(name: string, args: Record<string, unknown>): string {
  switch (name) {
    case 'get_system_overview':
      return 'Inspection CPU / RAM / Disques / Réseau';
    case 'run_read_command':
    case 'run_command':
      return `$ ${String(args.command ?? '')}`;
    case 'list_directory':
      return `Lister ${String(args.path ?? '/')}`;
    case 'read_file':
      return `Lire ${String(args.path ?? '')}`;
    case 'write_file':
      return args.use_sudo
        ? `sudo écrire ${String(args.path ?? '')}`
        : `Écrire ${String(args.path ?? '')}`;
    case 'list_processes':
      return 'Lister les processus actifs';
    case 'kill_process':
      return `Envoyer ${String(args.signal || 'SIGTERM')} au PID ${String(args.pid ?? '')}`;
    case 'list_services':
      return 'Lister les services systemd';
    case 'get_service_logs':
      return `Logs journalctl de ${String(args.service ?? '')}`;
    case 'manage_service':
      return `systemctl ${String(args.action ?? '')} ${String(args.service ?? '')}`;
    case 'list_docker_containers':
      return 'Lister les conteneurs Docker';
    case 'get_docker_logs':
      return `Logs Docker de ${String(args.container ?? '')}`;
    case 'manage_docker':
      return `docker ${String(args.action ?? '')} ${String(args.container ?? '')}`;
    case 'get_security_audit':
      return 'Audit de sécurité complet du serveur';
    default:
      return name;
  }
}

export class AiOrchestrator {
  private liveConversations = new Map<string, StoredAiConversation>();
  private pendingApprovals = new Map<string, PendingApproval>();
  private activeRuns = new Map<string, AbortController>();
  private activeToolAborts = new Map<string, AbortController>();

  constructor(
    private store: TermindStore,
    private sessionManager: SessionManager,
    private getWindow: () => BrowserWindow | null,
    private logger: AuditLogger
  ) {}

  private emit(ev: AiRunEvent): void {
    const win = this.getWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('termind:ai:event', ev);
    }
  }

  private getOrLoadConversation(conversationId: string): StoredAiConversation | null {
    const live = this.liveConversations.get(conversationId);
    if (live) return live;
    const disk = this.store.getAiConversation(conversationId, true);
    if (disk) {
      this.liveConversations.set(conversationId, disk);
    }
    return disk;
  }

  private persist(conv: StoredAiConversation): AiConversationSummary {
    return this.store.saveAiConversation(conv);
  }

  public listConversations(profileId: string): AiConversationSummary[] {
    return this.store.listAiConversations(profileId);
  }

  public createConversation(profileId: string, title?: string): AiConversationSummary {
    return this.store.createAiConversation(profileId, title);
  }

  public getConversationDetail(conversationId: string): AiConversationDetail | null {
    const conv = this.getOrLoadConversation(conversationId);
    if (!conv) return null;
    const lastMsg = conv.messages[conv.messages.length - 1];
    return {
      id: conv.id,
      profileId: conv.profileId,
      title: conv.title,
      createdAt: conv.createdAt,
      updatedAt: conv.updatedAt,
      messageCount: conv.messages.length,
      preview: lastMsg?.content?.replace(/\s+/g, ' ').trim().slice(0, 80),
      messages: [...conv.messages],
    };
  }

  public renameConversation(conversationId: string, title: string): AiConversationSummary | null {
    const live = this.liveConversations.get(conversationId);
    if (live) {
      live.title = title.trim() || 'Session IA';
      return this.persist(live);
    }
    return this.store.renameAiConversation(conversationId, title);
  }

  public clearConversation(conversationId: string): AiConversationSummary | null {
    const live = this.liveConversations.get(conversationId);
    if (live) {
      live.messages = [];
      live.modelHistory = [];
      live.title = 'Nouvelle session';
      return this.persist(live);
    }
    return this.store.clearAiConversation(conversationId);
  }

  public deleteConversation(conversationId: string): void {
    this.liveConversations.delete(conversationId);
    this.store.deleteAiConversation(conversationId);
  }

  public resolveApproval(
    runId: string,
    toolCallId: string,
    approved: boolean,
    editedCommand?: string,
    options?: { useSudo?: boolean; sudoPassword?: string; noTimeout?: boolean }
  ): void {
    const key = `${runId}:${toolCallId}`;
    const pending = this.pendingApprovals.get(key);
    if (pending) {
      this.pendingApprovals.delete(key);
      pending.resolve({
        approved,
        editedCommand,
        useSudo: options?.useSudo,
        sudoPassword: options?.sudoPassword,
        noTimeout: options?.noTimeout,
      });
    }
  }

  public killToolCall(runId: string, toolCallId: string): void {
    const key = `${runId}:${toolCallId}`;
    const ctrl = this.activeToolAborts.get(key);
    if (ctrl && !ctrl.signal.aborted) {
      ctrl.abort();
    }
  }

  /**
   * Dynamically applies updated AI settings (e.g. switching to Autopilot/Hybrid)
   * to any in-flight run, immediately unblocking pending approvals that no longer
   * require manual confirmation (critical actions ALWAYS stay gated).
   */
  public onConfigUpdated(newConfig: AiConfig): void {
    for (const [key, pending] of this.pendingApprovals.entries()) {
      if (!requiresUserApproval(newConfig.autonomyMode, pending.riskLevel)) {
        this.pendingApprovals.delete(key);
        pending.resolve({ approved: true });
      }
    }
  }

  public abortRun(runId: string): void {
    const controller = this.activeRuns.get(runId);
    if (controller && !controller.signal.aborted) {
      controller.abort();
    }
    // Also unblock any tool call waiting for human approval in this run
    const prefix = `${runId}:`;
    for (const [key, pending] of this.pendingApprovals.entries()) {
      if (key.startsWith(prefix)) {
        this.pendingApprovals.delete(key);
        pending.resolve({ approved: false });
      }
    }
  }

  public async listOllamaModels(baseUrl: string): Promise<string[]> {
    const raw = (baseUrl || '').trim() || 'http://127.0.0.1:11434';
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('URL Ollama invalide : protocole http ou https requis.');
    }
    const tagsUrl = new URL('/api/tags', parsed.origin);
    const res = await fetch(tagsUrl, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { models?: Array<{ name: string }> };
    return (data.models ?? []).map((m) => m.name);
  }

  public async sendPrompt(
    sessionId: string,
    conversationId: string,
    prompt: string,
    currentCwd?: string
  ): Promise<{
    runId: string;
    conversationId: string;
    userMessage: AiMessage;
    summary: AiConversationSummary;
  }> {
    const runId = crypto.randomUUID();
    const info = this.sessionManager.getSessionInfo(sessionId);
    const profileId = info?.profileId ?? sessionId;

    let conv = conversationId ? this.getOrLoadConversation(conversationId) : null;
    if (!conv) {
      const created = this.store.createAiConversation(profileId);
      conv = this.getOrLoadConversation(created.id)!;
    }

    // Auto-title conversation from the first user prompt
    if (
      conv.messages.length === 0 &&
      (!conv.title || conv.title === 'Nouvelle session')
    ) {
      const cleanTitle = prompt.replace(/\s+/g, ' ').trim();
      conv.title = cleanTitle.length > 52 ? `${cleanTitle.slice(0, 52)}…` : cleanTitle;
    }

    const userMsg: AiMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      content: prompt,
      timestamp: Date.now(),
    };
    conv.messages.push(userMsg);
    conv.modelHistory.push({ role: 'user', content: prompt });
    const summary = this.persist(conv);

    this.logger.log({
      level: 'info',
      category: 'ai',
      source: 'user',
      sessionId,
      serverName: info?.profileName,
      host: info?.host,
      title: `Requête IA : ${prompt.slice(0, 80)}`,
      message: prompt,
      meta: { runId, conversationId: conv.id, conversationTitle: conv.title, currentCwd },
    });

    // Start agentic loop on next tick so IPC caller receives userMessage before assistant stream starts
    setImmediate(() => {
      void this.executeAgentLoop(sessionId, conv!, runId, currentCwd);
    });
    return { runId, conversationId: conv.id, userMessage: userMsg, summary };
  }

  public async retryLastTurn(
    sessionId: string,
    conversationId: string,
    currentCwd?: string
  ): Promise<{
    runId: string;
    conversationId: string;
    summary: AiConversationSummary;
  }> {
    const conv = this.getOrLoadConversation(conversationId);
    if (!conv) {
      throw new Error('Conversation IA introuvable.');
    }
    if (conv.modelHistory.length === 0) {
      throw new Error('Aucun historique à relancer dans cette session.');
    }

    const runId = crypto.randomUUID();
    const info = this.sessionManager.getSessionInfo(sessionId);

    // Reuse the failed assistant message in-place so already-executed tool calls stay visible
    // and we resume directly from modelHistory without duplicating user prompt or re-running tools.
    const lastMsg = conv.messages[conv.messages.length - 1];
    let existingAssistantMsg: AiMessage | undefined;
    if (lastMsg && lastMsg.role === 'assistant' && lastMsg.error) {
      lastMsg.error = undefined;
      if (lastMsg.content.startsWith('Impossible de contacter le moteur IA')) {
        lastMsg.content = '';
      }
      lastMsg.isStreaming = true;
      lastMsg.timestamp = Date.now();
      existingAssistantMsg = lastMsg;
    }

    const summary = this.persist(conv);

    this.logger.log({
      level: 'info',
      category: 'ai',
      source: 'user',
      sessionId,
      serverName: info?.profileName,
      host: info?.host,
      title: `Nouvelle tentative IA (${conv.title})`,
      message: 'Relance du dernier tour IA suite à une erreur moteur.',
      meta: { runId, conversationId: conv.id, currentCwd },
    });

    setImmediate(() => {
      void this.executeAgentLoop(sessionId, conv, runId, currentCwd, existingAssistantMsg);
    });
    return { runId, conversationId: conv.id, summary };
  }

  public async continueMaxSteps(
    sessionId: string,
    conversationId: string,
    extraSteps = 10,
    currentCwd?: string
  ): Promise<{
    runId: string;
    conversationId: string;
    summary: AiConversationSummary;
  }> {
    const conv = this.getOrLoadConversation(conversationId);
    if (!conv) {
      throw new Error('Conversation IA introuvable.');
    }
    if (conv.modelHistory.length === 0) {
      throw new Error('Aucun historique à prolonger dans cette session.');
    }

    const steps = Math.max(1, Math.min(50, Math.round(extraSteps || 10)));
    const runId = crypto.randomUUID();
    const info = this.sessionManager.getSessionInfo(sessionId);

    const lastMsg = conv.messages[conv.messages.length - 1];
    let existingAssistantMsg: AiMessage | undefined;
    if (lastMsg && lastMsg.role === 'assistant' && lastMsg.maxStepsReached) {
      lastMsg.maxStepsReached = undefined;
      if (lastMsg.content === 'Nombre maximum d’étapes atteint pour cette requête.') {
        lastMsg.content = '';
      }
      lastMsg.isStreaming = true;
      lastMsg.timestamp = Date.now();
      existingAssistantMsg = lastMsg;
    }

    const summary = this.persist(conv);

    this.logger.log({
      level: 'info',
      category: 'ai',
      source: 'user',
      sessionId,
      serverName: info?.profileName,
      host: info?.host,
      title: `Prolongation IA (+${steps} étapes) — ${conv.title}`,
      message: `L’utilisateur a prolongé l’exécution de l’agent IA de +${steps} étapes supplémentaires.`,
      meta: { runId, conversationId: conv.id, extraSteps: steps, currentCwd },
    });

    setImmediate(() => {
      void this.executeAgentLoop(sessionId, conv, runId, currentCwd, existingAssistantMsg, steps);
    });
    return { runId, conversationId: conv.id, summary };
  }

  private buildSystemPrompt(sessionId: string, currentCwd?: string): string {
    const info = this.sessionManager.getSessionInfo(sessionId);
    const driver = this.sessionManager.getDriver(sessionId);
    const snap = driver.lastSnapshot;
    const contextLines = [
      `Tu es Termind AI, un administrateur système Linux senior intégré au cockpit Termind.`,
      `Tu réponds en français (concis, clair, structuré avec du Markdown propre).`,
      `Tu disposes d'outils réels pour inspecter et piloter le serveur Linux actif.`,
      `Règles importantes :`,
      `- Commence toujours par diagnostiquer avec les outils de lecture avant de proposer une action corrective.`,
      `- Utilise 'run_read_command' pour les diagnostics lecture seule, et 'run_command' (ou les outils dédiés manage_service/manage_docker/write_file/kill_process) pour les modifications.`,
      `- Pour créer ou modifier un fichier système protégé (/etc/..., /var/..., /usr/...), utilise 'write_file' avec 'use_sudo: true' (Termind gère automatiquement l'élévation sudo après validation utilisateur).`,
      `- Ne fabrique jamais de sorties de commande : appelle toujours les outils réels.`,
      `- Si l'utilisateur refuse une action, respecte son choix et propose une alternative si pertinent.`,
      ``,
      `Contexte serveur actif :`,
      `- Profil : ${info?.profileName ?? 'Inconnu'} (${info?.username}@${info?.host})`,
      `- Répertoire courant : ${currentCwd || info?.cwd || '/'}`,
      `- Mode télémétrie : ${info?.telemetryMode ?? 'agentless'}${info?.isDemo ? ' (Serveur de démonstration interactif)' : ''}`,
    ];
    if (snap) {
      contextLines.push(
        `- Système : ${snap.host.os} (noyau ${snap.host.kernel}, ${snap.host.cpuCount} vCPU)`,
        `- État instantané : CPU ${snap.cpu.totalPercent}%, RAM ${snap.memory.usedPercent}%, Load ${snap.cpu.loadAvg.join(', ')}`
      );
    }
    return contextLines.join('\n');
  }

  private async executeAgentLoop(
    sessionId: string,
    conv: StoredAiConversation,
    runId: string,
    currentCwd?: string,
    existingAssistantMsg?: AiMessage,
    maxStepsOverride?: number
  ): Promise<void> {
    const config = this.store.getAiConfigWithSecret();
    const conversationId = conv.id;
    const uiList = conv.messages;
    const mHistory = conv.modelHistory;

    const assistantMsg: AiMessage = existingAssistantMsg ?? {
      id: crypto.randomUUID(),
      role: 'assistant',
      content: '',
      timestamp: Date.now(),
      toolCalls: [],
      isStreaming: true,
    };
    if (!existingAssistantMsg) {
      uiList.push(assistantMsg);
    }
    this.emit({
      sessionId,
      conversationId,
      conversationSummary: this.persist(conv),
      runId,
      type: 'message_update',
      message: { ...assistantMsg },
    });

    const controller = new AbortController();
    this.activeRuns.set(runId, controller);
    let maxSteps = maxStepsOverride ?? (config.maxSteps || 10);

    const emitSnapshot = (persistDisk = false, type: AiRunEvent['type'] = 'message_update', toolCall?: AiToolCallRecord) => {
      const msgCopy: AiMessage = {
        ...assistantMsg,
        toolCalls: assistantMsg.toolCalls ? assistantMsg.toolCalls.map((t) => ({ ...t })) : undefined,
      };
      this.emit({
        sessionId,
        conversationId,
        conversationSummary: persistDisk ? this.persist(conv) : undefined,
        runId,
        type,
        toolCall: toolCall ? { ...toolCall } : undefined,
        message: msgCopy,
      });
    };

    const setPhase = (
      phase: AiMessage['phase'],
      phaseDetail?: string,
      currentStep?: number
    ) => {
      assistantMsg.phase = phase;
      assistantMsg.phaseDetail = phaseDetail;
      assistantMsg.phaseStartedAt = phase ? Date.now() : undefined;
      if (currentStep !== undefined) assistantMsg.currentStep = currentStep;
      assistantMsg.maxSteps = maxSteps;
      emitSnapshot(false);
    };

    const finalizeAborted = () => {
      const sInfo = this.sessionManager.getSessionInfo(sessionId);
      this.logger.log({
        level: 'info',
        category: 'ai',
        source: 'user',
        sessionId,
        serverName: sInfo?.profileName,
        host: sInfo?.host,
        title: `Exécution IA interrompue (${conv.title})`,
        message: 'L’utilisateur a interrompu la génération en cours.',
        meta: { runId, conversationId },
      });
      assistantMsg.isStreaming = false;
      assistantMsg.phase = undefined;
      assistantMsg.phaseDetail = undefined;
      assistantMsg.phaseStartedAt = undefined;
      assistantMsg.error = undefined;
      assistantMsg.content = assistantMsg.content
        ? `${assistantMsg.content}\n\n_Exécution interrompue par l’utilisateur._`
        : '_Exécution interrompue par l’utilisateur._';
      const summary = this.persist(conv);
      const msgCopy: AiMessage = {
        ...assistantMsg,
        toolCalls: assistantMsg.toolCalls ? assistantMsg.toolCalls.map((t) => ({ ...t })) : undefined,
      };
      this.emit({
        sessionId,
        conversationId,
        conversationSummary: summary,
        runId,
        type: 'message_update',
        message: msgCopy,
      });
      this.emit({
        sessionId,
        conversationId,
        conversationSummary: summary,
        runId,
        type: 'run_complete',
        message: msgCopy,
      });
    };

    try {
      const systemPrompt = this.buildSystemPrompt(sessionId, currentCwd);

      for (let step = 0; step < maxSteps; step++) {
        if (controller.signal.aborted) {
          finalizeAborted();
          return;
        }
        // Re-read AI config dynamically on every step so model/provider/mode/maxSteps changes take effect immediately
        const liveConfig = this.store.getAiConfigWithSecret();
        if (maxStepsOverride === undefined) {
          maxSteps = liveConfig.maxSteps || 10;
        }
        setPhase('thinking', `${liveConfig.provider} · ${liveConfig.model}`, step + 1);
        const turn = await this.callProvider(liveConfig, systemPrompt, mHistory, controller.signal);
        if (controller.signal.aborted) {
          finalizeAborted();
          return;
        }

        if (turn.thoughtText) {
          assistantMsg.thinkingSummary = assistantMsg.thinkingSummary
            ? `${assistantMsg.thinkingSummary}\n\n---\n\n${turn.thoughtText}`
            : turn.thoughtText;
        }

        if (turn.text) {
          assistantMsg.content = assistantMsg.content
            ? `${assistantMsg.content}\n\n${turn.text}`
            : turn.text;
        }

        if (turn.toolCalls.length === 0) {
          mHistory.push({
            role: 'assistant',
            content: turn.text || '',
            rawGeminiParts: turn.rawGeminiParts,
          });
          assistantMsg.isStreaming = false;
          assistantMsg.phase = undefined;
          assistantMsg.phaseDetail = undefined;
          assistantMsg.phaseStartedAt = undefined;
          const summary = this.persist(conv);
          const msgCopy: AiMessage = {
            ...assistantMsg,
            toolCalls: assistantMsg.toolCalls ? assistantMsg.toolCalls.map((t) => ({ ...t })) : undefined,
          };
          this.emit({
            sessionId,
            conversationId,
            conversationSummary: summary,
            runId,
            type: 'message_update',
            message: msgCopy,
          });
          this.emit({
            sessionId,
            conversationId,
            conversationSummary: summary,
            runId,
            type: 'run_complete',
            message: msgCopy,
          });
          return;
        }

        mHistory.push({
          role: 'assistant',
          content: turn.text || '',
          toolCalls: turn.toolCalls,
          rawGeminiParts: turn.rawGeminiParts,
        });

        for (const call of turn.toolCalls) {
          if (controller.signal.aborted) {
            finalizeAborted();
            return;
          }
          const currentAutonomy = this.store.getAiConfig().autonomyMode;
          const classification = classifyAiTool(call.name, call.args);
          const needsApproval = requiresUserApproval(currentAutonomy, classification.level);

          const record: AiToolCallRecord = {
            id: call.id,
            name: call.name,
            args: { ...call.args },
            riskLevel: classification.level,
            riskReason: classification.reason,
            status: needsApproval ? 'pending_approval' : 'running',
            summary: summarizeToolCall(call.name, call.args),
            startedAt: needsApproval ? undefined : Date.now(),
          };
          assistantMsg.toolCalls = [...(assistantMsg.toolCalls ?? []), record];
          assistantMsg.phase = needsApproval ? 'awaiting_approval' : 'executing_tool';
          assistantMsg.phaseDetail = record.summary;
          assistantMsg.phaseStartedAt = Date.now();
          emitSnapshot(true, 'message_update');

          let approvalSudoPassword: string | undefined;
          let approvalNoTimeout = Boolean(call.args.no_timeout);
          record.noTimeout = approvalNoTimeout;

          if (needsApproval) {
            const sInfo = this.sessionManager.getSessionInfo(sessionId);
            this.logger.log({
              level: classification.level === 'critical' ? 'security' : 'warn',
              category: 'ai',
              source: 'ai',
              sessionId,
              serverName: sInfo?.profileName,
              host: sInfo?.host,
              title: `Approbation requise (${classification.level}) : ${record.summary}`,
              message: `L’agent IA propose l’outil "${call.name}". Raison : ${classification.reason}`,
              command: {
                command: String(call.args.command ?? record.summary),
                riskLevel: classification.level,
                approved: false,
                channel: 'ai_tool',
              },
              meta: { runId, conversationId, toolCallId: call.id, toolName: call.name, args: call.args },
            });

            this.emit({
              sessionId,
              conversationId,
              runId,
              type: 'tool_pending',
              toolCall: { ...record },
            });
            const decision = await new Promise<{
              approved: boolean;
              editedCommand?: string;
              useSudo?: boolean;
              sudoPassword?: string;
              noTimeout?: boolean;
            }>((resolve) => {
              this.pendingApprovals.set(`${runId}:${call.id}`, {
                riskLevel: classification.level,
                resolve,
              });
            });

            if (!decision.approved) {
              record.status = 'rejected';
              record.output = controller.signal.aborted
                ? 'Interrompu par l’utilisateur.'
                : 'Action refusée par l’utilisateur.';
              this.logger.log({
                level: 'security',
                category: 'ai',
                source: 'user',
                sessionId,
                serverName: sInfo?.profileName,
                host: sInfo?.host,
                title: `Action IA refusée : ${record.summary}`,
                message: `L’utilisateur a refusé l’exécution de ${call.name}.`,
                meta: { runId, conversationId, toolCallId: call.id, args: call.args },
              });
              mHistory.push({
                role: 'tool',
                toolCallId: call.id,
                toolName: call.name,
                content: JSON.stringify({ rejected: true, message: 'L’utilisateur a refusé l’exécution de cette action.' }),
              });
              this.emit({
                sessionId,
                conversationId,
                conversationSummary: this.persist(conv),
                runId,
                type: 'tool_update',
                toolCall: { ...record },
                message: { ...assistantMsg },
              });
              if (controller.signal.aborted) {
                finalizeAborted();
                return;
              }
              continue;
            }

            if (decision.editedCommand && (call.name === 'run_command' || call.name === 'run_read_command')) {
              call.args.command = decision.editedCommand;
              record.args = { ...call.args };
              record.summary = summarizeToolCall(call.name, call.args);
            }
            if (call.name === 'write_file' && typeof decision.useSudo === 'boolean') {
              call.args.use_sudo = decision.useSudo;
              record.args = { ...call.args };
              record.summary = summarizeToolCall(call.name, call.args);
            }
            if (decision.sudoPassword) {
              approvalSudoPassword = decision.sudoPassword;
            }
            if (typeof decision.noTimeout === 'boolean') {
              approvalNoTimeout = decision.noTimeout;
              record.noTimeout = approvalNoTimeout;
            }
            this.logger.log({
              level: 'security',
              category: 'ai',
              source: 'user',
              sessionId,
              serverName: sInfo?.profileName,
              host: sInfo?.host,
              title: `Action IA approuvée : ${record.summary}`,
              message: `L’utilisateur a approuvé l’exécution de ${call.name}.`,
              meta: { runId, conversationId, toolCallId: call.id, args: call.args },
            });
            record.status = 'running';
            record.startedAt = Date.now();
            assistantMsg.phase = 'executing_tool';
            assistantMsg.phaseDetail = record.summary;
            assistantMsg.phaseStartedAt = record.startedAt;
            emitSnapshot(true, 'tool_update', record);
          }

          let liveBuf = '';
          let lastEmitAt = 0;
          let liveTimer: NodeJS.Timeout | null = null;
          const flushLiveOutput = () => {
            if (liveTimer) {
              clearTimeout(liveTimer);
              liveTimer = null;
            }
            record.output = liveBuf;
            emitSnapshot(false, 'tool_update', record);
          };
          const onLiveChunk = (chunk: string) => {
            liveBuf += chunk;
            if (liveBuf.length > 48000) {
              liveBuf = `...[début tronqué en aperçu live]\n${liveBuf.slice(-44000)}`;
            }
            const now = Date.now();
            if (now - lastEmitAt >= 120) {
              lastEmitAt = now;
              flushLiveOutput();
            } else if (!liveTimer) {
              liveTimer = setTimeout(() => {
                lastEmitAt = Date.now();
                flushLiveOutput();
              }, 120);
            }
          };

          const toolStart = record.startedAt ?? Date.now();
          record.startedAt = toolStart;

          // Per-tool AbortController so user can Kill a single hanging command without killing the AI session
          const toolKey = `${runId}:${call.id}`;
          const toolAbort = new AbortController();
          this.activeToolAborts.set(toolKey, toolAbort);
          const onRunAborted = () => toolAbort.abort();
          if (controller.signal.aborted) {
            toolAbort.abort();
          } else {
            controller.signal.addEventListener('abort', onRunAborted, { once: true });
          }

          try {
            const toolRes = await this.executeTool(
              sessionId,
              call.name,
              call.args,
              onLiveChunk,
              toolAbort.signal,
              approvalSudoPassword,
              approvalNoTimeout
            );
            if (liveTimer) {
              clearTimeout(liveTimer);
              liveTimer = null;
            }
            const output = toolRes.output;
            const durationMs = Date.now() - toolStart;
            const sInfo = this.sessionManager.getSessionInfo(sessionId);
            this.logger.log({
              level: 'info',
              category: 'ai',
              source: 'ai',
              sessionId,
              serverName: sInfo?.profileName,
              host: sInfo?.host,
              title: `Outil IA terminé : ${record.summary}`,
              message: `Outil "${call.name}" exécuté en ${durationMs}ms (${output.length} caractères de sortie).`,
              command: {
                command: String(call.args.command ?? record.summary),
                stdout: output,
                exitCode: toolRes.exitCode ?? 0,
                durationMs,
                riskLevel: classification.level,
                approved: true,
                channel: 'ai_tool',
              },
              meta: { runId, conversationId, toolCallId: call.id, toolName: call.name, args: call.args },
            });
            const promptOutput = output.length > 24000 ? `${output.slice(0, 24000)}\n...[tronqué pour la fenêtre du modèle ; sortie complète dans Journaux & Audit]` : output;
            record.status = 'completed';
            record.output = output;
            record.durationMs = durationMs;
            record.exitCode = toolRes.exitCode;
            mHistory.push({
              role: 'tool',
              toolCallId: call.id,
              toolName: call.name,
              content: promptOutput,
            });
            emitSnapshot(true, 'tool_update', record);
          } catch (toolErr) {
            if (liveTimer) {
              clearTimeout(liveTimer);
              liveTimer = null;
            }
            const errMsg = toolErr instanceof Error ? toolErr.message : String(toolErr);
            const sInfo = this.sessionManager.getSessionInfo(sessionId);
            this.logger.log({
              level: 'error',
              category: 'ai',
              source: 'ai',
              sessionId,
              serverName: sInfo?.profileName,
              host: sInfo?.host,
              title: `Erreur outil IA : ${record.summary}`,
              message: errMsg,
              errorDetail: extractErrorDetail(toolErr),
              meta: { runId, conversationId, toolCallId: call.id, toolName: call.name, args: call.args },
            });
            record.status = 'error';
            record.error = errMsg;
            record.durationMs = Date.now() - toolStart;
            mHistory.push({
              role: 'tool',
              toolCallId: call.id,
              toolName: call.name,
              content: JSON.stringify({ error: errMsg }),
            });
            emitSnapshot(true, 'tool_update', record);
          } finally {
            this.activeToolAborts.delete(toolKey);
            controller.signal.removeEventListener('abort', onRunAborted);
          }
        }
      }

      assistantMsg.isStreaming = false;
      assistantMsg.phase = undefined;
      assistantMsg.phaseDetail = undefined;
      assistantMsg.phaseStartedAt = undefined;
      assistantMsg.maxStepsReached = true;
      if (!assistantMsg.content) {
        assistantMsg.content = 'Nombre maximum d’étapes atteint pour cette requête.';
      }
      emitSnapshot(true, 'run_complete');
    } catch (err) {
      if (controller.signal.aborted) {
        finalizeAborted();
        return;
      }
      const errMsg = err instanceof Error ? err.message : String(err);
      const sInfo = this.sessionManager.getSessionInfo(sessionId);
      const httpErr = err instanceof ProviderHttpError ? err : null;
      this.logger.log({
        level: 'error',
        category: 'ai',
        source: 'ai',
        sessionId,
        serverName: sInfo?.profileName,
        host: sInfo?.host,
        title: `Erreur moteur IA (${config.provider} / ${config.model})`,
        message: errMsg,
        errorDetail: extractErrorDetail(err, httpErr
          ? { statusCode: httpErr.statusCode, rawResponse: httpErr.rawResponse }
          : undefined),
        meta: {
          runId,
          conversationId,
          provider: config.provider,
          model: config.model,
          baseUrl: config.baseUrl,
          endpoint: httpErr?.endpoint,
        },
      });
      assistantMsg.isStreaming = false;
      assistantMsg.phase = undefined;
      assistantMsg.phaseDetail = undefined;
      assistantMsg.phaseStartedAt = undefined;
      assistantMsg.error = errMsg;
      if (!assistantMsg.content) {
        assistantMsg.content = `Impossible de contacter le moteur IA (${config.provider}) : ${errMsg}`;
      }
      this.emit({
        sessionId,
        conversationId,
        conversationSummary: this.persist(conv),
        runId,
        type: 'run_error',
        error: errMsg,
        message: {
          ...assistantMsg,
          toolCalls: assistantMsg.toolCalls ? assistantMsg.toolCalls.map((t) => ({ ...t })) : undefined,
        },
      });
    } finally {
      this.activeRuns.delete(runId);
    }
  }

  private resolveSudoPassword(sessionId: string, provided?: string): string | undefined {
    if (provided && provided.length > 0) return provided;
    const info = this.sessionManager.getSessionInfo(sessionId);
    const secrets = this.store.listTerminalSecrets();
    const isSudoSecret = (s: { category?: string; name: string }) =>
      /sudo|root/i.test(s.category || '') || /\bsudo\b/i.test(s.name);

    const profileMatch = info
      ? secrets.find((s) => s.scopeProfileId === info.profileId && isSudoSecret(s))
      : undefined;
    const globalMatch = secrets.find((s) => !s.scopeProfileId && isSudoSecret(s));
    const chosen = profileMatch ?? globalMatch;
    if (chosen) {
      const decrypted = this.store.getTerminalSecretValue(chosen.id);
      if (decrypted?.value) return decrypted.value;
    }
    if (info?.profileId) {
      const prof = this.store.getProfileWithSecrets(info.profileId);
      if (prof?.password) return prof.password;
    }
    return undefined;
  }

  private async executeTool(
    sessionId: string,
    name: string,
    args: Record<string, unknown>,
    onOutput?: (chunk: string) => void,
    signal?: AbortSignal,
    providedSudoPassword?: string,
    noTimeout = false
  ): Promise<{ output: string; exitCode?: number }> {
    const driver = this.sessionManager.getDriver(sessionId);

    switch (name) {
      case 'get_system_overview': {
        const snap = driver.lastSnapshot;
        if (!snap) return { output: 'Aucune métrique reçue pour le moment.' };
        return { output: JSON.stringify(snap, null, 2) };
      }
      case 'run_read_command':
      case 'run_command': {
        let cmd = String(args.command ?? '').trim();
        if (!cmd) throw new Error('Commande vide.');
        let stdinSecret: string | undefined;
        if (/(?:^|\s)sudo\s+(?!-[^\s]*[nS])/.test(cmd)) {
          const sudoPw = this.resolveSudoPassword(sessionId, providedSudoPassword);
          if (sudoPw) {
            cmd = cmd.replace(/(^|\s)sudo\s+/g, "$1sudo -S -p '' ");
            stdinSecret = `${sudoPw}\n`;
          }
        }
        const res = await driver.execCommand(cmd, noTimeout ? 0 : 60000, {
          source: 'ai',
          channel: 'ai_tool',
          label: `IA $ ${String(args.command ?? '').trim()}`,
          onOutput: onOutput ? (chunk) => onOutput(chunk) : undefined,
          signal,
          stdinSecret,
        });
        return {
          exitCode: res.exitCode,
          output: [
            `exitCode: ${res.exitCode} (${res.durationMs}ms)`,
            res.stdout ? `STDOUT:\n${res.stdout}` : '',
            res.stderr ? `STDERR:\n${res.stderr}` : '',
          ]
            .filter(Boolean)
            .join('\n'),
        };
      }
      case 'list_directory': {
        const res = await driver.sftpList(String(args.path || '/'));
        return {
          output: JSON.stringify(
            {
              path: res.path,
              entries: res.entries.slice(0, 120).map((e) => ({
                name: e.name,
                type: e.isDirectory ? 'dir' : 'file',
                size: e.size,
                permissions: e.permissions,
                owner: e.owner,
              })),
            },
            null,
            2
          ),
        };
      }
      case 'read_file': {
        const res = await driver.sftpReadFile(String(args.path || ''));
        return { output: res.content };
      }
      case 'write_file': {
        const filePath = String(args.path || '');
        const content = String(args.content ?? '');
        const useSudo = Boolean(args.use_sudo);
        if (useSudo) {
          const sudoPw = this.resolveSudoPassword(sessionId, providedSudoPassword);
          await driver.sftpWriteFileSudo(filePath, content, sudoPw);
          return {
            output: `Fichier ${filePath} enregistré avec sudo (${Buffer.byteLength(content, 'utf-8')} octets).`,
          };
        }
        try {
          await driver.sftpWriteFile(filePath, content);
          return {
            output: `Fichier ${filePath} enregistré avec succès (${Buffer.byteLength(content, 'utf-8')} octets).`,
          };
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (/permission denied|EACCES/i.test(msg)) {
            throw new Error(
              `Permission refusée sur ${filePath}. Relancez write_file avec use_sudo: true pour demander l’écriture avec sudo.`
            );
          }
          throw err;
        }
      }
      case 'list_processes': {
        const procs = await driver.listProcesses();
        return { output: JSON.stringify(procs.slice(0, 30), null, 2) };
      }
      case 'kill_process': {
        const pid = Number(args.pid);
        const signalName = args.signal === 'SIGKILL' ? 'SIGKILL' : 'SIGTERM';
        const res = await driver.killProcess(pid, signalName);
        return {
          exitCode: res.exitCode,
          output:
            res.exitCode === 0
              ? res.stdout || `Signal ${signalName} envoyé au PID ${pid}.`
              : `Erreur (${res.exitCode}): ${res.stderr}`,
        };
      }
      case 'list_services': {
        const services = await driver.listServices();
        return { output: JSON.stringify(services.slice(0, 60), null, 2) };
      }
      case 'get_service_logs': {
        return { output: await driver.getServiceLogs(String(args.service || ''), Number(args.lines) || 80) };
      }
      case 'manage_service': {
        const action = args.action as 'start' | 'stop' | 'restart' | 'reload';
        const res = await driver.serviceAction(String(args.service || ''), action);
        return {
          exitCode: res.exitCode,
          output:
            res.exitCode === 0
              ? res.stdout || `Service ${args.service} : ${action} réussi.`
              : `Erreur (${res.exitCode}): ${res.stderr}`,
        };
      }
      case 'list_docker_containers': {
        const status = await driver.getDockerStatus();
        return { output: JSON.stringify(status, null, 2) };
      }
      case 'get_docker_logs': {
        return { output: await driver.getDockerLogs(String(args.container || ''), Number(args.lines) || 80) };
      }
      case 'manage_docker': {
        const action = args.action as 'start' | 'stop' | 'restart' | 'pause' | 'unpause';
        const res = await driver.dockerAction(String(args.container || ''), action);
        return {
          exitCode: res.exitCode,
          output:
            res.exitCode === 0
              ? res.stdout || `Docker ${action} ${args.container} réussi.`
              : `Erreur (${res.exitCode}): ${res.stderr}`,
        };
      }
      case 'get_security_audit': {
        const audit = await driver.getSecurityAudit();
        return { output: JSON.stringify(audit, null, 2) };
      }
      default:
        throw new Error(`Outil inconnu : ${name}`);
    }
  }

  // --- Multi-Provider LLM Adapters ---
  private async callProvider(
    config: AiConfig & { apiKey?: string },
    systemPrompt: string,
    history: InternalHistoryItem[],
    abortSignal?: AbortSignal
  ): Promise<ModelTurnResult> {
    switch (config.provider) {
      case 'openai':
        return this.callOpenAi(config, systemPrompt, history, abortSignal);
      case 'anthropic':
        return this.callAnthropic(config, systemPrompt, history, abortSignal);
      case 'gemini':
        return this.callGemini(config, systemPrompt, history, abortSignal);
      case 'ollama':
        return this.callOllama(config, systemPrompt, history, abortSignal);
      default:
        throw new Error(`Fournisseur IA non supporté : ${config.provider}`);
    }
  }

  private async fetchWithTimeout(
    url: string,
    init: Omit<RequestInit, 'signal'>,
    abortSignal: AbortSignal | undefined,
    timeoutMs: number
  ): Promise<Response> {
    const controller = new AbortController();
    let timedOut = false;
    const onExternalAbort = () => controller.abort();
    if (abortSignal) {
      if (abortSignal.aborted) {
        controller.abort();
      } else {
        abortSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    try {
      return await fetch(url, { ...init, signal: controller.signal });
    } catch (err) {
      if (timedOut && !abortSignal?.aborted) {
        throw new Error(
          `Délai d’attente dépassé (${Math.round(timeoutMs / 1000)} s) — le moteur IA n’a pas répondu à temps. Cliquez sur Réessayer ou choisissez un modèle plus rapide.`
        );
      }
      throw err;
    } finally {
      clearTimeout(timer);
      abortSignal?.removeEventListener('abort', onExternalAbort);
    }
  }

  private async callOpenAi(
    config: AiConfig & { apiKey?: string },
    systemPrompt: string,
    history: InternalHistoryItem[],
    abortSignal?: AbortSignal
  ): Promise<ModelTurnResult> {
    const base = (config.baseUrl || 'https://api.openai.com/v1').replace(/\/$/, '');
    const endpoint = base.endsWith('/chat/completions')
      ? base
      : base.endsWith('/v1')
        ? `${base}/chat/completions`
        : `${base}/v1/chat/completions`;

    const messages: unknown[] = [{ role: 'system', content: systemPrompt }];
    for (const item of history) {
      if (item.role === 'user') {
        messages.push({ role: 'user', content: item.content });
      } else if (item.role === 'assistant') {
        messages.push({
          role: 'assistant',
          content: item.content || null,
          ...(item.toolCalls?.length
            ? {
                tool_calls: item.toolCalls.map((tc) => ({
                  id: tc.id,
                  type: 'function',
                  function: { name: tc.name, arguments: JSON.stringify(tc.args) },
                })),
              }
            : {}),
        });
      } else if (item.role === 'tool') {
        messages.push({
          role: 'tool',
          tool_call_id: item.toolCallId,
          content: item.content,
        });
      }
    }

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;

    const model = config.model || 'gpt-4o-mini';
    const sendOpenAi = (includeTemp: boolean) =>
      this.fetchWithTimeout(
        endpoint,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model,
            ...(includeTemp ? { temperature: config.temperature } : {}),
            messages,
            tools: TOOL_SCHEMAS.map((t) => ({
              type: 'function',
              function: { name: t.name, description: t.description, parameters: t.parameters },
            })),
          }),
        },
        abortSignal,
        180000
      );

    const skipTempByDefault = /^(o[134]|gpt-5)/i.test(model);
    let res = await sendOpenAi(!skipTempByDefault);

    if (!res.ok) {
      const txt = await res.text();
      if (!skipTempByDefault && res.status === 400 && /temperature/i.test(txt)) {
        res = await sendOpenAi(false);
        if (!res.ok) {
          throw new ProviderHttpError('OpenAI', res.status, await res.text(), endpoint);
        }
      } else {
        throw new ProviderHttpError('OpenAI', res.status, txt, endpoint);
      }
    }

    const data = (await res.json()) as {
      choices?: Array<{
        message?: {
          content?: string | null;
          tool_calls?: Array<{ id?: string; function?: { name?: string; arguments?: string } }>;
        };
      }>;
    };
    const msg = data.choices?.[0]?.message;
    const toolCalls = (msg?.tool_calls ?? []).map((tc) => {
      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(tc.function?.arguments || '{}');
      } catch {
        parsed = {};
      }
      return {
        id: tc.id || crypto.randomUUID(),
        name: tc.function?.name || '',
        args: parsed,
      };
    });

    return { text: msg?.content || '', toolCalls };
  }

  private async callAnthropic(
    config: AiConfig & { apiKey?: string },
    systemPrompt: string,
    history: InternalHistoryItem[],
    abortSignal?: AbortSignal
  ): Promise<ModelTurnResult> {
    if (!config.apiKey) throw new Error('Clé API Anthropic manquante (ouvrez les paramètres IA).');
    const base = (config.baseUrl || 'https://api.anthropic.com').replace(/\/$/, '');
    const endpoint = base.endsWith('/v1/messages') ? base : `${base}/v1/messages`;

    const messages: Array<{ role: 'user' | 'assistant'; content: unknown[] }> = [];
    for (const item of history) {
      if (item.role === 'user') {
        messages.push({ role: 'user', content: [{ type: 'text', text: item.content }] });
      } else if (item.role === 'assistant') {
        const blocks: unknown[] = [];
        if (item.content) blocks.push({ type: 'text', text: item.content });
        for (const tc of item.toolCalls ?? []) {
          blocks.push({ type: 'tool_use', id: tc.id, name: tc.name, input: tc.args });
        }
        messages.push({ role: 'assistant', content: blocks });
      } else if (item.role === 'tool') {
        const block = { type: 'tool_result', tool_use_id: item.toolCallId, content: item.content };
        const prev = messages[messages.length - 1];
        if (prev && prev.role === 'user') {
          prev.content.push(block);
        } else {
          messages.push({ role: 'user', content: [block] });
        }
      }
    }

    const model = config.model || 'claude-sonnet-4-20250514';
    const sendAnthropic = (includeTemp: boolean) =>
      this.fetchWithTimeout(
        endpoint,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': config.apiKey!,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model,
            max_tokens: 4096,
            ...(includeTemp ? { temperature: config.temperature } : {}),
            system: systemPrompt,
            messages,
            tools: TOOL_SCHEMAS.map((t) => ({
              name: t.name,
              description: t.description,
              input_schema: t.parameters,
            })),
          }),
        },
        abortSignal,
        180000
      );

    // Newer Claude models (4.6+, 4.7+, 5+) deprecate temperature; also auto-retry without it if 400 mentions temperature
    const skipTempByDefault = /claude-(?:opus|sonnet|haiku)-(?:4-[6-9]|[5-9])/i.test(model);
    let res = await sendAnthropic(!skipTempByDefault);

    if (!res.ok) {
      const txt = await res.text();
      if (!skipTempByDefault && res.status === 400 && /temperature/i.test(txt)) {
        res = await sendAnthropic(false);
        if (!res.ok) {
          throw new ProviderHttpError('Anthropic', res.status, await res.text(), endpoint);
        }
      } else {
        throw new ProviderHttpError('Anthropic', res.status, txt, endpoint);
      }
    }

    const data = (await res.json()) as {
      content?: Array<
        | { type: 'text'; text: string }
        | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
      >;
    };
    const textParts: string[] = [];
    const toolCalls: ModelTurnResult['toolCalls'] = [];
    for (const block of data.content ?? []) {
      if (block.type === 'text') textParts.push(block.text);
      else if (block.type === 'tool_use') {
        toolCalls.push({ id: block.id, name: block.name, args: block.input || {} });
      }
    }
    return { text: textParts.join('\n'), toolCalls };
  }

  private async callGemini(
    config: AiConfig & { apiKey?: string },
    systemPrompt: string,
    history: InternalHistoryItem[],
    abortSignal?: AbortSignal
  ): Promise<ModelTurnResult> {
    if (!config.apiKey) throw new Error('Clé API Google Gemini manquante (ouvrez les paramètres IA).');
    const base = (config.baseUrl || 'https://generativelanguage.googleapis.com').replace(/\/$/, '');
    const model = config.model || 'gemini-2.5-flash';
    // Pass API key via official x-goog-api-key header (never in URL query string / logs)
    const endpoint = `${base}/v1beta/models/${encodeURIComponent(model)}:generateContent`;

    const contents: Array<{ role: 'user' | 'model'; parts: unknown[] }> = [];
    for (const item of history) {
      if (item.role === 'user') {
        contents.push({ role: 'user', parts: [{ text: item.content }] });
      } else if (item.role === 'assistant') {
        // Preserve raw Gemini parts verbatim (keeps thoughtSignature / thought parts required by Gemini 2.5+ & 3.x!)
        if (item.rawGeminiParts && item.rawGeminiParts.length > 0) {
          contents.push({ role: 'model', parts: item.rawGeminiParts });
        } else {
          const parts: unknown[] = [];
          if (item.content) parts.push({ text: item.content });
          for (const tc of item.toolCalls ?? []) {
            parts.push({
              functionCall: { name: tc.name, args: tc.args },
              thoughtSignature: 'skip_thought_signature_validator',
            });
          }
          if (parts.length > 0) {
            contents.push({ role: 'model', parts });
          }
        }
      } else if (item.role === 'tool') {
        const part = {
          functionResponse: {
            name: item.toolName || 'tool',
            response: { output: item.content },
          },
        };
        const prev = contents[contents.length - 1];
        if (prev && prev.role === 'user' && !('text' in ((prev.parts[0] as Record<string, unknown>) || {}))) {
          prev.parts.push(part);
        } else {
          contents.push({ role: 'user', parts: [part] });
        }
      }
    }

    const res = await this.fetchWithTimeout(
      endpoint,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': config.apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents,
          generationConfig: { temperature: config.temperature },
          tools: [
            {
              functionDeclarations: TOOL_SCHEMAS.map((t) => ({
                name: t.name,
                description: t.description,
                parameters: t.parameters,
              })),
            },
          ],
        }),
      },
      abortSignal,
      180000
    );

    if (!res.ok) {
      const txt = await res.text();
      throw new ProviderHttpError('Gemini', res.status, txt, endpoint);
    }

    const data = (await res.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{
            text?: string;
            thought?: boolean;
            thoughtSignature?: string;
            thought_signature?: string;
            functionCall?: { name: string; args?: Record<string, unknown> };
          }>;
        };
      }>;
    };
    const parts = data.candidates?.[0]?.content?.parts ?? [];
    const textParts: string[] = [];
    const thoughtParts: string[] = [];
    const toolCalls: ModelTurnResult['toolCalls'] = [];
    for (const p of parts) {
      if (p.text && p.thought) thoughtParts.push(p.text);
      else if (p.text) textParts.push(p.text);
      if (p.functionCall) {
        toolCalls.push({
          id: crypto.randomUUID(),
          name: p.functionCall.name,
          args: p.functionCall.args || {},
        });
      }
    }
    return {
      text: textParts.join('\n'),
      thoughtText: thoughtParts.length > 0 ? thoughtParts.join('\n') : undefined,
      toolCalls,
      rawGeminiParts: parts.length > 0 ? parts : undefined,
    };
  }

  private async callOllama(
    config: AiConfig,
    systemPrompt: string,
    history: InternalHistoryItem[],
    abortSignal?: AbortSignal
  ): Promise<ModelTurnResult> {
    const base = (config.baseUrl || 'http://localhost:11434').replace(/\/$/, '');
    const messages: unknown[] = [{ role: 'system', content: systemPrompt }];
    for (const item of history) {
      if (item.role === 'user') {
        messages.push({ role: 'user', content: item.content });
      } else if (item.role === 'assistant') {
        messages.push({
          role: 'assistant',
          content: item.content || '',
          ...(item.toolCalls?.length
            ? {
                tool_calls: item.toolCalls.map((tc) => ({
                  function: { name: tc.name, arguments: tc.args },
                })),
              }
            : {}),
        });
      } else if (item.role === 'tool') {
        messages.push({ role: 'tool', content: item.content });
      }
    }

    const res = await this.fetchWithTimeout(
      `${base}/api/chat`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: config.model || 'llama3.1:8b',
          stream: false,
          options: { temperature: config.temperature },
          messages,
          tools: TOOL_SCHEMAS.map((t) => ({
            type: 'function',
            function: { name: t.name, description: t.description, parameters: t.parameters },
          })),
        }),
      },
      abortSignal,
      180000
    );

    if (!res.ok) {
      const txt = await res.text();
      throw new ProviderHttpError('Ollama', res.status, txt, `${base}/api/chat`);
    }

    const data = (await res.json()) as {
      message?: {
        content?: string;
        tool_calls?: Array<{ function?: { name?: string; arguments?: Record<string, unknown> } }>;
      };
    };
    const toolCalls = (data.message?.tool_calls ?? []).map((tc) => ({
      id: crypto.randomUUID(),
      name: tc.function?.name || '',
      args: tc.function?.arguments || {},
    }));
    return { text: data.message?.content || '', toolCalls };
  }
}
