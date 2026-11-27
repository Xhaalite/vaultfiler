import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('electronAPI', {
  getSystemInfo: () => ipcRenderer.invoke('vault:getSystemInfo'),
  selectDirectory: () => ipcRenderer.invoke('vault:selectDirectory'),
  listDirectory: (relativeDir?: string) => ipcRenderer.invoke('vault:listDirectory', relativeDir),
  readFile: (relativePath: string) => ipcRenderer.invoke('vault:readFile', relativePath),
  writeFile: (relativePath: string, data: Uint8Array) =>
    ipcRenderer.invoke('vault:writeFile', relativePath, data),
  deleteFile: (relativePath: string) => ipcRenderer.invoke('vault:deleteFile', relativePath),
  getGeminiApiKey: () => ipcRenderer.invoke('secrets:getGeminiApiKey'),
  saveGeminiApiKey: (apiKey: string) => ipcRenderer.invoke('secrets:saveGeminiApiKey', apiKey),
  clearGeminiApiKey: () => ipcRenderer.invoke('secrets:clearGeminiApiKey'),
});
