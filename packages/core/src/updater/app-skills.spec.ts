import { createHash } from "node:crypto";
import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { updateAppSkills } from "./app-skills";

const previous = "---\nname: code-standards\n---\nOld standards\n";
const template = "---\nname: code-standards\n---\nNew standards\n";
const hash = createHash("sha256").update(previous).digest("hex");
const catalog = { "code-standards": { template, previous: [hash] } };
const skill = "skills/code-standards/SKILL.md";
const core = "node_modules/@warlock.js/core";
let root: string;

function write(file: string, value: string) {
  const full = path.join(root, file);
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, value);
}

function read(file: string) {
  return readFileSync(path.join(root, file), "utf8");
}

describe("project skills shipped with core", () => {
  it("matches the complete create-warlock template and keeps prior hashes per skill", () => {
    const coreRoot = path.resolve(import.meta.dirname, "../..");
    const directory = path.resolve(coreRoot, "../create-warlock/templates/warlock/skills");
    const bundled = JSON.parse(readFileSync(path.join(coreRoot, "app-skills.json"), "utf8"));
    const hint = "Run pnpm sync:app-skills after editing the project skills.";
    expect(new Set(Object.keys(bundled)), hint).toEqual(new Set(readdirSync(directory)));
    for (const name of Object.keys(bundled)) {
      const expected = readFileSync(path.join(directory, name, "SKILL.md"), "utf8").replace(
        /\r\n/g,
        "\n",
      );
      expect(bundled[name].template === expected, name + " " + hint).toBe(true);
      expect(bundled[name].previous).not.toContain(
        createHash("sha256").update(expected).digest("hex"),
      );
    }
    // The 5.72.0 starter still requested unit specs beside the implementation.
    expect(bundled["testing-strategy"].previous).toContain(
      "304fba1faf2b69bebf9d013c758e1daf800482aa82e00b98b4833772bad4a399",
    );
    const config = readFileSync(
      path.join(coreRoot, "../../tools/release/pkgist.config.ts"),
      "utf8",
    );
    expect(config).toMatch(/name: "@warlock\.js\/core"[\s\S]+?"app-skills\.json"/);
  });
});

describe("updateAppSkills", () => {
  beforeEach(() => {
    root = mkdtempSync(path.join(os.tmpdir(), "warlock-app-skills-"));
    write("package.json", "{}");
    write(core + "/package.json", '{"name":"@warlock.js/core"}');
    write(core + "/app-skills.json", JSON.stringify(catalog));
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it("updates only stock files, preserves CRLF, and does nothing on a second run", () => {
    write(skill, previous.replace(/\n/g, "\r\n"));
    write("skills/custom/SKILL.md", previous);
    write("skills/code-standards/notes.md", "notes");
    write("AGENTS.md", "my instructions");
    expect(updateAppSkills(root)).toEqual({ updates: [skill], review: [], failed: false });
    expect(read(skill)).toBe(template.replace(/\n/g, "\r\n"));
    expect(read("skills/custom/SKILL.md")).toBe(previous);
    expect(read("skills/code-standards/notes.md")).toBe("notes");
    expect(read("AGENTS.md")).toBe("my instructions");
    expect(updateAppSkills(root)).toEqual({ updates: [], review: [], failed: false });
  });

  it("preserves edits to one skill while updating another and never adopts unknown text", () => {
    const custom = "skills/testing-strategy/SKILL.md";
    const edited = previous + " ";
    write(
      core + "/app-skills.json",
      JSON.stringify({
        ...catalog,
        "testing-strategy": { template: "---\nname: testing-strategy\n---\n", previous: [] },
      }),
    );
    write(skill, previous);
    write(custom, edited);
    expect(updateAppSkills(root)).toEqual({ updates: [skill], review: [custom], failed: false });
    expect(read(skill)).toBe(template);
    expect(updateAppSkills(root).review).toEqual([custom]);
    expect(read(custom)).toBe(edited);
  });

  it("preserves even a trailing space and previews the differences only on request", () => {
    write(skill, previous + " ");
    expect(updateAppSkills(root).review).toEqual([skill]);
    expect(JSON.stringify(vi.mocked(console.log).mock.calls)).not.toContain("Old standards");
    updateAppSkills(root, { diff: true });
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining("+New standards"));
    expect(read(skill)).toBe(previous + " ");
  });

  it("never creates missing skills, including deleted or web-only skills", () => {
    expect(updateAppSkills(root).updates).toEqual([]);
    expect(existsSync(path.join(root, "skills"))).toBe(false);
    write("skills/local/SKILL.md", "local");
    expect(updateAppSkills(root).updates).toEqual([]);
    expect(existsSync(path.join(root, skill))).toBe(false);
  });

  it("previews without writes and syncs only skills once after a real update", () => {
    write(skill, previous);
    write("package.json", '{"devDependencies":{"@mongez/agent-kit":"1.4.0"}}');
    write("node_modules/@mongez/agent-kit/package.json", '{"bin":{"agent-kit":"cli.cjs"}}');
    write(
      "node_modules/@mongez/agent-kit/cli.cjs",
      'require("node:fs").appendFileSync("sync.txt",process.argv.slice(2).join(" "));',
    );
    expect(updateAppSkills(root, { dryRun: true }).updates).toEqual([skill]);
    expect(updateAppSkills(root, { diff: true }).updates).toEqual([skill]);
    expect(read(skill)).toBe(previous);
    expect(existsSync(path.join(root, "sync.txt"))).toBe(false);
    expect(updateAppSkills(root).failed).toBe(false);
    updateAppSkills(root);
    expect(read("sync.txt")).toBe("sync --skills-only");
  });

  it("keeps a package-only agent-kit allowlist and reports excluded copies", () => {
    write(skill, previous);
    const manifest = JSON.stringify({
      name: "@shop/demo",
      devDependencies: { "@mongez/agent-kit": "1.4.0" },
      agentKit: { pick: { "@warlock.js/core": true } },
    });
    write("package.json", manifest);

    expect(updateAppSkills(root).failed).toBe(false);
    expect(read(skill)).toBe(template);
    expect(read("package.json")).toBe(manifest);
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining('excludes project skills for "shop-demo"'),
    );
  });

  it.each(["skills", "skills/code-standards", skill])("refuses symlinks at %s", (item) => {
    const target = path.join(root, "other");
    const link = path.join(root, item);
    write(path.join("other", path.relative(item, skill)), previous);
    mkdirSync(path.dirname(link), { recursive: true });
    symlinkSync(target, link, item === skill ? "file" : "dir");
    expect(updateAppSkills(root).failed).toBe(true);
    expect(read(skill)).toBe(previous);
  });

  it("leaves hard links and malformed catalogs alone", () => {
    write(skill, previous);
    linkSync(path.join(root, skill), path.join(root, "other"));
    expect(updateAppSkills(root).failed).toBe(true);
    expect(read(skill)).toBe(previous);
    write(
      core + "/app-skills.json",
      JSON.stringify({ ...catalog, "../outside": catalog["code-standards"] }),
    );
    expect(updateAppSkills(root).failed).toBe(true);
    expect(console.warn).toHaveBeenCalledWith(
      "App skills:",
      expect.stringContaining("Invalid app-skills.json"),
    );
  });
});
