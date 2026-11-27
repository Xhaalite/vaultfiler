import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Eraser,
  Send,
  Shield,
  Square,
  X,
} from 'lucide-react';
import { VaultFile, VaultFolder } from '../types/vault';

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  error?: boolean;
}

interface AssistantSidebarProps {
  open: boolean;
  files: VaultFile[];
  folders: VaultFolder[];
  focusedFile: VaultFile | null;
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
  files,
  folders,
  focusedFile,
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
  const [shareWorkspaceContext, setShareWorkspaceContext] = useState(true);
  const [streaming, setStreaming] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streaming]);

  const folderMap = useMemo(() => new Map(folders.map((f) => [f.id, f.name])), [folders]);

  if (!open) return null;

  const buildSanitizedContext = () => {
    if (!shareWorkspaceContext) return undefined;

    return {
      totalFiles: files.length,
      encryptedCount: files.filter((f) => f.encryptionStatus === 'encrypted').length,
      folders: folders.map((f) => f.name),
      focusedFile: focusedFile
        ? {
            name: focusedFile.name,
            category: focusedFile.category,
            tags: focusedFile.tags,
            encrypted: focusedFile.encryptionStatus === 'encrypted',
            excerpt:
              focusedFile.encryptionStatus === 'encrypted'
                ? undefined
                : focusedFile.ocrText || focusedFile.textExcerpt,
          }
        : null,
      files: files.slice(0, 60).map((f) => ({
        name: f.name,
        folder: f.folderId ? folderMap.get(f.folderId) || 'Folder' : 'Root',
        category: f.category,
        size: f.size,
        tags: f.tags,
        encrypted: f.encryptionStatus === 'encrypted',
        excerpt:
          f.encryptionStatus === 'encrypted'
            ? undefined
            : (f.ocrText || f.textExcerpt || '').slice(0, 400) || undefined,
      })),
    };
  };

  const sendMessage = async (textOverride?: string) => {
    const prompt = (textOverride ?? input).trim();
    if (!prompt || streaming) return;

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
        body: JSON.stringify({
          messages: nextHistory
            .filter((m) => !m.error && m.id !== 'welcome')
            .map((m) => ({ role: m.role, text: m.text })),
          workspaceContext: buildSanitizedContext(),
        }),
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
    <aside className="w-80 xl:w-96 shrink-0 border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Bot className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
            Gemini Assistant
          </h2>
        </div>

        <div className="flex items-center gap-1">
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
      <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/50 space-y-1.5">
        <label className="flex items-center justify-between gap-2 text-xs cursor-pointer">
          <span className="font-medium text-slate-700 dark:text-slate-200">
            Share Non-Encrypted File Context
          </span>
          <input
            type="checkbox"
            checked={shareWorkspaceContext}
            onChange={(e) => setShareWorkspaceContext(e.target.checked)}
          />
        </label>
        <div className="flex items-start gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          <Shield className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          <span>
            {shareWorkspaceContext
              ? 'AES-256-GCM encrypted payloads and passphrases are always excluded.'
              : 'Context sharing off. Chatting in private general-assistant mode.'}
          </span>
        </div>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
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
        <div className="px-4 pb-2 flex flex-wrap gap-1.5">
          {QUICK_PROMPTS.map((q) => (
            <button
              key={q}
              type="button"
              disabled={streaming}
              onClick={() => sendMessage(q)}
              className="text-left px-2.5 py-1 text-[11px] rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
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
        className="p-3 border-t border-slate-200 dark:border-slate-800 flex items-end gap-2 bg-white dark:bg-slate-900"
      >
        <textarea
          rows={2}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void sendMessage();
            }
          }}
          placeholder="Ask about your files or anything else..."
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
            disabled={!input.trim()}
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
