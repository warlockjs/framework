import { fs } from "@warlock.js/fs";
import path from "path";
import { Application, AppOptions, LintToolchain } from "../commands/create-new-app/types";
import { getDatabaseDriver } from "../features/database-drivers";
import { executeCommand, runCommand } from "./exec";
import { insertImportInSortedPosition } from "./insert-import";
import { getPackageManager, getPnpmVersion } from "./package-manager";
import { packageRoot, Template, template } from "./paths";
import {
  BASE_PNPM_BUILD_APPROVALS,
  mergeOnlyBuiltDependencies,
  mergePackageJsonBuildApprovals,
  mergePnpmBuildApprovals,
  pnpmBuildApprovalLayout,
  removeReleaseAgeExclusion,
  requiredPnpmBuildApprovals,
} from "./pnpm-build-approvals";
import { fallbackRange } from "./warlock-versions";

/**
 * Environment for every install the scaffolder spawns.
 *
 * A shell that exports `NODE_ENV=production` makes the package managers skip
 * every devDependency — and still exit 0. The scaffolded project needs its dev
 * toolchain (typescript, vitest, oxlint) to be usable at all, so the install
 * child is pinned to `development` regardless of the ambient environment. A
 * silently incomplete install that reports success is the exact failure mode
 * this file exists to prevent.
 */
export function installEnvironment(): NodeJS.ProcessEnv {
  return { NODE_ENV: "development" };
}

/** True when any ancestor of `targetPath` (starting at its parent) has a pnpm-workspace.yaml. */
export function isInsidePnpmWorkspace(targetPath: string): boolean {
  let dir = path.dirname(path.resolve(targetPath));

  while (true) {
    if (fs.sync.exists(path.join(dir, "pnpm-workspace.yaml"))) return true;
    const parent = path.dirname(dir);
    if (parent === dir) return false;
    dir = parent;
  }
}

export class App {
  /**
   * Resolved files
   */
  protected files: Record<string, FileManager> = {};

  /**
   * Resolved JSON files
   */
  protected jsonFiles: Record<string, JsonFileManager> = {};

  public isInstalled = false;

  public constructor(protected app: Application) {}

  public get options(): AppOptions {
    return this.app.options;
  }

  public use(templateName: Template) {
    fs.sync.dirs.copy(template(templateName), this.path);

    if (fs.sync.files.exists(this.path + "/.env.example")) {
      fs.sync.files.copy(this.path + "/.env.example", this.path + "/.env");
    }

    fs.sync.files.move(this.path + "/_.gitignore", this.path + "/.gitignore");

    // Inside an existing pnpm workspace the parent owns the policy; a per-app
    // workspace file would nest a second workspace root.
    if (isInsidePnpmWorkspace(this.path)) {
      fs.sync.files.remove(path.join(this.path, "pnpm-workspace.yaml"));
    } else if (getPackageManager() === "pnpm") {
      this.fitPnpmSettingsToVersion(BASE_PNPM_BUILD_APPROVALS);
    }

    return this;
  }

  /**
   * Write install-script approvals where the user's pnpm reads them. The
   * template ships the pnpm 10.26+ layout (settings-only pnpm-workspace.yaml
   * with `allowBuilds`); see pnpmBuildApprovalLayout for what older versions
   * need and why.
   */
  protected fitPnpmSettingsToVersion(packages: readonly string[]) {
    const workspacePath = path.join(this.path, "pnpm-workspace.yaml");
    const layout = pnpmBuildApprovalLayout(getPnpmVersion());

    if (layout === "packageJson") {
      // pnpm 7-10.4 refuse a workspace file without `packages:`, and adding
      // one breaks `pnpm add` in the app. The template's other setting,
      // minimumReleaseAgeExclude, does not exist before pnpm 10.16.
      fs.sync.files.remove(workspacePath);
      const packageJsonPath = path.join(this.path, "package.json");
      const packageJson = fs.sync.files.getJson(packageJsonPath) as Record<string, unknown>;
      fs.sync.files.putJson(packageJsonPath, mergePackageJsonBuildApprovals(packageJson, packages));
      // Drop any cached copy so later package.json edits start from this one.
      delete this.jsonFiles[path.resolve(packageJsonPath)];
      return;
    }

    if (!fs.sync.files.exists(workspacePath)) return;

    const current = fs.sync.files.get(workspacePath);
    let next = mergePnpmBuildApprovals(current, packages);

    if (layout === "onlyBuiltDependencies") {
      next = mergeOnlyBuiltDependencies(next, packages);
    }

    if (next !== current) fs.sync.files.put(workspacePath, next);
  }

