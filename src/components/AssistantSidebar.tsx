import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Eraser,
  KeyRound,
  Send,
  Shield,
  Square,
  X,
} from 'lucide-react';
import { VaultFile } from '../types/vault';
import { buildAssistantRequest, previewDocumentContext } from '../services/assistantContext';

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  error?: boolean;
}

interface AssistantSidebarProps {
  open: boolean;
  focusedFile: VaultFile | null;
  geminiConfigured: boolean;
  onOpenSettings: () => void;
  onClose: () => void;
}

function renderSafeFormattedText(text: string): React.ReactNode {
  const blocks = text.split(/(```[\s\S]*?```)/g);
  return blocks.map((block, bIdx) => {
    if (block.startsWith('```') && block.endsWith('```')) {
      const inner = block.slice(3, -3).replace(/^[a-zA-Z0-9_-]+\n/, '');
      return (
        <pre
          key={bIdx}
          className="my-2 p-2.5 rounded-md bg-slate-900 text-slate-100 dark:bg-slate-950 border border-slate-700 font-mono text-[11px] overflow-x-auto whitespace-pre-wrap"
        >
          {inner}
        </pre>
      );
    }

    const lines = block.split('\n');
    return (
      <div key={bIdx} className="space-y-1">
        {lines.map((line, lIdx) => {
          if (!line.trim()) {
            return <div key={lIdx} className="h-1" />;
          }
          const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
          return (
            <p key={lIdx} className="leading-relaxed">
              {parts.map((part, pIdx) => {
                if (part.startsWith('**') && part.endsWith('**')) {
                  return (
                    <strong key={pIdx} className="font-semibold text-slate-950 dark:text-white">
                      {part.slice(2, -2)}
                    </strong>
                  );
                }
                if (part.startsWith('`') && part.endsWith('`')) {
                  return (
                    <code
                      key={pIdx}
                      className="px-1 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 font-mono text-[11px]"
                    >
                      {part.slice(1, -1)}
                    </code>
                  );
                }
                return <React.Fragment key={pIdx}>{part}</React.Fragment>;
              })}
            </p>
          );
        })}
      </div>
    );
  });
}

const QUICK_PROMPTS = [
  'Summarize my workspace files & suggest tags',
  'Which images still need OCR indexing?',
  'Explain how VaultFiler secures encrypted files',
];

