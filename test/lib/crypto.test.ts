import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { decrypt, encrypt, getKey, maskKey } from "@/lib/ai/crypto";

// test/setup.ts sets APP_ENCRYPTION_KEY to a deterministic valid 32-byte key.
const VALID_KEY = process.env.APP_ENCRYPTION_KEY;

describe("encrypt / decrypt round-trip", () => {
  it("recovers the original plaintext", () => {
    const secret = crypto.randomUUID();
    const payload = encrypt(secret);
    expect(decrypt(payload)).toBe(secret);
  });

  it("handles empty strings and unicode", () => {
    expect(decrypt(encrypt(""))).toBe("");
    const unicode = "🌿 émojis & ünicode — 日本語";
    expect(decrypt(encrypt(unicode))).toBe(unicode);
  });

  it("produces a fresh IV per call (non-deterministic ciphertext)", () => {
    const a = encrypt("same-input");
    const b = encrypt("same-input");
    expect(a.iv).not.toBe(b.iv);
    expect(a.ciphertext).not.toBe(b.ciphertext);
    // ...but both decrypt back to the same plaintext.
    expect(decrypt(a)).toBe("same-input");
    expect(decrypt(b)).toBe("same-input");
  });

  it("emits base64 fields", () => {
    const p = encrypt("hello");
    expect(p.iv).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(p.tag).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(p.ciphertext).toMatch(/^[A-Za-z0-9+/]*=*$/);
  });
});

describe("tamper detection", () => {
  it("throws when the auth tag is mutated", () => {
    const payload = encrypt("authentic-data");
    const tagBuf = Buffer.from(payload.tag, "base64");
    tagBuf[0] ^= 0xff; // flip a bit
    const tampered = { ...payload, tag: tagBuf.toString("base64") };
    expect(() => decrypt(tampered)).toThrow();
  });

  it("throws when the ciphertext is mutated", () => {
    const payload = encrypt("authentic-data");
    const ctBuf = Buffer.from(payload.ciphertext, "base64");
    ctBuf[0] ^= 0xff;
    const tampered = { ...payload, ciphertext: ctBuf.toString("base64") };
    expect(() => decrypt(tampered)).toThrow();
  });

  it("throws when the IV is mutated", () => {
    const payload = encrypt("authentic-data");
    const ivBuf = Buffer.from(payload.iv, "base64");
    ivBuf[0] ^= 0xff;
    const tampered = { ...payload, iv: ivBuf.toString("base64") };
    expect(() => decrypt(tampered)).toThrow();
  });
});

describe("getKey (strict 32-byte contract, no SHA fallback)", () => {
  beforeEach(() => {
    process.env.APP_ENCRYPTION_KEY = VALID_KEY;
  });
  afterEach(() => {
    process.env.APP_ENCRYPTION_KEY = VALID_KEY;
  });

  it("returns a 32-byte buffer for a valid base64 key", () => {
    const key = getKey();
    expect(Buffer.isBuffer(key)).toBe(true);
    expect(key.length).toBe(32);
  });

  it("throws when APP_ENCRYPTION_KEY is missing", () => {
    delete process.env.APP_ENCRYPTION_KEY;
    expect(() => getKey()).toThrow(/APP_ENCRYPTION_KEY/);
  });

  it("throws when the decoded key is shorter than 32 bytes", () => {
    process.env.APP_ENCRYPTION_KEY = Buffer.alloc(16, 1).toString("base64");
    expect(() => getKey()).toThrow();
  });

  it("throws when the decoded key is longer than 32 bytes", () => {
    process.env.APP_ENCRYPTION_KEY = Buffer.alloc(64, 1).toString("base64");
    expect(() => getKey()).toThrow();
  });

  it("does NOT silently SHA-derive a non-32-byte arbitrary string", () => {
    process.env.APP_ENCRYPTION_KEY = "this-is-not-32-bytes-of-base64";
    expect(() => getKey()).toThrow();
  });
});

describe("maskKey", () => {
  it("returns an empty string for empty input", () => {
    expect(maskKey("")).toBe("");
  });

  it("fully masks short keys (<= 8 chars) with bullets, preserving length", () => {
    expect(maskKey("abc")).toBe("•••");
    expect(maskKey("12345678")).toBe("••••••••"); // exactly 8 -> all masked
  });

  it("shows a head/tail preview for long keys (> 8 chars)", () => {
    const masked = maskKey("sk-abcdefghijklmnop");
    expect(masked).toBe("sk-•••••mnop");
    expect(masked.startsWith("sk-")).toBe(true);
    expect(masked.endsWith("mnop")).toBe(true);
    // original secret body is not present
    expect(masked.includes("defghij")).toBe(false);
  });
});
