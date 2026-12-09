const { app, safeStorage } = require('electron');
const { writeFile } = require('node:fs/promises');
const path = require('node:path');

const profile = process.env.VAULTFILER_SMOKE_PROFILE;
if (!profile || process.env.VAULTFILER_SMOKE_PHASE !== 'seed') {
  throw new Error('Use npm run test:electron with VAULTFILER_LEGACY_ELECTRON set to an Electron 45 executable.');
}
app.setPath('userData', profile);
app.setAppPath(path.resolve(__dirname, '..'));

// Deliberately write the released build's ciphertext format under the older runtime.
app.whenReady().then(async () => {
  if (!safeStorage.isEncryptionAvailable() || safeStorage.getSelectedStorageBackend?.() === 'basic_text') {
    throw new Error('The legacy runtime requires secure operating-system storage.');
  }
  await writeFile(path.join(profile, 'gemini-api-key.bin'),
    safeStorage.encryptString('synthetic-legacy-key-never-sent'), { flag: 'wx', mode: 0o600 });
  app.exit(0);
}).catch((error) => {
  console.error(error);
  app.exit(1);
});
