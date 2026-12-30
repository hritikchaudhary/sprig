import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALGO = "aes-256-gcm";

// Exported for unit testing of the strict 32-byte-key contract (no SHA fallback).
export function getKey(): Buffer {
  const raw = process.env.APP_ENCRYPTION_KEY;
  if (!raw)
    throw new Error(
      "APP_ENCRYPTION_KEY is not set. Generate with `openssl rand -base64 32`.",
    );
  const buf = Buffer.from(raw, "base64");
  if (buf.length !== 32) {
    throw new Error(
      "APP_ENCRYPTION_KEY must base64-decode to exactly 32 bytes (got " +
        `${buf.length}). Generate a valid key with \`openssl rand -base64 32\`.`,
    );
  }
  return buf;
}

export type EncryptedPayload = {
  ciphertext: string; // base64
  iv: string; // base64
  tag: string; // base64
};

export function encrypt(plaintext: string): EncryptedPayload {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGO, getKey(), iv);
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    ciphertext: enc.toString("base64"),
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
  };
}

export function decrypt(payload: EncryptedPayload): string {
  const iv = Buffer.from(payload.iv, "base64");
  const tag = Buffer.from(payload.tag, "base64");
  const data = Buffer.from(payload.ciphertext, "base64");
  const decipher = createDecipheriv(ALGO, getKey(), iv);
  decipher.setAuthTag(tag);
  const dec = Buffer.concat([decipher.update(data), decipher.final()]);
  return dec.toString("utf8");
}

export function maskKey(key: string): string {
  if (!key) return "";
  if (key.length <= 8) return "•".repeat(key.length);
  return `${key.slice(0, 3)}•••••${key.slice(-4)}`;
}
