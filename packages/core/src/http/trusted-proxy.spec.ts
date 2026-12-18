import config from "@mongez/config";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveClientIp } from "./trusted-proxy";

describe("resolveClientIp", () => {
  afterEach(() => {
    config.set("http", undefined);
  });

  it("returns the address Fastify resolved", () => {
    expect(resolveClientIp({ ip: "203.0.113.1", headers: {} })).toBe("203.0.113.1");
  });

  it("falls back to the socket address once request.ip is gone", () => {
    expect(
      resolveClientIp({
        ip: undefined,
        headers: {},
        socket: { remoteAddress: "198.51.100.2" },
      }),
    ).toBe("198.51.100.2");
  });

  it("returns an empty string, never undefined, when no address is known", () => {
    expect(resolveClientIp({ ip: undefined, headers: {}, socket: {} })).toBe("");
    expect(resolveClientIp({ headers: {} })).toBe("");
  });

  it("still prefers a trusted real-IP header", () => {
    config.set("http", { trustProxy: true, realIpHeader: "cf-connecting-ip" });

    expect(
      resolveClientIp({
        ip: undefined,
        headers: { "cf-connecting-ip": "203.0.113.9" },
        socket: { remoteAddress: "10.0.0.1" },
      }),
    ).toBe("203.0.113.9");
  });

  it("follows a config change: the real-IP header, then trust, then nothing", () => {
    const source = {
      ip: "10.9.9.9",
      headers: { "cf-connecting-ip": "203.0.113.9", "x-real-ip": "203.0.113.50" },
      socket: { remoteAddress: "10.0.0.1" },
    };

    expect(resolveClientIp(source)).toBe("10.9.9.9");

    config.set("http", { trustProxy: true, realIpHeader: "CF-Connecting-IP" });
    expect(resolveClientIp(source)).toBe("203.0.113.9");

    config.set("http", { trustProxy: true, realIpHeader: "x-real-ip" });
    expect(resolveClientIp(source)).toBe("203.0.113.50");

    config.set("http", { trustProxy: ["192.168.0.0/16"], realIpHeader: "x-real-ip" });
    expect(resolveClientIp(source)).toBe("10.9.9.9");

    config.set("http", undefined);
    expect(resolveClientIp(source)).toBe("10.9.9.9");
  });

  it("reads the config tree once until the config changes", () => {
    const source = { ip: "203.0.113.1", headers: {} };

    config.set("http", { trustProxy: false });
    resolveClientIp(source);

    const list = vi.spyOn(config, "list");

    for (let call = 0; call < 5; call += 1) resolveClientIp(source);

    expect(list).not.toHaveBeenCalled();

    config.set("http", { trustProxy: true });
    resolveClientIp(source);

    expect(list).toHaveBeenCalledTimes(1);

    list.mockRestore();
  });
});
