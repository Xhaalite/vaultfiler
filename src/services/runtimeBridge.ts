export interface RuntimeCapabilities {
  runtime: 'electron' | 'web';
  supportsDirectoryPicker: boolean;
  platformLabel: string;
}

export function detectRuntimeCapabilities(): RuntimeCapabilities {
  const isElectron = typeof window !== 'undefined' && Boolean(window.electronAPI);
  const supportsDirectoryPicker =
    typeof window !== 'undefined' && (isElectron || typeof window.showDirectoryPicker === 'function');

  let platformLabel = 'Browser Local Sandbox (IndexedDB + Web Crypto)';
  if (isElectron) {
    platformLabel = 'Electron Desktop Shell (Sandboxed IPC)';
  } else if (typeof navigator !== 'undefined' && navigator.platform) {
    platformLabel = `Web Workspace Â· ${navigator.platform}`;
  }

  return {
    runtime: isElectron ? 'electron' : 'web',
    supportsDirectoryPicker,
    platformLabel,
  };
}

export async function importLocalDirectoryFiles(): Promise<File[]> {
  if (window.electronAPI) {
    const files = await window.electronAPI.importDirectory();
    return files.map(({ name, data, modifiedAt }) => new File(
      [new Uint8Array(data)],
      name,
      { lastModified: modifiedAt },
    ));
  }

  if (typeof window.showDirectoryPicker === 'function') {
    const dirHandle = await window.showDirectoryPicker();
    const collected: File[] = [];
    for await (const [, handle] of (
      dirHandle as unknown as AsyncIterable<[string, FileSystemHandle]>
    )) {
      if (handle.kind === 'file') {
        const fileHandle = handle as FileSystemFileHandle;
        const file = await fileHandle.getFile();
        collected.push(file);
      }
    }
    return collected;
  }

  return [];
}

export async function getGeminiKeyStatus(): Promise<boolean> {
  if (window.electronAPI) return window.electronAPI.hasGeminiApiKey();
  const response = await fetch('/api/ai/status');
  if (!response.ok) return false;
  return (await response.json()).configured === true;
}

export async function saveGeminiApiKey(): Promise<boolean> {
  if (!window.electronAPI) throw new Error('Configure the Gemini key in the local server environment.');
  return window.electronAPI.saveGeminiApiKey();
}

export async function clearGeminiApiKey(): Promise<void> {
  if (window.electronAPI) {
    await window.electronAPI.clearGeminiApiKey();
  }
}
