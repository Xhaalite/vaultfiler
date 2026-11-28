import type { Worker } from 'tesseract.js';

export interface OcrResult {
  text: string;
  confidence: number;
}

let sharedWorker: Worker | null = null;
let workerInitPromise: Promise<Worker> | null = null;

async function getOcrWorker(onProgress?: (progress: number) => void): Promise<Worker> {
  if (sharedWorker) {
    return sharedWorker;
  }
  if (!workerInitPromise) {
    const initialization = (async () => {
      const { createWorker } = await import('tesseract.js');
      const worker = await createWorker('eng', 1, {
        workerPath: '/ocr-assets/worker.min.js',
        corePath: '/ocr-assets/core',
        langPath: '/ocr-assets/lang',
        logger: (m) => {
          if (m.status === 'recognizing text' && typeof m.progress === 'number' && onProgress) {
            onProgress(Math.round(m.progress * 100));
          }
        },
      });
      sharedWorker = worker;
      return worker;
    })();
    workerInitPromise = initialization;
    initialization.catch(() => {
      if (workerInitPromise === initialization) {
        workerInitPromise = null;
      }
    });
  }
  return workerInitPromise;
}

export async function runOfflineOcr(
  imageBytes: ArrayBuffer,
  mimeType: string,
  onProgress?: (progress: number) => void,
): Promise<OcrResult> {
  const blob = new Blob([imageBytes], { type: mimeType || 'image/png' });
  const imageUrl = URL.createObjectURL(blob);
  try {
    if (onProgress) onProgress(10);
    const worker = await getOcrWorker(onProgress);
    if (onProgress) onProgress(35);
    const result = await worker.recognize(imageUrl);
    if (onProgress) onProgress(100);
    const cleaned = result.data.text
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .join(' ');
    return {
      text: cleaned,
      confidence: Math.round(result.data.confidence || 0),
    };
  } finally {
    URL.revokeObjectURL(imageUrl);
  }
}

export function extractTextSnippet(text: string, query: string, maxLength = 160): string {
  if (!text) return '';
  if (!query.trim()) {
    return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text;
  }
  const lower = text.toLowerCase();
  const q = query.trim().toLowerCase();
  const idx = lower.indexOf(q);
  if (idx === -1) {
    return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text;
  }
  const start = Math.max(0, idx - 48);
  const end = Math.min(text.length, idx + q.length + 96);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < text.length ? '…' : '';
  return `${prefix}${text.slice(start, end)}${suffix}`;
}
