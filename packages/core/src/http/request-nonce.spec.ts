import { describe, expect, it } from "vitest";
import { Request } from "./request";

describe("request.nonce", () => {
  it("is 24 base64 characters, 16 bytes", () => {
    const nonce = new Request().nonce;

    expect(nonce).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    expect(Buffer.from(nonce, "base64")).toHaveLength(16);
  });

  it("is the same for the whole request and unique across requests, past a pool refill", () => {
    const request = new Request();

    expect(request.nonce).toBe(request.nonce);

    // More draws than one pooled block holds.
    const nonces = new Set(Array.from({ length: 1000 }, () => new Request().nonce));

    expect(nonces.size).toBe(1000);
  });
});
