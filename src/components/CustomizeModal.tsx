import React, { useEffect, useState } from 'react';
import { KeyRound, Monitor, Moon, Sun, Trash2, X } from 'lucide-react';
import { AccentPalette, ExplorerViewMode, TableDensity, ThemeMode, UISettings } from '../types/vault';

interface CustomizeModalProps {
  open: boolean;
  settings: UISettings;
  onUpdate: (next: UISettings) => void;
  hasGeminiApiKey: boolean;
  secureKeyStorage: boolean;
  onSaveGeminiApiKey: (apiKey: string) => Promise<void>;
  onRemoveGeminiApiKey: () => Promise<void>;
  onClose: () => void;
}

export const CustomizeModal: React.FC<CustomizeModalProps> = ({
  open,
  settings,
  onUpdate,
  hasGeminiApiKey,
  secureKeyStorage,
  onSaveGeminiApiKey,
  onRemoveGeminiApiKey,
  onClose,
}) => {
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [secretBusy, setSecretBusy] = useState(false);
  const [secretError, setSecretError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setApiKeyInput('');
      setSecretError(null);
    }
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-lg max-h-[90vh] rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-lg overflow-hidden flex flex-col">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
            Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 text-xs overflow-y-auto">
          {/* Theme */}
          <div>
            <div className="font-semibold text-slate-700 dark:text-slate-200 mb-2">
              Color Theme
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'light', label: 'Light', icon: Sun },
                  { id: 'dark', label: 'Dark', icon: Moon },
                  { id: 'system', label: 'System', icon: Monitor },
                ] as Array<{ id: ThemeMode; label: string; icon: typeof Sun }>
              ).map((opt) => {
                const Icon = opt.icon;
                const active = settings.theme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdate({ ...settings, theme: opt.id })}
                    className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-md border font-medium cursor-pointer ${
                      active
                        ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Accent Color */}
          <div>
            <div className="font-semibold text-slate-700 dark:text-slate-200 mb-2">
              Primary Action Accent
            </div>
            <div className="grid grid-cols-4 gap-2">
              {(
                [
                  { id: 'cobalt', label: 'Cobalt', swatch: 'bg-blue-600' },
                  { id: 'emerald', label: 'Emerald', swatch: 'bg-emerald-600' },
                  { id: 'indigo', label: 'Indigo', swatch: 'bg-indigo-600' },
                  { id: 'amber', label: 'Amber', swatch: 'bg-amber-600' },
                ] as Array<{ id: AccentPalette; label: string; swatch: string }>
              ).map((opt) => {
                const active = settings.accent === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdate({ ...settings, accent: opt.id })}
                    className={`flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-md border font-medium cursor-pointer ${
                      active
                        ? 'border-slate-900 dark:border-slate-100 bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <span className={`w-2.5 h-2.5 rounded-sm ${opt.swatch}`} />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Row Density */}
          <div>
            <div className="font-semibold text-slate-700 dark:text-slate-200 mb-2">
              Table Density
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(['compact', 'comfortable'] as TableDensity[]).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => onUpdate({ ...settings, density: d })}
                  className={`px-3 py-2 rounded-md border capitalize font-medium cursor-pointer ${
                    settings.density === d
                      ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>

          {/* Default View */}
          <div>
            <div className="font-semibold text-slate-700 dark:text-slate-200 mb-2">
              Default Explorer View
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(['table', 'grid'] as ExplorerViewMode[]).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => onUpdate({ ...settings, defaultView: v })}
                  className={`px-3 py-2 rounded-md border capitalize font-medium cursor-pointer ${
                    settings.defaultView === v
                      ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>

          {/* Show SHA-256 Checksum */}
          <label className="flex items-center justify-between pt-1 cursor-pointer">
            <span className="font-medium text-slate-700 dark:text-slate-200">
              Show SHA-256 Digest Column in Explorer
            </span>
            <input
              type="checkbox"
              checked={settings.showChecksums}
              onChange={(e) => onUpdate({ ...settings, showChecksums: e.target.checked })}
            />
          </label>

          <section className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-100">
              <KeyRound className="w-4 h-4" />
              <h3>Secrets</h3>
            </div>
            <p className="text-slate-600 dark:text-slate-400">
              Add your own Google Gemini API key to enable the AI assistant. It is sent through the
              local VaultFiler server to Google only when you use chat.
            </p>
            <label htmlFor="gemini-api-key" className="block font-medium text-slate-700 dark:text-slate-300">
              Gemini API key
            </label>
            <input
              id="gemini-api-key"
              type="password"
              value={apiKeyInput}
              onChange={(event) => setApiKeyInput(event.target.value)}
              autoComplete="new-password"
              maxLength={512}
              placeholder={hasGeminiApiKey ? 'Saved key (enter a new key to replace)' : 'Paste your API key'}
              className="w-full px-3 py-2 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {hasGeminiApiKey
                ? secureKeyStorage
                  ? 'A key is saved in encrypted operating-system storage.'
                  : 'A key is active for this app session only; it is not saved to disk.'
                : 'No API key configured.'}
            </p>
            {secretError && <p role="alert" className="text-red-600 dark:text-red-400">{secretError}</p>}
            <div className="flex justify-end gap-2">
              {hasGeminiApiKey && (
                <button
                  type="button"
                  disabled={secretBusy}
                  onClick={() => {
                    setSecretBusy(true);
                    setSecretError(null);
                    void onRemoveGeminiApiKey()
                      .catch((error: unknown) => setSecretError(error instanceof Error ? error.message : 'Unable to remove API key.'))
                      .finally(() => setSecretBusy(false));
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 disabled:opacity-50 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remove key
                </button>
              )}
              <button
                type="button"
                disabled={secretBusy || apiKeyInput.trim().length < 20}
                onClick={() => {
                  setSecretBusy(true);
                  setSecretError(null);
                  void onSaveGeminiApiKey(apiKeyInput)
                    .then(() => setApiKeyInput(''))
                    .catch((error: unknown) => setSecretError(error instanceof Error ? error.message : 'Unable to save API key.'))
                    .finally(() => setSecretBusy(false));
                }}
                className="px-3 py-1.5 font-semibold rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 disabled:opacity-50 cursor-pointer"
              >
                {secretBusy ? 'Saving…' : hasGeminiApiKey ? 'Replace key' : 'Save key'}
              </button>
            </div>
          </section>
        </div>

        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-semibold rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
