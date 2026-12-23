import { describe, expect, it } from "vitest";
import { DatabaseWriter } from "../writer/database-writer";
import { isUniqueViolation } from "./is-unique-violation";

class Receipt {}

/** The error `save()` and `create()` throw for a driver error. */
function wrapped(driverError: unknown): unknown {
  const writer = Object.create(DatabaseWriter.prototype) as any;
  writer.model = new Receipt();

  return writer.mapUniqueViolation(driverError, true);
}

const postgres = Object.assign(new Error("duplicate key value"), {
  code: "23505",
  constraint: "users_email_key",
  detail: "Key (email)=(a@b.c) already exists.",
});

const mongo = Object.assign(new Error("E11000 duplicate key error"), {
  code: 11000,
  keyPattern: { email: 1 },
});

describe("isUniqueViolation", () => {
  it("recognises the raw PostgreSQL and MongoDB errors", () => {
    expect(isUniqueViolation(postgres)).toBe(true);
    expect(isUniqueViolation(mongo)).toBe(true);
    expect(isUniqueViolation({ code: "11000" })).toBe(true);
  });

  it("recognises the error save() throws", () => {
    expect(isUniqueViolation(wrapped(postgres))).toBe(true);
    expect(isUniqueViolation(wrapped(mongo))).toBe(true);
  });

  it("follows cause through further wrapping", () => {
    const outer = new Error("could not subscribe", { cause: wrapped(postgres) });

    expect(isUniqueViolation(outer)).toBe(true);
  });

  it("recognises a MongoDB bulk write error made of duplicates only", () => {
    expect(isUniqueViolation({ code: 11000, writeErrors: [{ code: 11000 }] })).toBe(true);
    expect(isUniqueViolation({ code: 11000, writeErrors: { code: 11000 } })).toBe(true);
    expect(isUniqueViolation({ code: 11000, writeErrors: [{ code: 11000 }, { code: 121 }] })).toBe(
      false,
    );
  });

  it("does not read messages", () => {
    expect(isUniqueViolation(new Error("E11000 duplicate key error: unique constraint"))).toBe(
      false,
    );
  });

  it("answers false for other errors and non-objects", () => {
    expect(isUniqueViolation({ code: "23503" })).toBe(false);
    expect(isUniqueViolation("23505")).toBe(false);
    expect(isUniqueViolation(null)).toBe(false);
    expect(isUniqueViolation(undefined)).toBe(false);
  });

  it("stops on a cause cycle", () => {
    const error: { cause?: unknown } = {};
    error.cause = error;

    expect(isUniqueViolation(error)).toBe(false);
  });
});
