import { CryptoMetadata, VaultCanary } from '../types/vault';

export const LEGACY_PBKDF2_ITERATIONS = 310_000;
export const PBKDF2_ITERATIONS = 600_000;

function decodeParameter(value: string, bytes: number): Uint8Array<ArrayBuffer> {
  if (typeof value !== 'string' || value.length !== 4 * Math.ceil(bytes / 3)) {
    throw new Error('Invalid encrypted record parameters.');
  }
  const decoded = new Uint8Array(base64ToArrayBuffer(value));
  if (decoded.byteLength !== bytes) throw new Error('Invalid encrypted record parameters.');
  return decoded;
}

function gcm(iv: Uint8Array<ArrayBuffer>, context?: string): AesGcmParams {
  return context === undefined
    ? { name: 'AES-GCM', iv }
    : { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(context) };
}
const CANARY_PLAINTEXT = 'VAULTFILER_E2EE_CANARY_V1';

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  const bytes = new Uint8Array(digest);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations = PBKDF2_ITERATIONS,
  usages: KeyUsage[] = ['encrypt', 'decrypt'],
): Promise<CryptoKey> {
  if (iterations !== LEGACY_PBKDF2_ITERATIONS && iterations !== PBKDF2_ITERATIONS) {
    throw new Error('Unsupported PBKDF2 work factor.');
  }
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    {
      name: 'AES-GCM',
      length: 256,
    },
    false,
    usages,
  );
}

export async function createVaultCanary(passphrase: string): Promise<VaultCanary> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt, PBKDF2_ITERATIONS, ['encrypt']);
  const encoded = new TextEncoder().encode(CANARY_PLAINTEXT);
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);

  return {
    salt: arrayBufferToBase64(salt.buffer),
    iv: arrayBufferToBase64(iv.buffer),
    ciphertext: arrayBufferToBase64(encrypted),
    iterations: PBKDF2_ITERATIONS,
    updatedAt: Date.now(),
  };
}

export async function verifyVaultCanary(passphrase: string, canary: VaultCanary): Promise<boolean> {
  try {
    const salt = decodeParameter(canary.salt, 16);
    const iv = decodeParameter(canary.iv, 12);
    const cipherBuf = base64ToArrayBuffer(canary.ciphertext);
    const key = await deriveAesKey(passphrase, salt, canary.iterations, ['decrypt']);
    const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipherBuf);
    const text = new TextDecoder().decode(decrypted);
    return text === CANARY_PLAINTEXT;
  } catch {
    return false;
  }
}

export async function encryptBytes(
  plainBytes: ArrayBuffer,
  passphrase: string,
  context?: string,
): Promise<{ ciphertext: ArrayBuffer; meta: CryptoMetadata }> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt, PBKDF2_ITERATIONS, ['encrypt']);
  const ciphertext = await crypto.subtle.encrypt(gcm(iv, context), key, plainBytes);

  return {
    ciphertext,
    meta: {
      algorithm: 'AES-256-GCM',
      kdf: 'PBKDF2-SHA256',
      iterations: PBKDF2_ITERATIONS,
      iv: arrayBufferToBase64(iv.buffer),
      salt: arrayBufferToBase64(salt.buffer),
      encryptedAt: Date.now(),
    },
  };
}

export async function decryptBytes(
  cipherBytes: ArrayBuffer,
  passphrase: string,
  meta: CryptoMetadata,
  context?: string,
): Promise<ArrayBuffer> {
  if (meta.algorithm !== 'AES-256-GCM' || meta.kdf !== 'PBKDF2-SHA256') {
    throw new Error('Unsupported encryption algorithm or KDF.');
  }
  const salt = decodeParameter(meta.salt, 16);
  const iv = decodeParameter(meta.iv, 12);
  const key = await deriveAesKey(passphrase, salt, meta.iterations ?? LEGACY_PBKDF2_ITERATIONS, ['decrypt']);
  return crypto.subtle.decrypt(gcm(iv, context), key, cipherBytes);
}

export async function encryptJson<T>(
  payload: T,
  passphrase: string,
  existingSaltB64?: string,
  context?: string,
): Promise<{ ciphertextB64: string; ivB64: string; saltB64: string }> {
  const salt = existingSaltB64
    ? decodeParameter(existingSaltB64, 16)
    : crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt, PBKDF2_ITERATIONS, ['encrypt']);
  const encoded = new TextEncoder().encode(JSON.stringify(payload));
  const encrypted = await crypto.subtle.encrypt(gcm(iv, context), key, encoded);

  return {
    ciphertextB64: arrayBufferToBase64(encrypted),
    ivB64: arrayBufferToBase64(iv.buffer),
    saltB64: arrayBufferToBase64(salt.buffer),
  };
}

export async function decryptJson<T>(
  ciphertextB64: string,
  passphrase: string,
  ivB64: string,
  saltB64: string,
  iterations = LEGACY_PBKDF2_ITERATIONS,
  context?: string,
): Promise<T> {
  const salt = decodeParameter(saltB64, 16);
  const iv = decodeParameter(ivB64, 12);
  const cipherBuf = base64ToArrayBuffer(ciphertextB64);
  const key = await deriveAesKey(passphrase, salt, iterations, ['decrypt']);
  const decrypted = await crypto.subtle.decrypt(gcm(iv, context), key, cipherBuf);
  return JSON.parse(new TextDecoder().decode(decrypted)) as T;
}

export function evaluatePassphraseStrength(passphrase: string): {
  score: 0 | 1 | 2 | 3 | 4;
  label: 'Empty' | 'Weak' | 'Fair' | 'Strong' | 'Very Strong';
} {
  if (!passphrase) return { score: 0, label: 'Empty' };
  let points = 0;
  if (passphrase.length >= 8) points++;
  if (passphrase.length >= 12) points++;
  if (/[A-Z]/.test(passphrase) && /[a-z]/.test(passphrase)) points++;
  if (/\d/.test(passphrase) && /[^A-Za-z0-9]/.test(passphrase)) points++;

  if (points <= 1) return { score: 1, label: 'Weak' };
  if (points === 2) return { score: 2, label: 'Fair' };
  if (points === 3) return { score: 3, label: 'Strong' };
  return { score: 4, label: 'Very Strong' };
}