  public init() {
    return this;
  }

  public terminate() {
    // No longer using outro, using showSuccessScreen instead
  }

  public install() {
    return runCommand(getPackageManager(), ["install"], this.path, {
      env: installEnvironment(),
    });
  }

  /** Record native build approvals before pnpm installs selected feature dependencies. */
  public approveSelectedFeatureBuilds(features: readonly string[]) {
    if (getPackageManager() !== "pnpm") return this;
    const packages = requiredPnpmBuildApprovals(features);
    if (packages.length === 0) return this;
    // Inside a parent workspace the parent's policy decides; leave it alone.
    if (isInsidePnpmWorkspace(this.path)) return this;
    this.fitPnpmSettingsToVersion(packages);
    return this;
  }

  /**
   * Remove the template's `minimumReleaseAgeExclude` once the scaffold's
   * installs are done, so later installs in the app keep pnpm's release-age
   * cooldown for `@warlock.js/*` too. See {@link removeReleaseAgeExclusion}.
   */
  public removeReleaseAgeExclusion() {
    const workspacePath = path.join(this.path, "pnpm-workspace.yaml");

    if (!fs.sync.files.exists(workspacePath)) return this;

    const current = fs.sync.files.get(workspacePath);
    const next = removeReleaseAgeExclusion(current);

    if (next !== current) fs.sync.files.put(workspacePath, next);

    return this;
  }

  public async exec(command: string) {
    const [commandName, ...optionsList] = command.split(" ");
    return await executeCommand(commandName, optionsList, this.path);
  }

  public async git() {
    const { initializeGitRepository } = await import("./project-builder-helpers");
    return await initializeGitRepository(this.path);
  }

  /**
   * Write the project's `package.json`: the project name and the version of
   * every `@warlock.js/*` dependency. No template script names a package
   * manager, so nothing here depends on the one the user chose.
   *
   * `versions` comes from {@link resolveWarlockVersions} — versions the
   * registry has confirmed exist. It is optional because the fluent chain is
   * synchronous; without it every sibling gets the caret range floored to the
   * scaffolder's major, which is always satisfiable by a published release.
   *
   * What it must NEVER do again is stamp the scaffolder's own version blind:
   * the release tooling bumps that version on every build, published or not,
   * so an unverified pin resolves to nothing and the install dies with ETARGET.
   */
  public updatePackageJson(versions: Record<string, string> = {}) {
    const pkg = this.package.replace("name", this.name.replaceAll("/", "-"));

    const content: any = pkg.content;

    const warlockVersion: string = (
      fs.sync.files.getJson(packageRoot("package.json")) as { version: string }
    ).version;
    const defaultRange = fallbackRange(warlockVersion);

    for (const field of ["dependencies", "devDependencies"] as const) {
      const deps = content[field] as Record<string, string> | undefined;
      if (!deps) continue;

      for (const dependency of Object.keys(deps)) {
        if (dependency.startsWith("@warlock.js/")) {
          deps[dependency] = versions[dependency] ?? defaultRange;
        }
      }
    }

    pkg.save();

    return this;
  }