export const AssistantSidebar: React.FC<AssistantSidebarProps> = ({
  open,
  focusedFile,
  geminiConfigured,
  onOpenSettings,
  onClose,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'model',
      text: 'Hello! I am your VaultFiler AI assistant powered by Gemini. Ask me to help organize, tag, or analyze your non-encrypted files, or ask me anything in general.',
    },
  ]);
  const [input, setInput] = useState('');
  const [approvedFile, setApprovedFile] = useState<VaultFile | null>(null);
  const [streaming, setStreaming] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streaming]);

  useEffect(() => {
    setApprovedFile(null);
  }, [open, focusedFile]);

  if (!open) return null;

  const preview = previewDocumentContext(focusedFile);
  const shareWorkspaceContext = Boolean(preview && approvedFile === focusedFile);

  const sendMessage = async (textOverride?: string) => {
    const prompt = (textOverride ?? input).trim();
    if (!prompt || streaming || !geminiConfigured) return;

    const request = buildAssistantRequest(prompt, focusedFile, approvedFile);
    setApprovedFile(null);

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: prompt,
    };
    const assistantId = `m_${Date.now() + 1}`;
    const placeholderMsg: ChatMessage = {
      id: assistantId,
      role: 'model',
      text: '',
    };

    const nextHistory = [...messages, userMsg];
    setMessages([...nextHistory, placeholderMsg]);
    if (!textOverride) setInput('');
    setStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const response = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify(request),
      });

      if (!response.ok) {
        let errorMsg = 'Unable to reach Gemini assistant.';
        try {
          const errBody = (await response.json()) as { error?: string };
          if (errBody.error) errorMsg = errBody.error;
        } catch {
          // ignore
        }
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId ? { ...m, text: errorMsg, error: true } : m,
          ),
        );
        return;
      }

      const reader = response.body?.getReader();
      if (!reader) {
        throw new Error('Streaming response body unavailable.');
      }

      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const jsonText = line.slice(5).trim();
          if (!jsonText) continue;
          try {
            const parsed = JSON.parse(jsonText) as {
              text?: string;
              error?: string;
              done?: boolean;
            };
            if (parsed.error) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? { ...m, text: parsed.error || 'AI error.', error: true }
                    : m,
                ),
              );
            } else if (parsed.text) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId ? { ...m, text: m.text + parsed.text } : m,
                ),
              );
            }
          } catch {
            // ignore incomplete chunk JSON
          }
        }
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        const msg = err instanceof Error ? err.message : 'Request failed.';
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, text: msg, error: true } : m)),
        );
      }
    } finally {
      setStreaming(false);
      abortRef.current = null;
    }
  };

  return (
    <aside className="absolute inset-y-0 right-0 z-40 w-full max-w-sm shrink-0 border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-hidden 2xl:relative 2xl:inset-auto 2xl:z-auto 2xl:w-96">
      {/* Header */}
      <div className="shrink-0 px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Bot className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
            Gemini Assistant
          </h2>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            title="Configure Gemini API key in Settings > Secrets"
            aria-label="Configure Gemini API key"
            onClick={onOpenSettings}
            className={`p-1.5 rounded cursor-pointer ${
              geminiConfigured
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-amber-600 dark:text-amber-400'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title="Clear chat history"
            onClick={() =>
              setMessages([
                {
                  id: 'welcome',
                  role: 'model',
                  text: 'Conversation cleared. How can I help with your files or general questions?',
                },
              ])
            }
            className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded cursor-pointer"
          >
            <Eraser className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI assistant"
            className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Zero-Knowledge Privacy Guardrail Bar */}
      <div className="shrink-0 px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/50 space-y-1.5">
        <label className="flex items-center justify-between gap-2 text-xs cursor-pointer">
          <span className="font-medium text-slate-700 dark:text-slate-200">
            Share focused file name and excerpt for the next message
          </span>
          <input
            type="checkbox"
            disabled={!preview || streaming}
            checked={shareWorkspaceContext}
            onChange={(e) => setApprovedFile(e.target.checked ? focusedFile : null)}
          />
        </label>
        <div className="flex items-start gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          <Shield className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          <span>
            {shareWorkspaceContext && preview
              ? `${preview.name}: ${preview.excerpt || '(no excerpt)'}`
              : 'Only your next message is sent to Gemini.'}
          </span>
        </div>
      </div>

      {/* Messages */}
      {!geminiConfigured && (
        <div className="mx-3 mt-3 min-w-0 p-3 rounded-md border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-xs leading-relaxed break-words text-amber-900 dark:text-amber-200">
          <p className="font-semibold">Set up Gemini to start chatting</p>
          <p className="mt-1">Add your API key under Settings &gt; Secrets.</p>
          <button
            type="button"
            onClick={onOpenSettings}
            className="mt-2 px-2.5 py-1.5 rounded bg-amber-700 text-white font-semibold hover:bg-amber-800 cursor-pointer"
          >
            Open Settings
          </button>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto p-4 space-y-3">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex flex-col ${
              msg.role === 'user' ? 'items-end' : 'items-start'
            }`}
          >
            <div
              className={`max-w-[92%] rounded-lg px-3.5 py-2.5 text-xs ${
                msg.role === 'user'
                  ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                  : msg.error
                    ? 'border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
                    : 'border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200'
              }`}
            >
              {msg.text ? (
                msg.role === 'user' ? (
                  <p className="whitespace-pre-wrap">{msg.text}</p>
                ) : (
                  renderSafeFormattedText(msg.text)
                )
              ) : (
                <span className="text-slate-400">Thinking…</span>
              )}
            </div>
          </div>
        ))}
        <div ref={endRef} />
      </div>

      {/* Quick Prompts */}
      {messages.length <= 2 && (
        <div className="shrink-0 px-4 pb-2 flex flex-nowrap sm:flex-wrap gap-1.5 overflow-x-auto sm:overflow-visible overscroll-x-contain">
          {QUICK_PROMPTS.map((q) => (
            <button
              key={q}
              type="button"
              disabled={streaming || !geminiConfigured}
              onClick={() => sendMessage(q)}
              className="max-w-[80vw] sm:max-w-none shrink-0 text-left px-2.5 py-1 text-[11px] rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer truncate"
            >
              {q}
            </button>
          ))}
        </div>
      )}

      {/* Input Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage();
        }}
        className="shrink-0 p-3 border-t border-slate-200 dark:border-slate-800 flex items-end gap-2 bg-white dark:bg-slate-900"
      >
        <textarea
          rows={2}
          disabled={!geminiConfigured}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void sendMessage();
            }
          }}
          placeholder={geminiConfigured ? 'Ask about your files or anything else...' : 'Add your Gemini API key in Settings to chat'}
          className="flex-1 px-3 py-2 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 resize-none focus:outline-none focus:ring-2 focus:ring-blue-500"
        />

        {streaming ? (
          <button
            type="button"
            onClick={() => abortRef.current?.abort()}
            title="Stop response"
            className="p-2.5 rounded-md bg-red-600 text-white hover:bg-red-700 cursor-pointer shrink-0"
          >
            <Square className="w-3.5 h-3.5" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!input.trim() || !geminiConfigured}
            title="Send message"
            className="p-2.5 rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 disabled:opacity-40 cursor-pointer shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        )}
      </form>
    </aside>
  );
};
