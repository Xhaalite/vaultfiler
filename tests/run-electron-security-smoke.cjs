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
    const child = spawn(require('electron'), [path.join(__dirname, 'electron-security-smoke.cjs')], {
      env, stdio: 'inherit', windowsHide: true,
    });
    const timeout = setTimeout(() => child.kill(), 25_000);
    try {
      process.exitCode = await new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('close', (code) => resolve(code ?? 1));
      });
    } finally {
      clearTimeout(timeout);
    }
  } finally {
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
