import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('electronAPI', {
  importDirectory: () => ipcRenderer.invoke('vault:importDirectory'),
  hasGeminiApiKey: () => ipcRenderer.invoke('secrets:hasGeminiApiKey'),
  saveGeminiApiKey: () => ipcRenderer.invoke('secrets:saveGeminiApiKey'),
  clearGeminiApiKey: () => ipcRenderer.invoke('secrets:clearGeminiApiKey'),
});
