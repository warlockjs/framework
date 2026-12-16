import { colors } from "@mongez/copper";
import { updateAppSkills } from "../../updater/app-skills";
import { updateWarlockPackages } from "../../updater/update-warlock-packages";
import { command } from "../../commands/cli-command";

export const updateCommand = command({
  name: "update",
  description: "Update all @warlock.js packages in this project to their latest version",
  action: async (data) => {
    // `parseCliArgs` camelCases every flag, so `--no-install` arrives as
    // `options.noInstall` (not `options["no-install"]`).
    const check = Boolean(data.options.check);
    const dryRun = check || Boolean(data.options.dryRun);

    const skillsOnly = Boolean(data.options.skillsOnly);
    const diff = Boolean(data.options.diff);
    if (diff && !skillsOnly)
      throw new Error("Use --diff with --skills-only to preview app skills.");
    if (skillsOnly) {
      if (data.options.noSkills || data.options.noInstall) {
        throw new Error("--skills-only cannot be combined with --no-skills or --no-install.");
      }
      const result = updateAppSkills(process.cwd(), { dryRun, diff });
      if (result.failed) throw new Error("Some app skills could not be checked or synced.");
      if (!result.updates.length && !result.review.length) {
        console.log("No app skill changes found.");
      }
      if (check && result.updates.length) process.exit(1);
      return;
    }

    const result = await updateWarlockPackages({
      install: !data.options.noInstall,
      skills: !data.options.noSkills,
      dryRun,
    });

    // `updateWarlockPackages` resolves on a failed install so the dev-server
    // shortcut can survive it; a one-shot CLI run must still exit non-zero.
    if (result.outcome === "install-failed" || result.outcome === "npm-too-old") {
      throw result.error ?? new Error("Package manager install failed.");
    }

    // `--check` must not pass blind: an unanswered registry is exit 2.
    if (check && result.outcome === "registry-unreachable") {
      process.exit(2);
    }

    // `--check` is a gate, so its exit code carries the answer: 0 current,
    // 1 behind, 2 registry unreachable. `--dry-run` only reports, and always succeeds.
    if (check && result.outcome === "outdated") {
      console.log(
        colors.dim("Run ") +
          colors.cyan("warlock update") +
          colors.dim(" to apply these, or --dry-run to preview without a gate."),
      );
      process.exit(1);
    }
  },
  options: [
    {
      text: "--skills-only",
      description:
        "Refresh unchanged project skills from the installed core without a package update",
      type: "boolean",
    },
    {
      text: "--diff",
      description: "With --skills-only, show local differences without writing files",
      type: "boolean",
    },
    {
      text: "--no-skills",
      description: "Skip the project skills refresh",
      type: "boolean",
    },
    {
      text: "--no-install",
      description:
        "Rewrite the @warlock.js versions in package.json without running the package manager install",
      type: "boolean",
    },
    {
      text: "--dry-run",
      description: "Show which packages would be updated without changing package.json",
      type: "boolean",
    },
    {
      text: "--check",
      description:
        "Like --dry-run, but exits 1 when any package is behind — a CI gate for staying current",
      type: "boolean",
    },
  ],
});
