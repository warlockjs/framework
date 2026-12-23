import { describe, expectTypeOf, it } from "vitest";
import type { MailConfigurations, MailersConfig } from "./types";

describe("MailConfigurations", () => {
  it("accepts every documented key (checked by the typecheck run)", () => {
    const smtp: MailConfigurations = {
      host: "localhost",
      port: 1025,
      pool: true,
      connectionTimeout: 1000,
      sendInDevelopment: true,
    };
    const ses: MailConfigurations = {
      driver: "ses",
      accessKeyId: "key",
      secretAccessKey: "secret",
      region: "eu-west-1",
      sendInDevelopment: true,
    };
    const mailers: MailersConfig = { default: smtp, mailers: { ses }, sendInDevelopment: true };

    expectTypeOf(mailers.sendInDevelopment).toEqualTypeOf<boolean | undefined>();
  });
});
