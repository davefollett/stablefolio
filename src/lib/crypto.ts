/**
 * Application-layer encryption helpers using Web Crypto (Cloudflare Workers native).
 * Sensitive identifiers (microchip, USEF, breed registry numbers) are encrypted with
 * AES-256-GCM before writing to D1, using keys provided exclusively via Worker Secrets.
 */

const AES_GCM_IV_BYTES = 12;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function importAesKey(keyBase64: string): Promise<CryptoKey> {
  const raw = base64ToBytes(keyBase64);
  if (raw.byteLength !== 32) {
    throw new Error(
      `AES-256-GCM key must be 32 bytes (256 bits); got ${raw.byteLength} bytes.`,
    );
  }
  return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, [
    "encrypt",
    "decrypt",
  ]);
}

export interface EncryptedValue {
  ciphertext: string;
  iv: string;
  keyVersion: number;
}

/**
 * Encrypts a sensitive string with AES-256-GCM and a fresh 96-bit IV.
 * Pass optional AAD (e.g. `${horseId}:${identifierType}`) to cryptographically bind
 * the ciphertext to its owning record so rows cannot be swapped across horses.
 */
export async function encryptIdentifier(
  plaintext: string,
  keyBase64: string,
  keyVersion = 1,
  aad?: string,
): Promise<EncryptedValue> {
  const key = await importAesKey(keyBase64);
  const iv = crypto.getRandomValues(new Uint8Array(AES_GCM_IV_BYTES));
  const algorithm: AesGcmParams = aad
    ? { name: "AES-GCM", iv, additionalData: encoder.encode(aad) }
    : { name: "AES-GCM", iv };

  const encrypted = await crypto.subtle.encrypt(
    algorithm,
    key,
    encoder.encode(plaintext),
  );

  return {
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
    iv: bytesToBase64(iv),
    keyVersion,
  };
}

/**
 * Decrypts an AES-256-GCM encrypted identifier using the key matching `keyVersion`.
 */
export async function decryptIdentifier(
  payload: EncryptedValue,
  keysByVersion: Record<number, string | undefined>,
  aad?: string,
): Promise<string> {
  const keyBase64 = keysByVersion[payload.keyVersion];
  if (!keyBase64) {
    throw new Error(
      `Missing decryption key for keyVersion=${payload.keyVersion}.`,
    );
  }
  const key = await importAesKey(keyBase64);
  const iv = base64ToBytes(payload.iv);
  const ciphertext = base64ToBytes(payload.ciphertext);
  const algorithm: AesGcmParams = aad
    ? { name: "AES-GCM", iv, additionalData: encoder.encode(aad) }
    : { name: "AES-GCM", iv };

  const decrypted = await crypto.subtle.decrypt(algorithm, key, ciphertext);
  return decoder.decode(decrypted);
}

/**
 * Computes a keyed HMAC-SHA256 blind index for exact-match deduplication
 * without exposing plaintext identifiers in D1.
 */
export async function computeBlindIndex(
  plaintext: string,
  hmacKeyBase64: string,
  scope: string,
): Promise<string> {
  const rawKey = base64ToBytes(hmacKeyBase64);
  if (rawKey.byteLength < 16) {
    throw new Error("HMAC key must be at least 16 bytes.");
  }
  const key = await crypto.subtle.importKey(
    "raw",
    rawKey,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const normalized = plaintext.trim().toUpperCase();
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(`${scope}:${normalized}`),
  );
  return bytesToHex(new Uint8Array(sig));
}

/**
 * SHA-256 hex digest for hashing invite tokens before persisting in D1.
 */
export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return bytesToHex(new Uint8Array(digest));
}

/**
 * Generates a cryptographically random URL-safe ID (UUIDv4).
 */
export function newId(): string {
  return crypto.randomUUID();
}
