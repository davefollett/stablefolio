import { describe, expect, it } from "vitest";
import {
  computeBlindIndex,
  decryptIdentifier,
  encryptIdentifier,
  sha256Hex,
} from "@/lib/crypto.ts";

function makeKeyBase64(fillByte: number): string {
  const bytes = new Uint8Array(32).fill(fillByte);
  return btoa(String.fromCharCode(...bytes));
}

describe("identifier application-layer encryption (AES-256-GCM)", () => {
  const keyV1 = makeKeyBase64(0x11);
  const keyV2 = makeKeyBase64(0x22);
  const hmacKey = makeKeyBase64(0x33);

  it("encrypts and decrypts round-trip with unique IVs per call", async () => {
    const aad = "horse-123:usef";
    const first = await encryptIdentifier("5550123", keyV1, 1, aad);
    const second = await encryptIdentifier("5550123", keyV1, 1, aad);

    expect(first.ciphertext).not.toBe("5550123");
    expect(first.iv).not.toBe(second.iv);
    expect(first.ciphertext).not.toBe(second.ciphertext);

    const decrypted = await decryptIdentifier(first, { 1: keyV1 }, aad);
    expect(decrypted).toBe("5550123");
  });

  it("supports key rotation across versions", async () => {
    const aad = "horse-123:microchip";
    const encV1 = await encryptIdentifier("985112000123456", keyV1, 1, aad);
    const encV2 = await encryptIdentifier("985112000999999", keyV2, 2, aad);

    const keyRing = { 1: keyV1, 2: keyV2 };
    expect(await decryptIdentifier(encV1, keyRing, aad)).toBe(
      "985112000123456",
    );
    expect(await decryptIdentifier(encV2, keyRing, aad)).toBe(
      "985112000999999",
    );
  });

  it("rejects decryption if ciphertext is moved to another horse (AAD mismatch)", async () => {
    const encrypted = await encryptIdentifier(
      "5550123",
      keyV1,
      1,
      "horse-1:usef",
    );
    await expect(
      decryptIdentifier(encrypted, { 1: keyV1 }, "horse-2:usef"),
    ).rejects.toThrow();
  });

  it("computes deterministic case/whitespace-normalized blind indexes", async () => {
    const a = await computeBlindIndex("  ab-123 ", hmacKey, "usef");
    const b = await computeBlindIndex("AB-123", hmacKey, "usef");
    const c = await computeBlindIndex("AB-123", hmacKey, "microchip");

    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  it("hashes invite tokens deterministically with SHA-256", async () => {
    const hash = await sha256Hex("sample-invite-token");
    expect(hash).toHaveLength(64);
    expect(hash).toBe(await sha256Hex("sample-invite-token"));
  });
});
