import { describe, expect, it } from "vitest";
import { CLICommand } from "../../../../src/commands/cli-command";
import { doctorCommand } from "../../../../src/cli/commands/doctor.command";
import { defaultDoctorChecks } from "../../../../src/cli/commands/doctor/checks";
import { frameworkCommands } from "../../../../src/cli/framework-cli-commands";

/**
 * Validates the `doctor` command DEFINITION (name, preload plan, registration)
 * and the default check set wiring — without executing the action, which would
 * bootstrap an app and call `process.exit`.
 */
describe("doctorCommand definition", () => {
  it("is a CLICommand named doctor with a description", () => {
    expect(doctorCommand).toBeInstanceOf(CLICommand);
    expect(doctorCommand.name).toBe("doctor");
    expect(doctorCommand.commandDescription).toBeTruthy();
  });

  it("loads config + bootstrap for introspection but starts no connectors", () => {
    expect(doctorCommand.commandPreload).toMatchObject({
      config: true,
      env: true,
      bootstrap: true,
    });

    // DELIBERATE: doctor must not open DB/cache/socket connections.
    expect(doctorCommand.commandPreload?.connectors).toBeUndefined();
  });

  it("defines an action and exposes the safe locale migration and JSON options", () => {
    expect(doctorCommand.commandAction).toBeTypeOf("function");
    expect(doctorCommand.commandOptions).toHaveLength(2);
    expect(doctorCommand.commandOptions[0]).toMatchObject({
      text: "--fix",
      description: "Convert safely auto-convertible legacy utils/locales.ts files to locales.json",
      type: "boolean",
    });
    expect(doctorCommand.commandOptions[1]).toMatchObject({
      text: "--json, -j",
      name: "json",
      alias: "j",
      type: "boolean",
    });
  });
});

describe("doctor command registration", () => {
  it("is registered in the framework command list", () => {
    expect(frameworkCommands).toContain(doctorCommand);
  });
});

describe("default doctor check set", () => {
  it("includes every documented check exactly once", () => {
    const names = defaultDoctorChecks.map((check) => check.name);

    expect(names).toEqual([
      "routes",
      "handler-signature",
      "config",
      "config-app-imports",
      "connectors",
      "optional-peers",
      "jwt-secret",
      "health",
      "validation-labels",
      "sites",
      "capabilities",
      "locales-ts-deprecated",
      "migrations",
      "upload-limits",
      "cors",
      "auth-tokens",
      "trust-proxy",
      "request-timeout",
      "production-logging",
      "compression",
      "env-files",
      "memory-cache",
      "page-cache",
      "key-rotation",
      "release-hygiene",
    ]);
  });

  it("every check exposes a runnable run() function", () => {
    for (const check of defaultDoctorChecks) {
      expect(check.run).toBeTypeOf("function");
    }
  });
});
