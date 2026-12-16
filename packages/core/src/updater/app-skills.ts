import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  lstatSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { unifiedDiff } from "../upgrade/diff";

type Skill = { template: string; previous: string[] };
type Options = { dryRun?: boolean; diff?: boolean };
type LocalSkill = { file: string; content: string; mode: number };

export type AppSkillReport = {
  /** Stock files eligible for replacement, including preview runs. */
  updates: string[];
  /** Customized or unrecognized files left for a person to review. */
  review: string[];
  failed: boolean;
};

/** Look up the app's installation again after install, including workspace hoists.
 * Resolving relative to the running CLI can return the previous pnpm store path. */
function installedPackage(root: string, name: string): string {
  for (let folder = root; ; folder = path.dirname(folder)) {
    const candidate = path.join(folder, "node_modules", name);
    if (existsSync(path.join(candidate, "package.json"))) return candidate;
    if (folder === path.dirname(folder)) throw new Error(`No local ${name} installation found.`);
  }
}

function readCatalog(root: string): Record<string, Skill> {
  const core = installedPackage(root, "@warlock.js/core");
  const entries: Record<string, Skill> = JSON.parse(
    readFileSync(path.join(core, "app-skills.json"), "utf8"),
  );
  for (const [name, skill] of Object.entries(entries)) {
    if (
      !/^[a-z][a-z0-9-]*$/.test(name) ||
      typeof skill?.template !== "string" ||
      !skill.template.startsWith(`---\nname: ${name}\n`) ||
      !Array.isArray(skill.previous) ||
      !skill.previous.every((hash) => /^[a-f0-9]{64}$/.test(hash))
    ) {
      throw new Error("Invalid app-skills.json in the installed @warlock.js/core.");
    }
  }
  return entries;
}

function readSkill(root: string, name: string): LocalSkill | undefined {
  const directory = path.join(root, "skills", name);
  const file = path.join(directory, "SKILL.md");
  // Never follow a link at any level of the user-owned destination.
  for (const folder of [path.join(root, "skills"), directory]) {
    const info = lstatSync(folder, { throwIfNoEntry: false });
    if (!info) return;
    if (!info.isDirectory()) throw new Error(`Skipping non-directory or linked path ${folder}`);
  }
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return;
  if (!stat.isFile() || stat.nlink !== 1)
    throw new Error(`Skipping linked or non-regular file ${file}`);
  return { file, mode: stat.mode, content: readFileSync(file, "utf8") };
}

/** Stage a complete file next to the original, then verify it is still stock. */
function replaceSkill(root: string, name: string, original: LocalSkill, template: string) {
  const temp = `${original.file}.${randomUUID()}.tmp`;
  const content = original.content.includes("\r\n") ? template.replace(/\n/g, "\r\n") : template;
  writeFileSync(temp, content, { flag: "wx", mode: original.mode });
  try {
    if (readSkill(root, name)?.content !== original.content) {
      throw new Error(`${original.file} changed during the update. Review it and retry.`);
    }
    renameSync(temp, original.file);
  } catch (error) {
    unlinkSync(temp);
    throw error;
  }
}

const slug = (value: string) => value.replace(/^@/, "").replace(/[/.]/g, "-").toLowerCase();

/** Update agent-kit's copies without deriving guides or overriding user folders. */
function syncAgentSkills(root: string, updates: string[]): void {
  const manifest = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
  const name = "@mongez/agent-kit";
  if (!manifest.dependencies?.[name] && !manifest.devDependencies?.[name]) return;
  // Agent-kit applies pick and omit to the local project's prefix too. Leave
  // both lists as configured, even if they only include framework packages.
  const config = manifest.agentKit;
  const project = slug(manifest.name ?? "");
  const prefix =
    slug(config?.projectPrefix ?? "").replace(/^-+|-+$/g, "") ||
    (/^[a-z]/.test(project) ? project : "project");
  const pick = config?.pick?.[prefix];
  const omit = config?.omit?.[prefix];
  const included = updates.filter((file) => {
    const skill = file.split("/")[1];
    return (
      (!config?.pick || pick === true || (Array.isArray(pick) && pick.includes(skill))) &&
      omit !== true &&
      !(Array.isArray(omit) && omit.includes(skill))
    );
  });
  if (included.length < updates.length) {
    console.warn(
      `agentKit.pick or agentKit.omit excludes project skills for "${prefix}". Read the affected files directly in skills/. The agent settings were preserved.`,
    );
  }
  if (!included.length) return;
  const directory = installedPackage(root, name);
  const pkg = JSON.parse(readFileSync(path.join(directory, "package.json"), "utf8"));
  const bin = typeof pkg.bin === "string" ? pkg.bin : pkg.bin?.["agent-kit"];
  if (!bin) throw new Error("The installed agent-kit has no CLI.");
  execFileSync(process.execPath, [path.join(directory, bin), "sync", "--skills-only"], {
    cwd: root,
    stdio: "inherit",
  });
}

/** Refresh only known create-warlock originals. Never learn a baseline from an app. */
export function updateAppSkills(root: string, options: Options = {}): AppSkillReport {
  const report: AppSkillReport = { updates: [], review: [], failed: false };
  const preview = options.dryRun || options.diff;
  const fail = (error: unknown) => {
    report.failed = true;
    console.warn("App skills:", error instanceof Error ? error.message : String(error));
  };

  let catalog: Record<string, Skill>;
  try {
    const directory = lstatSync(path.join(root, "skills"), { throwIfNoEntry: false });
    if (!directory) return report;
    if (!directory.isDirectory()) throw new Error("Skipping linked or non-directory skills/.");
    catalog = readCatalog(root);
  } catch (error) {
    fail(error);
    return report;
  }

  for (const [name, skill] of Object.entries(catalog)) {
    try {
      const current = readSkill(root, name);
      if (!current) continue; // Deleted and optional skills stay absent.
      const source = current.content.replace(/\r\n/g, "\n");
      if (source === skill.template) continue;
      const relative = `skills/${name}/SKILL.md`;
      const hash = createHash("sha256").update(source).digest("hex");
      if (skill.previous.includes(hash)) {
        if (!preview) replaceSkill(root, name, current, skill.template);
        report.updates.push(relative);
        console.log(`${preview ? "Would update" : "Updated"} ${relative}`);
      } else {
        report.review.push(relative);
        console.log(`Kept ${relative} (customized or unknown version).`);
      }
      if (options.diff) console.log(unifiedDiff(relative, source, skill.template));
    } catch (error) {
      fail(error);
    }
  }

  if (report.review.length && !options.diff) {
    console.log("Review local differences with warlock update --skills-only --diff.");
  }
  if (report.updates.length && !preview) {
    try {
      syncAgentSkills(root, report.updates);
    } catch (error) {
      fail(error);
      console.warn(
        "Root skills were updated. Run agent-kit sync --skills-only to retry the agent copies.",
      );
    }
  }
  return report;
}