  /** Apply the selected development tools before dependency installation. */
  public configureLintToolchain(toolchain: LintToolchain = this.options.lint ?? "oxc") {
    // Database and web setup may have edited package.json after it was cached.
    delete this.jsonFiles[path.resolve(this.path, "package.json")];
    const pkg = this.package;
    const content = pkg.content as unknown as {
      devDependencies: Record<string, string>;
      scripts: Record<string, string>;
    };
    const deps = content.devDependencies;
    if (toolchain !== "oxc")
      throw new Error("ESLint support was removed in 5.34.0. Oxlint/Oxfmt is the default.");
    deps.typescript = "7.0.2";
    Object.assign(deps, { oxlint: "1.88.0", oxfmt: "0.73.0" });
    content.devDependencies = Object.fromEntries(
      Object.entries(deps).sort(([left], [right]) => left.localeCompare(right)),
    );
    Object.assign(content.scripts, {
      lint: "oxlint --fix ./src --max-warnings=0",
      "lint:check": "oxlint ./src --max-warnings=0",
      format: "oxfmt --ignore-path .gitignore --ignore-path .oxfmtignore --write ./src",
      "format:file": "oxfmt --ignore-path .gitignore --ignore-path .oxfmtignore --write",
      "format:check": "oxfmt --ignore-path .gitignore --ignore-path .oxfmtignore --check ./src",
    });
    pkg.save();

    for (const fileName of [".oxlintrc.json", ".oxfmtrc.json", ".oxfmtignore"]) {
      fs.sync.files.copy(
        packageRoot("templates", "toolchains", "oxc", fileName),
        path.join(this.path, fileName),
      );
    }

    for (const fileName of ["settings.json", "extensions.json"]) {
      fs.sync.files.copy(
        packageRoot("templates", "toolchains", "oxc", ".vscode", fileName),
        path.join(this.path, ".vscode", fileName),
      );
    }

    const config = this.file("warlock.config.ts");
    if (!config.content.includes("healthCheckers:")) {
      config
        .replace(
          "export default defineConfig({",
          `export default defineConfig({
  devServer: {
    healthCheckers: { oxlint: true },
  },`,
        )
        .save();
    }
    return this;
  }

  /**
   * Configure the chosen database driver: wire `DB_DRIVER` / `DB_PORT` into
   * `.env`, AND pin the driver's npm package (`mongodb` / `pg`) into the
   * project's `package.json` dependencies.
   *
   * The dependency is written HERE — before the base `yarn install` — so the
   * driver is pulled deterministically by the very first install. We do NOT
   * rely on the post-copy `warlock add <driver> --no-install` + separate
   * batched install, which can be skipped or fail and leave the driver
   * missing (the "mongodb package is not installed" runtime error).
   */
  public configureDatabaseEnv(driverValue: string) {
    const driver = getDatabaseDriver(driverValue);

    if (!driver) return this;

    // Pin the driver package into dependencies (idempotent — never downgrade).
    const packageJsonPath = path.resolve(this.path, "package.json");
    const packageJson = fs.sync.files.getJson(packageJsonPath) as {
      dependencies?: Record<string, string>;
    };
    packageJson.dependencies = packageJson.dependencies ?? {};
    if (!packageJson.dependencies[driver.package]) {
      packageJson.dependencies[driver.package] = driver.packageVersion;
      fs.sync.files.putJson(packageJsonPath, packageJson);
    }

    // Both files carry the driver defaults: `.env` is what runs, `.env.example`
    // is what the next developer copies.
    for (const fileName of [".env", ".env.example"]) {
      const envPath = this.path + "/" + fileName;
      if (!fs.sync.files.exists(envPath)) continue;

      let envContent = fs.sync.files.get(envPath);

      envContent = envContent.replace(/DB_PORT=\d+/, `DB_PORT=${driver.defaultPort}`);

      if (envContent.includes("DB_DRIVER=")) {
        envContent = envContent.replace(/DB_DRIVER=\w*/, `DB_DRIVER=${driver.value}`);
      } else {
        envContent = envContent.replace(
          /DB_PORT=\d+/,
          `DB_PORT=${driver.defaultPort}\nDB_DRIVER=${driver.value}`,
        );
      }

      // DB_AUTH is Mongo's authSource; no other driver reads it.
      if (driver.value !== "mongodb") {
        envContent = envContent.replace(/^DB_AUTH=.*\r?\n?/m, "");
      }

      fs.sync.files.put(envPath, envContent);
    }

    return this;
  }

