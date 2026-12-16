/**
 * Ship the create-warlock project skills with core, outside agent-kit's package
 * skills directory. The updater can then read the freshly installed templates
 * from disk even when the running CLI belongs to the preceding release.
 */
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const packages = path.resolve(import.meta.dirname, "../packages");
const source = path.join(packages, "create-warlock/templates/warlock/skills");
const destination = path.join(packages, "core/app-skills.json");
const previous = JSON.parse(readFileSync(destination, "utf8"));
const entries = {};

for (const name of readdirSync(source).toSorted()) {
  const template = readFileSync(path.join(source, name, "SKILL.md"), "utf8").replace(/\r\n/g, "\n");
  const prior = previous[name];
  const hashes = new Set(prior?.previous ?? []);

  if (prior && prior.template !== template) {
    hashes.add(createHash("sha256").update(prior.template).digest("hex"));
  }

  hashes.delete(createHash("sha256").update(template).digest("hex"));
  entries[name] = { previous: [...hashes].toSorted(), template };
}

writeFileSync(destination, JSON.stringify(entries, null, 2) + "\n");
console.log("Updated packages/core/app-skills.json from create-warlock.");
