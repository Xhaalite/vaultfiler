const { spawn } = require('node:child_process');
const { mkdtemp, rm } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

async function main() {
  const profile = await mkdtemp(path.join(os.tmpdir(), 'vaultfiler-electron-security-'));
  try {
    const env = { ...process.env, VAULTFILER_SMOKE_PROFILE: profile };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.GEMINI_API_KEY;
    delete env.NODE_OPTIONS;
    const electron = process.env.VAULTFILER_SMOKE_ELECTRON || require('electron');
    const legacyElectron = process.env.VAULTFILER_LEGACY_ELECTRON;
    async function run(executable, fixture, phase) {
      const child = spawn(executable, [path.join(__dirname, fixture)], {
        env: { ...env, VAULTFILER_SMOKE_PHASE: phase }, stdio: 'inherit', windowsHide: true,
      });
      const timeout = setTimeout(() => child.kill(), 25_000);
      try {
        const code = await new Promise((resolve, reject) => {
          child.once('error', reject);
          child.once('close', resolve);
        });
        if (code !== 0) throw new Error(`Electron smoke phase "${phase}" failed (exit ${code}).`);
      } finally {
        clearTimeout(timeout);
      }
    }
    if (legacyElectron) await run(legacyElectron, 'electron-legacy-credential.cjs', 'seed');
    await run(electron, 'electron-security-smoke.cjs', legacyElectron ? 'replace-legacy' : 'save');
    await run(electron, 'electron-security-smoke.cjs', 'restart');
  } finally {
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
