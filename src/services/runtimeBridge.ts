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
    platformLabel = `Web Workspace · ${navigator.platform}`;
  }

  return {
    runtime: isElectron ? 'electron' : 'web',
    supportsDirectoryPicker,
    platformLabel,
  };
}

export async function importLocalDirectoryFiles(): Promise<File[]> {
  if (window.electronAPI) {
    const selected = await window.electronAPI.selectDirectory();
    if (!selected) return [];
    const collected: File[] = [];

    const visit = async (relativeDir: string) => {
      const entries = await window.electronAPI!.listDirectory(relativeDir);
      for (const entry of entries) {
        const relativePath = relativeDir
          ? `${relativeDir}/${entry.name}`
          : entry.name;
        if (entry.isDirectory) {
          await visit(relativePath);
          continue;
        }

        const bytes = await window.electronAPI!.readFile(relativePath);
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        collected.push(
          new File([copy.buffer], relativePath.replaceAll('\\', '/'), {
            lastModified: entry.modifiedAt,
          }),
        );
      }
    };

    await visit('');
    return collected;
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

export async function getSavedGeminiApiKey(): Promise<string | null> {
  return window.electronAPI ? window.electronAPI.getGeminiApiKey() : null;
}

export async function saveGeminiApiKey(apiKey: string): Promise<void> {
  if (window.electronAPI) {
    await window.electronAPI.saveGeminiApiKey(apiKey);
  }
}

export async function clearGeminiApiKey(): Promise<void> {
  if (window.electronAPI) {
    await window.electronAPI.clearGeminiApiKey();
  }
}