  /**
   * Write the correct `src/config/database.ts` for the chosen driver and remove
   * every per-driver variant so the scaffold ships exactly one config file.
   *
   * The template ships a Mongo-shaped `database.ts` (the default) plus a
   * `database.postgres.ts` variant. Mongo keeps the default in place; Postgres
   * overwrites `database.ts` with the Postgres-shaped variant (typed
   * `ConnectionOptions`, `driver: "postgres"`, port 5432, no Mongo-only keys —
   * no `authSource`, `driverOptions`, `replicaSet`, `randomIncrement` /
   * `initialId`). Either way the `.postgres` variant file is deleted afterwards
   * so no leftover config ships in the generated project.
   *
   * For Postgres it also corrects the working `.env`: the Mongo template ships
   * `DB_AUTH=admin`, an `authSource` value Postgres ignores and its config no
   * longer reads, so the line is dropped to keep `.env` and the config in sync.
   * The port is rewritten by {@link configureDatabaseEnv} (driver defaultPort),
   * which runs alongside this in the same branch.
   */
  public configureDatabaseConfig(driverValue: string) {
    const configDir = path.resolve(this.path, "src/config");
    const databasePath = path.resolve(configDir, "database.ts");
    const postgresVariantPath = path.resolve(configDir, "database.postgres.ts");

    if (driverValue === "postgres" && fs.sync.files.exists(postgresVariantPath)) {
      fs.sync.files.put(databasePath, fs.sync.files.get(postgresVariantPath));

      const envPath = this.path + "/.env";

      if (fs.sync.files.exists(envPath)) {
        const envContent = fs.sync.files.get(envPath);
        // Drop the Mongo-only DB_AUTH line entirely (its whole line, so no blank
        // gap is left behind). Postgres has no authSource concept.
        fs.sync.files.put(envPath, envContent.replace(/^DB_AUTH=.*\r?\n?/m, ""));
      }
    }

    // Whatever the driver, no per-driver variant may survive into the scaffold.
    fs.sync.files.remove(postgresVariantPath);

    return this;
  }

  /**
   * Remove the database layer for a "no database" scaffold.
   *
   * Deletes `src/config/database.ts` (and a `.tsx` / per-driver variant if
   * present) from the freshly-copied template. The framework's database
   * connector is config-gated on that file — with it gone,
   * `config.get("database")` is undefined and the connector no-ops, so the app
   * boots with no database wired and no driver package pulled. The `DB_*` lines
   * in `.env` are left in place (harmless: no config reads them) as a ready
   * template for adding a database back later.
   */
  public removeDatabaseConfig() {
    const configDir = path.resolve(this.path, "src/config");

    for (const fileName of ["database.ts", "database.tsx", "database.postgres.ts"]) {
      fs.sync.files.remove(path.resolve(configDir, fileName));
    }

    return this;
  }

