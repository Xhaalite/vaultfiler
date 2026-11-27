import React, { useState } from 'react';
import { Lock, X } from 'lucide-react';
import { evaluatePassphraseStrength } from '../services/cryptoService';

interface PassphraseModalProps {
  open: boolean;
  hasCanary: boolean;
  onClose: () => void;
  onSubmitPassphrase: (passphrase: string, isNewOrReset: boolean) => Promise<boolean>;
}

export const PassphraseModal: React.FC<PassphraseModalProps> = ({
  open,
  hasCanary,
  onClose,
  onSubmitPassphrase,
}) => {
  const [passphrase, setPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');
  const [resetMode, setResetMode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  const isCreating = !hasCanary || resetMode;
  const strength = evaluatePassphraseStrength(passphrase);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (passphrase.length < 12) {
      setError('Passphrase must be at least 12 characters.');
      return;
    }
    if (isCreating && passphrase !== confirmPassphrase) {
      setError('Passphrases do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const ok = await onSubmitPassphrase(passphrase, isCreating);
      if (!ok) {
        setError('Incorrect master passphrase for this vault.');
        return;
      }
      setPassphrase('');
      setConfirmPassphrase('');
      setResetMode(false);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-md max-h-[90dvh] rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-lg overflow-hidden flex flex-col">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-slate-700 dark:text-slate-200" />
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              {isCreating ? 'Set Master Vault Passphrase' : 'Unlock Vault Key'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
          <p className="text-xs text-slate-600 dark:text-slate-400">
            {isCreating
              ? 'Your passphrase derives an AES-256-GCM key locally via PBKDF2-SHA256 (310,000 iterations). It is never written to disk or sent to any server.'
              : 'Enter your master passphrase to unlock AES-256-GCM encryption, decryption, and encrypted cloud sync in memory.'}
          </p>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Master Passphrase
            </label>
            <input
              type="password"
              autoFocus
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              placeholder="Enter strong passphrase..."
              className="w-full px-3 py-2 text-sm rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            {isCreating && passphrase && (
              <div className="mt-1.5 flex items-center justify-between text-xs">
                <span className="text-slate-500 dark:text-slate-400">Strength</span>
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  {strength.label}
                </span>
              </div>
            )}
          </div>

          {isCreating && (
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Confirm Passphrase
              </label>
              <input
                type="password"
                value={confirmPassphrase}
                onChange={(e) => setConfirmPassphrase(e.target.value)}
                placeholder="Re-enter passphrase..."
                className="w-full px-3 py-2 text-sm rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          )}

          {error && (
            <p className="text-xs text-red-600 dark:text-red-400 font-medium">{error}</p>
          )}

          <div className="flex items-center justify-between pt-2">
            {hasCanary ? (
              <button
                type="button"
                onClick={() => {
                  setResetMode((v) => !v);
                  setError(null);
                }}
                className="text-xs text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
              >
                {resetMode ? 'Back to Unlock' : 'Create New Key'}
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3.5 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 text-xs font-semibold rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 disabled:opacity-50 cursor-pointer"
              >
                {submitting ? 'Deriving Key...' : isCreating ? 'Initialize Key' : 'Unlock'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
