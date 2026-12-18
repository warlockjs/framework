import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { environment, resetEnvironmentCacheForTests, setEnvironment } from "./environment";

describe("environment()", () => {
  const previous = process.env.NODE_ENV;

  beforeEach(() => {
    resetEnvironmentCacheForTests({ enabled: true });
  });

  afterEach(() => {
    process.env.NODE_ENV = previous;
    resetEnvironmentCacheForTests({ enabled: false });
  });

  it("keeps the first value it read", () => {
    process.env.NODE_ENV = "production";

    expect(environment()).toBe("production");

    process.env.NODE_ENV = "development";

    expect(environment()).toBe("production");
  });

  it("follows setEnvironment()", () => {
    process.env.NODE_ENV = "production";

    expect(environment()).toBe("production");

    setEnvironment("test");

    expect(environment()).toBe("test");
  });

  it("does not keep the fallback while NODE_ENV is unset", () => {
    delete process.env.NODE_ENV;

    expect(environment()).toBe("development");

    process.env.NODE_ENV = "production";

    expect(environment()).toBe("production");
  });

  it("reads every time while the cache is off", () => {
    resetEnvironmentCacheForTests({ enabled: false });
    process.env.NODE_ENV = "production";

    expect(environment()).toBe("production");

    process.env.NODE_ENV = "test";

    expect(environment()).toBe("test");
  });
});
