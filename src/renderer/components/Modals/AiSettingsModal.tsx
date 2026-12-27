import React, { useEffect, useId, useRef, useState } from 'react';
import { Bot, Loader2, RefreshCw, Shield, X } from 'lucide-react';
import type {
  AiAutonomyMode,
  AiConfig,
  AiProviderType,
} from '../../../shared/types';

interface AiSettingsModalProps {
  open: boolean;
  config: AiConfig;
  onClose: () => void;
  onSaved: (cfg: AiConfig) => void;
}

const PROVIDER_DEFAULTS: Record<AiProviderType, { baseUrl: string; model: string; placeholderKey: string }> = {
  ollama: {
    baseUrl: 'http://localhost:11434',
    model: 'llama3.1:8b',
    placeholderKey: 'Non requis pour Ollama local',
  },
  openai: {
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    placeholderKey: 'sk-...',
  },
  anthropic: {
    baseUrl: 'https://api.anthropic.com',
    model: 'claude-sonnet-4-20250514',
    placeholderKey: 'sk-ant-...',
  },
  gemini: {
    baseUrl: 'https://generativelanguage.googleapis.com',
    model: 'gemini-2.5-flash',
    placeholderKey: 'AIza...',
  },
};

export const AiSettingsModal: React.FC<AiSettingsModalProps> = ({
  open,
  config,
  onClose,
  onSaved,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  const [provider, setProvider] = useState<AiProviderType>(config.provider);
  const [baseUrl, setBaseUrl] = useState(config.baseUrl);
  const [model, setModel] = useState(config.model);
  const [apiKey, setApiKey] = useState('');
  const [autonomyMode, setAutonomyMode] = useState<AiAutonomyMode>(config.autonomyMode);
  const [maxSteps, setMaxSteps] = useState(String(config.maxSteps || 10));
  const [ollamaModels, setOllamaModels] = useState<string[]>([]);
  const [fetchingOllama, setFetchingOllama] = useState(false);
  const [ollamaError, setOllamaError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setProvider(config.provider);
      setBaseUrl(config.baseUrl || PROVIDER_DEFAULTS[config.provider].baseUrl);
      setModel(config.model || PROVIDER_DEFAULTS[config.provider].model);
      setApiKey('');
      setAutonomyMode(config.autonomyMode);
      setMaxSteps(String(config.maxSteps || 10));
      setOllamaError('');
    }
  }, [open, config]);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) dlg.showModal();
    else if (!open && dlg.open) dlg.close();
  }, [open]);

  const handleProviderChange = (next: AiProviderType) => {
    setProvider(next);
    setBaseUrl(PROVIDER_DEFAULTS[next].baseUrl);
    setModel(PROVIDER_DEFAULTS[next].model);
    setApiKey('');
    setOllamaError('');
  };

  const handleDetectOllama = async () => {
    setFetchingOllama(true);
    setOllamaError('');
    try {
      const models = await window.termind.listOllamaModels(baseUrl);
      setOllamaModels(models);
      if (models.length > 0 && !models.includes(model)) {
        setModel(models[0]);
      }
      if (models.length === 0) {
        setOllamaError('Aucun modèle trouvé. Lancez par exemple : ollama pull llama3.1:8b');
      }
    } catch (err) {
      setOllamaError(`Ollama injoignable sur ${baseUrl} (${err instanceof Error ? err.message : String(err)})`);
    } finally {
      setFetchingOllama(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const saved = await window.termind.saveAiConfig({
        provider,
        baseUrl,
        model,
        apiKey: apiKey.trim() || undefined,
        autonomyMode,
        temperature: 0.2,
        maxSteps: Number.parseInt(maxSteps, 10) || 10,
      });
      onSaved(saved);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="termind-dialog"
      aria-labelledby={titleId}
      {...({ closedby: 'closerequest' } as Record<string, string>)}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="dialog-head">
        <h1 id={titleId}>
          <Bot size={16} color="var(--ai-accent)" aria-hidden="true" />
          Configuration du Copilote IA
        </h1>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer">
          <X size={15} />
        </button>
      </div>

      <form onSubmit={handleSubmit}>
        <div className="dialog-body">
          <div className="form-grid">
            <div className="field full">
              <label htmlFor="ai-provider">Fournisseur IA</label>
              <select
                id="ai-provider"
                className="input-box"
                value={provider}
                onChange={(e) => handleProviderChange(e.target.value as AiProviderType)}
              >
                <option value="ollama">Ollama (Local — 100% privé, gratuit)</option>
                <option value="openai">OpenAI / API Compatible (OpenRouter, Groq, Mistral, LM Studio...)</option>
                <option value="anthropic">Anthropic Claude</option>
                <option value="gemini">Google Gemini</option>
              </select>
            </div>

            <div className="field full">
              <label htmlFor="ai-url">URL de l’endpoint API</label>
              <input
                id="ai-url"
                className="input-box mono"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                required
              />
            </div>

            <div className="field full">
              <label htmlFor="ai-model">Modèle (avec support d’appels d’outils recommandé)</label>
              <div style={{ display: 'flex', gap: 6 }}>
                {provider === 'ollama' && ollamaModels.length > 0 ? (
                  <select
                    id="ai-model"
                    className="input-box mono"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                  >
                    {ollamaModels.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id="ai-model"
                    className="input-box mono"
                    value={model}
                    onChange={(e) => setModel(e.target.value)}
                    required
                  />
                )}
                {provider === 'ollama' && (
                  <button
                    type="button"
                    className="btn"
                    onClick={handleDetectOllama}
                    disabled={fetchingOllama}
                  >
                    {fetchingOllama ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />}
                    Détecter
                  </button>
                )}
              </div>
              {ollamaError && (
                <span style={{ fontSize: 11.5, color: 'var(--warn)' }}>{ollamaError}</span>
              )}
            </div>

            {provider !== 'ollama' && (
              <div className="field full">
                <label htmlFor="ai-key">
                  Clé API (stockée chiffrée via DPAPI){' '}
                  {config.provider === provider && config.hasApiKey ? '— déjà configurée' : ''}
                </label>
                <input
                  id="ai-key"
                  type="password"
                  className="input-box mono"
                  placeholder={
                    config.provider === provider && config.hasApiKey
                      ? '•••••••• (laisser vide pour conserver)'
                      : PROVIDER_DEFAULTS[provider].placeholderKey
                  }
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                />
              </div>
            )}

            <div className="field">
              <label htmlFor="ai-autonomy">Niveau d’autonomie par défaut</label>
              <select
                id="ai-autonomy"
                className="input-box"
                value={autonomyMode}
                onChange={(e) => setAutonomyMode(e.target.value as AiAutonomyMode)}
              >
                <option value="hybrid">Hybride (diagnostic auto, actions validées)</option>
                <option value="strict">Validation stricte (tout approuver)</option>
                <option value="autopilot">Autopilote (sauf actions critiques)</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="ai-steps">Étapes max par requête</label>
              <input
                id="ai-steps"
                type="number"
                min={1}
                max={25}
                className="input-box mono"
                value={maxSteps}
                onChange={(e) => setMaxSteps(e.target.value)}
              />
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              gap: 8,
              alignItems: 'flex-start',
              padding: '9px 11px',
              borderRadius: 8,
              background: 'rgba(129, 140, 248, 0.08)',
              border: '1px solid rgba(129, 140, 248, 0.25)',
              fontSize: 11.5,
              color: 'var(--text-secondary)',
            }}
          >
            <Shield size={15} color="var(--ai-accent)" style={{ flexShrink: 0, marginTop: 1 }} />
            <span>
              Garde-fou actif dans tous les modes : les commandes critiques (<code>rm -rf /</code>,{' '}
              <code>mkfs</code>, <code>reboot</code>, arrêt SSH/pare-feu, fichiers critiques <code>/etc/shadow</code>)
              exigent toujours votre validation explicite.
            </span>
          </div>
        </div>

        <div className="dialog-foot">
          <button type="button" className="btn" onClick={onClose}>
            Annuler
          </button>
          <button type="submit" className="btn btn-ai" disabled={saving}>
            {saving ? 'Enregistrement...' : 'Enregistrer la configuration IA'}
          </button>
        </div>
      </form>
    </dialog>
  );
};
