import type { EncryptedPayload, PrivateDocument } from "../types";

const PBKDF2_ITERATIONS = 600_000;
const ENVELOPE_VERSION = 1 as const;
const KEY_SALT = new TextEncoder().encode("atomica:contratos:shared-vault:v1");
const KEY_SALT_BASE64 = toBase64(KEY_SALT);
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

export async function deriveVaultKey(password: string): Promise<CryptoKey> {
  if (!password) throw new Error("Introduza a palavra-passe para desbloquear os documentos.");
  if (password.length < 32) {
    throw new Error("A palavra-passe da biblioteca precisa de ter pelo menos 32 caracteres.");
  }

  const material = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );

  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: KEY_SALT.buffer,
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function encryptDocument(
  document: PrivateDocument,
  key: CryptoKey,
): Promise<EncryptedPayload> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = encoder.encode(JSON.stringify(document));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv.buffer },
    key,
    plaintext.buffer,
  );

  return {
    envelopeVersion: ENVELOPE_VERSION,
    algorithm: "AES-GCM",
    keyDerivation: {
      algorithm: "PBKDF2",
      hash: "SHA-256",
      iterations: PBKDF2_ITERATIONS,
      salt: KEY_SALT_BASE64,
    },
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(ciphertext)),
  };
}

export async function decryptDocument(
  envelope: EncryptedPayload,
  key: CryptoKey,
): Promise<PrivateDocument> {
  if (
    envelope.envelopeVersion !== ENVELOPE_VERSION ||
    envelope.algorithm !== "AES-GCM" ||
    envelope.keyDerivation?.algorithm !== "PBKDF2" ||
    envelope.keyDerivation?.hash !== "SHA-256" ||
    envelope.keyDerivation?.iterations !== PBKDF2_ITERATIONS ||
    envelope.keyDerivation?.salt !== KEY_SALT_BASE64
  ) {
    throw new Error("Formato de cifragem incompatível.");
  }

  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64(envelope.iv).buffer },
    key,
    fromBase64(envelope.ciphertext).buffer,
  );
  const parsed: unknown = JSON.parse(decoder.decode(plaintext));
  if (!isPrivateDocument(parsed)) throw new Error("Documento cifrado inválido.");
  return parsed;
}

function isPrivateDocument(value: unknown): value is PrivateDocument {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<PrivateDocument>;
  return (
    candidate.schemaVersion === 1 &&
    typeof candidate.name === "string" &&
    typeof candidate.description === "string" &&
    typeof candidate.markdown === "string" &&
    Array.isArray(candidate.audit)
  );
}
