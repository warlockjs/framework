import { afterEach, describe, expect, it } from "vitest";
import { environment, setEnvironment } from "./environment";

describe("environment()", () => {
  const previous = process.env.NODE_ENV;

  afterEach(() => {
    process.env.NODE_ENV = previous;
  });

  it("follows a direct NODE_ENV write", () => {
    process.env.NODE_ENV = "production";

    expect(environment()).toBe("production");

    process.env.NODE_ENV = "development";

    expect(environment()).toBe("development");
  });

  it("follows setEnvironment()", () => {
    setEnvironment("production");

    expect(environment()).toBe("production");

    setEnvironment("test");

    expect(environment()).toBe("test");
  });

  it("answers development while NODE_ENV is unset", () => {
    delete process.env.NODE_ENV;

    expect(environment()).toBe("development");
  });
});