  /**
   * Strip everything model-backed for a "no database" scaffold.
   *
   * The template's `users`, `auth` and `posts` modules all sit on cascade models
   * and migrations (the auth module also needs the `User` model for tokens and
   * OTP storage), so a project without a database cannot keep them. This removes
   * those modules and rewrites every file that referenced them, so the result
   * has no dangling imports:
   *
   * - `src/app/{users,auth,posts}` and `src/config/auth.ts` are deleted;
   * - `warlock.config.ts` drops the auth commands and migrations;
   * - `src/app/shared/utils/router.ts` keeps `publicRoutes` only (`guarded`
   *   needs `@warlock.js/auth`);
   * - the `@warlock.js/auth` module augmentation leaves `src/typings.d.ts`;
   * - `.env` / `.env.example` lose every `DB_*` line and the JWT secrets;
   * - `package.json` drops `@warlock.js/auth` and the migrate / seed / jwt /
   *   model-generator scripts.
   *
   * What stays: home, contact and locale (web only), uploads and shared.
   */
  public removeDatabaseModules() {
    const remove = (relativePath: string) => {
      const target = path.resolve(this.path, relativePath);
      fs.sync.dirs.remove(target);
    };

    for (const entry of ["src/app/users", "src/app/auth", "src/app/posts", "src/config/auth.ts"]) {
      remove(entry);
    }

    const write = (relativePath: string, transform: (content: string) => string) => {
      const target = path.resolve(this.path, relativePath);
      if (!fs.sync.files.exists(target)) return;
      const content = fs.sync.files.get(target);
      const next = transform(content);
      if (next !== content) fs.sync.files.put(target, next);
    };

    fs.sync.files.put(
      path.resolve(this.path, "warlock.config.ts"),
      `import { defineConfig } from "@warlock.js/core";

export default defineConfig({
  build: { budgets: { page: { js: "150kb", css: "50kb" }, mode: "error" } },
});
`,
    );

    write("src/app/shared/utils/router.ts", (content) =>
      content
        .replace(/^import \{ authMiddleware \} from "@warlock\.js\/auth";\r?\n/m, "")
        .replace(/\r?\n\/\*\*\r?\n \* Require an authenticated user[\s\S]*$/, "\n"),
    );

    write("src/typings.d.ts", (content) =>
      content.replace(/declare module "@warlock\.js\/auth" \{[\s\S]*?\r?\n\}\r?\n\r?\n?/, ""),
    );

    for (const envFile of [".env", ".env.example"]) {
      write(envFile, (content) =>
        content
          .replace(/^# Database Configurations\r?\n/m, "")
          .replace(/^DB_[A-Z_]*=.*\r?\n?/gm, "")
          .replace(/^JWT_[A-Z_]*=.*\r?\n?/gm, "")
          .replace(/(\r?\n){3,}/g, "\n\n"),
      );
    }

    const packageJsonPath = path.resolve(this.path, "package.json");
    const packageJson = fs.sync.files.getJson(packageJsonPath) as {
      dependencies?: Record<string, string>;
      scripts?: Record<string, string>;
    };

    if (packageJson.dependencies) delete packageJson.dependencies["@warlock.js/auth"];

    for (const script of [
      "seed",
      "migrate",
      "migrate.fresh",
      "migrate.list",
      "jwt",
      "gen.m",
      "gen.mig",
      "gen.r",
    ]) {
      delete packageJson.scripts?.[script];
    }

    fs.sync.files.putJson(packageJsonPath, packageJson);
    delete this.jsonFiles[path.resolve(packageJsonPath)];

    write("README.md", (content) =>
      content
        .replace(/^## Authentication\r?\n[\s\S]*?(?=^## )/m, "")
        .replace(/^\| `npm run (migrate|migrate\.fresh|migrate\.list|seed|jwt)`.*\r?\n/gm, "")
        .replace("(users, auth, posts, …)", "(home, contact, …)")
        .replace(
          /The example modules \(`users`, `auth`, `posts`\) are there to show the patterns —\r?\nkeep, change or delete them\./,
          "This app was scaffolded without a database, so it has no model-backed example modules\n(`users`, `auth`, `posts`). Add a database later with `warlock add mongodb` or\n`warlock add postgres`.",
        ),
    );

    write("AGENTS.md", (content) => content.replace(/^- `npm run (migrate|seed)[^\n]*\r?\n/gm, ""));

    return this;
  }

  /**
   * Configure the web starter only when the web feature owns `/`.
   *
   * A dependency-free HTTP response is retained without web; otherwise the
   * SSR page loader owns the route.
   * Exactly one survives the scaffold: web projects keep the SSR page and API
   * example; every other project keeps the dependency-free JSON controller.
   */
  public configureWebStarter(
    useWeb: boolean,
    versions: Record<string, string> = {},
    withoutTailwind = false,
  ) {
    const remove = (relativePath: string) => {
      const target = path.resolve(this.path, relativePath);
      fs.sync.dirs.remove(target);
    };

    if (!useWeb) {
      for (const entry of [
        "src/web",
        // Its only content is a type from `@warlock.js/web`, which a non-web
        // project does not install. `warlock add sitemap` recreates it if needed.
        "src/config/web.ts",
        // The server page cache belongs to web pages; an API-only app has none.
        "src/config/pageCache.ts",
        "e2e/home.e2e.ts",
        "src/app/contact",
        "src/app/locale",
        "src/shared",
        "postcss.config.mjs",
        "skills/web-code-standards",
      ]) {
        remove(entry);
      }

      for (const envFile of [".env", ".env.example"]) {
        const envPath = path.resolve(this.path, envFile);
        if (!fs.sync.exists(envPath)) continue;

        fs.sync.files.put(
          envPath,
          fs.sync.files
            .get(envPath)
            .replace(/^# Page cache namespace[^\n]*\r?\nPAGE_CACHE_NAMESPACE=\r?\n/m, ""),
        );
      }

      const agentsPath = path.resolve(this.path, "AGENTS.md");
      const agents = fs.sync.files.get(agentsPath);
      fs.sync.files.put(agentsPath, agents.replace(/^.*\*\*web-code-standards\*\*.*\r?\n/m, ""));

      const tsconfigPath = path.resolve(this.path, "tsconfig.json");
      const tsconfig = fs.sync.files.get(tsconfigPath);
      fs.sync.files.put(
        tsconfigPath,
        tsconfig
          .replace('      "web/*": ["./src/web/*"],\n', "")
          .replace('      "@shared/*": ["./src/shared/*"]\n', ""),
      );

      return this;
    }

    // The SSR page owns `/`; its loader still uses src/app/home/services.
    remove("src/app/home/controllers/home-page.controller.ts");
    remove("src/app/home/routes.ts");

    const packageJsonPath = path.resolve(this.path, "package.json");
    const packageJson = fs.sync.files.getJson(packageJsonPath) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    packageJson.dependencies = {
      ...packageJson.dependencies,
      // The config imported below needs this package the moment `warlock` boots
      // it, and the first install runs before any `warlock add web`. Without
      // it every later `warlock add` dies loading `warlock.config.ts`. Lockstep:
      // it takes the version the scaffolder resolved for core.
      "@warlock.js/web":
        versions["@warlock.js/web"] ??
        versions["@warlock.js/core"] ??
        packageJson.dependencies?.["@warlock.js/core"] ??
        fallbackRange(
          (fs.sync.files.getJson(packageRoot("package.json")) as { version: string }).version,
        ),
      "@mongez/http": "^3.5.3",
      "@mongez/react-form": "^4.1.1",
    };
    // The Mantine kit replaces Tailwind: the starter then carries neither the
    // dependencies nor the PostCSS config nor the stylesheet's Tailwind import,
    // and `warlock add mantine` writes its own PostCSS config and imports.
    if (!withoutTailwind) {
      packageJson.devDependencies = {
        ...packageJson.devDependencies,
        "@tailwindcss/postcss": "^4.1.16",
        tailwindcss: "^4.1.16",
      };
    }
    fs.sync.files.putJson(packageJsonPath, packageJson);

    if (withoutTailwind) {
      remove("postcss.config.mjs");
      const cssPath = path.resolve(this.path, "src/web/app.css");
      if (fs.sync.exists(cssPath)) {
        fs.sync.files.put(
          cssPath,
          fs.sync.files.get(cssPath).replace(/^@import "tailwindcss";\r?\n/m, ""),
        );
      }
    }

    const configPath = path.resolve(this.path, "warlock.config.ts");
    const config = fs.sync.files.get(configPath);
    if (!config.includes('"@warlock.js/web/connector"')) {
      // Inserted in sorted position, not prepended. The generated app formats
      // with `@ianvs/prettier-plugin-sort-imports`, so an import pushed to the top
      // of a file that already imports `@warlock.js/auth` and `@warlock.js/core`
      // is out of order the moment it is written — and the developer meets it as
      // a `prettier/prettier` error on their first `warlock dev`, in a file they
      // did not write.
      const withConnector = insertImportInSortedPosition(
        config,
        'import { webConnector } from "@warlock.js/web/connector";',
        "@warlock.js/web/connector",
      );

      fs.sync.files.put(
        configPath,
        // A web page includes React, the kit provider and generated form controls.
        withConnector
          .replace('js: "150kb"', withoutTailwind ? 'js: "200kb"' : 'js: "175kb"')
          .replace(
            "export default defineConfig({",
            "export default defineConfig({\n  connectors: [webConnector()],",
          ),
      );
    }

    return this;
  }

  /**
   * Write the generated `package.json`'s `agentKit` block.
   *
   * - `pick`: the allowlist of packages whose skills `agent-kit sync` copies
   *   into the coding agent's skills folder — every `@warlock.js/*` and
   *   `@mongez/*` package the project depends on. Without it, sync copies the
   *   `skills/` folder of EVERY package in `node_modules` (transitive ones
   *   included), so any dependency could hand the developer's agent
   *   instructions on the next install. `warlock add` appends the framework
   *   packages it installs later.
   * - `targets`: only when the selection is not the default (`claude`); the
   *   template's own `postinstall` (`agent-kit init && agent-kit sync`) already
   *   targets `claude`.
   */
  public configureAgentKitTargets(agents: string[]) {
    const packageJsonPath = path.resolve(this.path, "package.json");
    if (!fs.sync.files.exists(packageJsonPath)) return this;

    const packageJson = fs.sync.files.getJson(packageJsonPath) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
      agentKit?: { targets?: string[]; pick?: Record<string, true | string[]> };
    };

    const isDefault = agents.length === 1 && agents[0] === "claude";
    const pick: Record<string, true | string[]> = { ...packageJson.agentKit?.pick };

    for (const name of agentKitSkillPackages(packageJson)) {
      pick[name] ??= true;
    }

    packageJson.agentKit = {
      ...packageJson.agentKit,
      ...(isDefault ? {} : { targets: agents }),
      pick: Object.fromEntries(Object.entries(pick).sort(([a], [b]) => a.localeCompare(b))),
    };
    fs.sync.files.putJson(packageJsonPath, packageJson);
    delete this.jsonFiles[packageJsonPath];

    return this;
  }

  /**
   * Install the selected optional features by delegating to the project's own
   * `warlock add`. `--no-install` records every dependency in package.json and
   * ejects configs / scripts / setup hooks WITHOUT installing — the caller runs
   * one batched install afterwards. Versions come from core's feature map, so
   * the scaffolder never duplicates them.
   *
   * `--no-install` is passed LAST on purpose: the CLI parser treats the
   * positional after a bare flag as that flag's value, so it must follow the
   * feature list, not precede it.
   *
   * `npx --no` runs the project's own `warlock` bin and fails when it is
   * missing, instead of downloading whatever package holds the unscoped
   * `warlock` name from the registry and running it.
   */
  public async installFeatures(features: string[]) {
    if (features.length === 0) return true;

    return this.exec(`npx --no warlock add ${features.join(" ")} --no-install`);
  }

  /**
   * Force a single copy of `vite` when the project ends up with BOTH `vite`
   * (written by the `web` feature) and `vitest` (always in the template).
   *
   * `vitest` depends on vite through a wide range of its own
   * (`^6 || ^7 || ^8`), which resolves to a DIFFERENT major than the range the
   * feature map pins. Yarn 1 then has to nest the second copy under
   * `vitest/node_modules` and dies on its own linker invariant:
   *
   *     error Invariant Violation: could not find a copy of vite to link in
   *       <project>/node_modules/vitest/node_modules
   *
   * It aborts BEFORE `node_modules/.bin` is written, so `warlock` is never
   * linked and the very first `yarn dev` fails with "'warlock' is not
   * recognized". npm and pnpm nest happily and never hit this — for them the
   * `overrides` twin below is one copy instead of two, not a crash fix.
   *
   * The pin is READ BACK from whatever range the project's own package.json
   * declares, never re-stated as a literal here: the feature map in
   * `@warlock.js/core` owns the version, and a second copy of it would drift
   * the moment that one moves.
   *
   * Returns whether a pin was written, so the caller (and its spec) can assert
   * it instead of assuming it.
   */
  public pinViteResolution() {
    const packageJsonPath = path.resolve(this.path, "package.json");

    if (!fs.sync.files.exists(packageJsonPath)) return false;

    const packageJson = fs.sync.files.getJson(packageJsonPath) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
      resolutions?: Record<string, string>;
      overrides?: Record<string, string>;
    };

    const declaredRange = (name: string) =>
      packageJson.dependencies?.[name] ?? packageJson.devDependencies?.[name];

    const viteRange = declaredRange("vite");

    // No vite, or no vitest to conflict with it — nothing to pin. Writing a
    // resolution for a package the project does not depend on would only
    // freeze a transitive tree nobody asked us to freeze.
    if (!viteRange || !declaredRange("vitest")) return false;

    // yarn 1 / yarn berry read `resolutions`; npm 8+ and pnpm read `overrides`.
    packageJson.resolutions = { ...packageJson.resolutions, vite: viteRange };
    packageJson.overrides = { ...packageJson.overrides, vite: viteRange };

    fs.sync.files.putJson(packageJsonPath, packageJson);

    return true;
  }

  /**
   * Get package json file
   */
  public get package() {
    return this.json("package.json");
  }

  public updateDotEnv() {
    this.file(".env").replaceAll("appName", this.name).save();

    return this;
  }

  /**
   * Get env file to update
   */
  public get env() {
    return this.file(".env");
  }

  public get name() {
    return this.app.appName;
  }

  public get path() {
    return this.app.appPath;
  }

  public file(relativePath: string) {
    const fullPath = path.resolve(this.path, relativePath);

    if (!this.files[fullPath]) {
      this.files[fullPath] = file(fullPath);
    }

    return this.files[fullPath];
  }

  public json(relativePath: string): JsonFileManager {
    const fullPath = path.resolve(this.path, relativePath);

    if (!this.jsonFiles[fullPath]) {
      this.jsonFiles[fullPath] = jsonFile(fullPath);
    }

    return this.jsonFiles[fullPath];
  }
}

/** Scopes whose packages' skills a generated app syncs into its coding agent. */
const AGENT_KIT_SKILL_SCOPES = ["@warlock.js/", "@mongez/"];

/** The dependency names (dependencies and devDependencies) whose skills `agent-kit sync` may copy. */
export function agentKitSkillPackages(packageJson: {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}): string[] {
  return [
    ...Object.keys(packageJson.dependencies ?? {}),
    ...Object.keys(packageJson.devDependencies ?? {}),
  ]
    .filter((name) => AGENT_KIT_SKILL_SCOPES.some((scope) => name.startsWith(scope)))
    .sort();
}

export function app(app: Application) {
  return new App(app);
}

export class FileManager {
  public content!: string;
  public constructor(protected filePath: string) {
    this.parseContent();
  }

  protected parseContent() {
    this.content = fs.sync.files.get(this.filePath);
  }

  public replace(search: string, replace: string) {
    this.content = this.content.replace(search, replace);

    return this;
  }

  public replaceAll(search: string, replace: string) {
    this.content = this.content.replaceAll(search, replace);

    return this;
  }

  public save() {
    fs.sync.files.put(this.filePath, this.content);
  }
}

export class JsonFileManager extends FileManager {
  protected parseContent() {
    this.content = fs.sync.files.getJson(this.filePath);
  }

  public save() {
    fs.sync.files.putJson(this.filePath, this.content);
  }

  public has(key: string) {
    return this.content[key] !== undefined;
  }

  public replace(key: string, value: any) {
    this.content[key] = value;

    return this;
  }

  public replaceAll(key: string, value: any) {
    const contentAsString = JSON.stringify(this.content);

    this.content = JSON.parse(contentAsString.replaceAll(key, value));

    return this;
  }
}

export function file(path: string) {
  return new FileManager(path);
}

export function jsonFile(path: string) {
  return new JsonFileManager(path);
}
