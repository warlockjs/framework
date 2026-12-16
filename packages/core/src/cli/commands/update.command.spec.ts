import { afterEach, describe, expect, it, vi } from "vitest";
import { parseCliArgs } from "../parse-cli-args";
import { updateCommand } from "./update.command";

const { packages, skills } = vi.hoisted(() => ({
  packages: vi.fn(async () => ({ outcome: "up-to-date", updates: [] })),
  skills: vi.fn(() => ({ updates: [] as string[], review: [] as string[], failed: false })),
}));

vi.mock("../../updater/update-warlock-packages", () => ({ updateWarlockPackages: packages }));
vi.mock("../../updater/app-skills", () => ({ updateAppSkills: skills }));

async function run(...flags: string[]) {
  const data = parseCliArgs(["node", "warlock", "update", ...flags], updateCommand.commandOptions);
  await updateCommand.commandAction!(data);
}

describe("warlock update project skills", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("can preview the local templates offline", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    await run("--skills-only", "--diff");
    expect(skills).toHaveBeenCalledWith(process.cwd(), { diff: true, dryRun: false });
    expect(packages).not.toHaveBeenCalled();
  });

  it("can opt out of refreshing skills on an ordinary update", async () => {
    await run("--no-skills");
    expect(packages).toHaveBeenCalledWith({ install: true, skills: false, dryRun: false });
  });

  it("never runs a package update for a misplaced preview flag or conflicting options", async () => {
    await expect(run("--diff")).rejects.toThrow("--skills-only");
    await expect(run("--skills-only", "--no-skills")).rejects.toThrow("--no-skills");
    await expect(run("--skills-only", "--no-install")).rejects.toThrow("--no-install");
    expect(packages).not.toHaveBeenCalled();
    expect(skills).not.toHaveBeenCalled();
  });

  it("fails the skills-only check only for eligible updates", async () => {
    const exit = vi.spyOn(process, "exit").mockImplementation(() => {
      throw new Error("exit");
    });
    skills.mockReturnValueOnce({ updates: [], review: ["custom"], failed: false });
    await run("--skills-only", "--check");
    expect(exit).not.toHaveBeenCalled();
    skills.mockReturnValueOnce({ updates: ["stock"], review: [], failed: false });
    await expect(run("--skills-only", "--check")).rejects.toThrow("exit");
    expect(exit).toHaveBeenCalledWith(1);
    expect(skills).toHaveBeenLastCalledWith(process.cwd(), { dryRun: true, diff: false });
  });
});
