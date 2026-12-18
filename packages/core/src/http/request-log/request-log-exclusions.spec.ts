import { describe, expect, it } from "vitest";
import {
  createRequestLogExclusionCheck,
  excludeFromRequestLog,
  isExcludedFromRequestLog,
} from "./request-log-exclusions";

describe("request log exclusions", () => {
  it("matches the prefix and its children, not a partial segment", () => {
    const remove = excludeFromRequestLog("/ops");

    expect(isExcludedFromRequestLog("/ops")).toBe(true);
    expect(isExcludedFromRequestLog("/ops/api/auth/login")).toBe(true);
    expect(isExcludedFromRequestLog("/opsx")).toBe(false);
    expect(isExcludedFromRequestLog("/other")).toBe(false);

    remove();

    expect(isExcludedFromRequestLog("/ops")).toBe(false);
  });

  it("keeps a rule until every registration is removed", () => {
    const first = excludeFromRequestLog("/ops/");
    const second = excludeFromRequestLog("/ops");

    first();
    first();

    expect(isExcludedFromRequestLog("/ops/x")).toBe(true);

    second();

    expect(isExcludedFromRequestLog("/ops/x")).toBe(false);
  });

  it("never excludes everything", () => {
    const remove = excludeFromRequestLog("/");

    expect(isExcludedFromRequestLog("/anything")).toBe(false);

    remove();
  });
});

describe("createRequestLogExclusionCheck", () => {
  it("answers false with no rule, whatever the URL", () => {
    const check = createRequestLogExclusionCheck();

    expect(check("/ops/x")).toBe(false);
    expect(check("/ops/x?a=1")).toBe(false);
  });

  it("ignores the query string and matches the prefix and its children", () => {
    const remove = excludeFromRequestLog("/ops");
    const check = createRequestLogExclusionCheck();

    expect(check("/ops?secret=1")).toBe(true);
    expect(check("/ops/api/login?x=1")).toBe(true);
    expect(check("/opsx")).toBe(false);
    expect(check("/other?path=/ops")).toBe(false);

    remove();
  });

  it("stays right when a rule is added or removed after it answered", () => {
    const check = createRequestLogExclusionCheck();

    expect(check("/ops/x")).toBe(false);
    expect(check("/ops/x")).toBe(false);

    const remove = excludeFromRequestLog("/ops");

    expect(check("/ops/x")).toBe(true);
    expect(check("/ops/x")).toBe(true);

    remove();

    expect(check("/ops/x")).toBe(false);
  });

  it("does not reuse the answer of another URL", () => {
    const remove = excludeFromRequestLog("/ops");
    const check = createRequestLogExclusionCheck();

    expect(check("/ops/a")).toBe(true);
    expect(check("/users/1")).toBe(false);
    expect(check("/ops/a")).toBe(true);

    remove();
  });
});
