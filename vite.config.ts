import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, type Plugin, type ViteDevServer} from 'vite';

const projectRoot = import.meta.dirname;
const tesseractDir = path.resolve(projectRoot, 'node_modules/tesseract.js');
const tesseractCoreDir = path.resolve(projectRoot, 'node_modules/tesseract.js-core');
const englishDataFile = path.resolve(
  projectRoot,
  'node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
);
const coreAssetNames = fs
  .readdirSync(tesseractCoreDir)
  .filter((name) => /^tesseract-core(?:-simd|-relaxedsimd)?-lstm\.wasm(?:\.js)?$/.test(name));

function serveTesseractAssets(): Plugin {
  return {
    name: 'serve-tesseract-assets',
    apply: 'serve',
    configureServer(server: ViteDevServer) {
      server.middlewares.use((request, response, next) => {
        const requestPath = new URL(request.url || '/', 'http://localhost').pathname;
        if (!requestPath.startsWith('/ocr-assets/')) {
          next();
          return;
        }

        const assetName = requestPath.slice('/ocr-assets/'.length);
        let assetPath: string | null = null;
        if (assetName === 'worker.min.js') {
          assetPath = path.resolve(tesseractDir, 'dist/worker.min.js');
        } else if (assetName === 'lang/eng.traineddata.gz') {
          assetPath = englishDataFile;
        } else if (assetName.startsWith('core/')) {
          const coreName = assetName.slice('core/'.length);
          if (coreAssetNames.includes(coreName)) {
            assetPath = path.resolve(tesseractCoreDir, coreName);
          }
        }

        if (!assetPath || !fs.existsSync(assetPath)) {
          next();
          return;
        }
        response.setHeader(
          'Content-Type',
          assetPath.endsWith('.wasm')
            ? 'application/wasm'
            : assetPath.endsWith('.gz')
              ? 'application/gzip'
              : 'application/javascript',
        );
        fs.createReadStream(assetPath).pipe(response);
      });
    },
  };
}

function copyTesseractAssets(): Plugin {
  return {
    name: 'copy-tesseract-assets',
    apply: 'build',
    closeBundle(error?: Error) {
      if (error) return;
      const targetRoot = path.resolve(projectRoot, 'dist/ocr-assets');
      const targetCore = path.join(targetRoot, 'core');
      const targetLang = path.join(targetRoot, 'lang');
      fs.mkdirSync(targetCore, { recursive: true });
      fs.mkdirSync(targetLang, { recursive: true });

      fs.copyFileSync(path.resolve(tesseractDir, 'dist/worker.min.js'), path.join(targetRoot, 'worker.min.js'));
      for (const name of coreAssetNames) {
        fs.copyFileSync(path.resolve(tesseractCoreDir, name), path.join(targetCore, name));
      }
      fs.copyFileSync(englishDataFile, path.join(targetLang, 'eng.traineddata.gz'));
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      serveTesseractAssets(),
      copyTesseractAssets(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(projectRoot, 'dist');
          const srcAssets = path.resolve(projectRoot, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': projectRoot,
      },
    },
    server: {
      fs: {
        // Keep Vite's sensitive-file defaults and serve sync records only through the API.
        deny: [
          '.env', '.env.*', '*.{crt,pem,key,p12,pfx,cer,der}', '.npmrc', '.yarnrc.yml', '**/.git/**',
          '**/.vault-sync/**', '**/*.enc.json', '**/*.enc.json.*.tmp',
        ],
      },
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
