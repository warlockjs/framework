import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const template = (file: string) =>
  readFileSync(fileURLToPath(new URL(`../templates/warlock/${file}`, import.meta.url)), "utf8");

describe("generated testing strategy", () => {
  it("pins a Vitest version with awaited worker cleanup support", () => {
    const manifest: { devDependencies: { vitest: string } } = JSON.parse(template("package.json"));
    expect(manifest.devDependencies.vitest).toBe("5.0.5");
  });
  it("documents matching project conventions and release commands", () => {
    const skill = template("skills/testing-strategy/SKILL.md");
    expect(skill).toContain('mode: "unit"');
    expect(skill).toContain('lifetime: "worker"');
    expect(skill).toContain("tests.resetBetweenFiles");
    expect(skill).toContain("--project integration");
    expect(skill).toContain('npx warlock test --changed --since "$LAST_RELEASE_REF"');
    expect(skill).not.toContain(".integration.spec.ts");
  });
  it.each(["AGENTS.md", "skills/code-standards/SKILL.md", "skills/testing-strategy/SKILL.md"])(
    "directs agents to the module tests folder in %s",
    (file) => {
      const guide = template(file);

      expect(guide).toContain("src/app/<module>/tests/");
      expect(guide).toMatch(/tests\/[a-z-]+\.service\.unit\.spec\.ts/);
      expect(guide).not.toMatch(/co-located unit (?:spec|test)|tests live next to the file/i);
    },
  );

  it("distinguishes the project-root tests folder from module tests", () => {
    const skill = template("skills/testing-strategy/SKILL.md");

    expect(skill).toContain("tests/**/*.unit.spec.ts");
    expect(skill).toContain("tests/**/*.unit.test.ts");
    expect(skill).toContain("place-order.schema.unit.spec.ts");
    expect(skill).toContain("calculate-tax.util.unit.spec.ts");
  });

  it("documents the .unit file convention that picks the unit project", () => {
    const skill = template("skills/testing-strategy/SKILL.md");
    expect(skill).toContain("src/**/*.unit.{spec,test}.ts");
    expect(skill).toContain("place-order.service.unit.spec.ts");
    expect(skill).toContain("<name>.unit.spec.ts");
    expect(template("skills/code-standards/SKILL.md")).toContain("cart.service.unit.spec.ts");
  });
});
