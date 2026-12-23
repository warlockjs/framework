import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { checkFileConventions } from "../../../../tooling/check/conventions-step";
import { pluralName, singularName } from "../utils/name-parser";
import {
  crudCreateControllerStub,
  crudCreateServiceStub,
  crudDeleteControllerStub,
  crudDeleteServiceStub,
  crudGetServiceStub,
  crudListControllerStub,
  crudListServiceStub,
  crudModelStub,
  crudRepositoryStub,
  crudRoutesStub,
  crudSeedStub,
  crudShowControllerStub,
  crudUpdateControllerStub,
  crudUpdateServiceStub,
  repositoryStub,
  resourceStub,
} from "./stubs";

/**
 * Every `@warlock.js/core` type a generated file NAMES must also be IMPORTED,
 * or the file it emits does not typecheck and `npm run build` goes red on code
 * the developer never wrote. `crudRepositoryStub` (what `generate.module`
 * emits) referenced `RepositoryOptions` in `defaultOptions: RepositoryOptions`
 * while importing only `TypedRepositoryOptions` — finding c2785f56. This gate
 * asserts the type-import covers what the body uses.
 */
describe("crudRepositoryStub — generated repository is self-consistent (c2785f56)", () => {
  const source = crudRepositoryStub(pluralName("post"));

  /** The names in `import type { ... } from "@warlock.js/core"`. */
  const typeImport = source.match(/import type \{([^}]*)\} from "@warlock\.js\/core"/);
  const importedTypes = (typeImport?.[1] ?? "")
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);

  it("imports every @warlock.js/core type it references", () => {
    // RepositoryOptions is used in `public defaultOptions: RepositoryOptions`.
    for (const referenced of ["FilterRules", "RepositoryOptions", "TypedRepositoryOptions"]) {
      if (source.includes(referenced)) {
        expect(importedTypes).toContain(referenced);
      }
    }
  });

  it("specifically imports RepositoryOptions, since defaultOptions is typed with it", () => {
    expect(source).toMatch(/defaultOptions:\s*RepositoryOptions/);
    expect(importedTypes).toContain("RepositoryOptions");
  });
});

/**
 * A generated seed stub calls `create({})` with placeholder data, which fails
 * required-field validation and aborts the WHOLE `warlock seed` run (finding
 * c1fece2e). So the stub must be disabled until the developer fills it in.
 */
/**
 * Owner ruling (Hasan 2026-09-12): remove `.required()` from emitted templates
 * — seal is required-by-default, so the call is a redundant no-op that teaches
 * "omitting it = optional", which is false. The method stays in seal (docs
 * mention it); generated/starter code must not use it.
 */
describe("emitted templates carry no redundant .required() (Hasan ruling)", () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const files = {
    "generate templates": path.join(here, "stubs.ts"),
    "starter/generation stubs": path.join(here, "../../../../generations/stubs.ts"),
  };

  for (const [label, file] of Object.entries(files)) {
    it(`${label} emit no .required()`, () => {
      expect(readFileSync(file, "utf-8")).not.toContain(".required()");
    });
  }
});

describe("crudSeedStub — a fresh seed stub is inert (c1fece2e)", () => {
  const source = crudSeedStub(pluralName("post"));

  it("is generated disabled so an unfilled stub cannot abort `warlock seed`", () => {
    // Strip line comments first: the guiding comment legitimately mentions
    // "set enabled: true", and only the actual OPTION value is under test.
    const code = source.replace(/\/\/.*$/gm, "");
    expect(code).toMatch(/enabled:\s*false/);
    expect(code).not.toMatch(/enabled:\s*true/);
  });
});

/**
 * C4 B2/B3: generate.resource emitted an instance `schema` (serialized to `{}`),
 * generate.repository imported a non-existent `FilterByOptions` and called
 * non-existent `withDefaultOptions()` / `withDefaultFilters()`.
 */
describe("repositoryStub / resourceStub use real exports", () => {
  const repo = repositoryStub(pluralName("post"));
  const resource = resourceStub(pluralName("post"));

  it("repositoryStub does not reference removed APIs", () => {
    expect(repo).not.toContain("FilterByOptions");
    expect(repo).not.toContain("withDefaultOptions");
    expect(repo).not.toContain("withDefaultFilters");
  });

  it("repositoryStub imports only names core exports", () => {
    const names = (repo.match(/import type \{([^}]*)\} from "@warlock\.js\/core"/)?.[1] ?? "")
      .split(",")
      .map((n) => n.trim())
      .filter(Boolean);
    expect(names).toEqual(["FilterRules", "RepositoryOptions", "TypedRepositoryOptions"]);
  });

  it("resourceStub declares a static schema", () => {
    expect(resource).toContain("public static schema");
    expect(resource).not.toMatch(/^\s*public schema/m);
  });
});

describe("generated modules pass the conventions `warlock check` enforces", () => {
  it("validates the list query instead of forwarding request.all()", () => {
    const source = crudListControllerStub(pluralName("post"));

    expect(source).not.toContain("request.all()");
    expect(source).toContain("request.validated()");
    expect(source).toContain("listPostsController.validation = {");
    expect(source).toMatch(/limit: v\.numeric\(\)\.min\(1\)\.max\(100\)/);
  });

  it("registers the CRUD routes inside a guarded group", () => {
    expect(crudRoutesStub(pluralName("post"))).toMatch(
      /guarded\(\(\) => \{\n  router\n    \.route/,
    );
  });

  it("reports no source convention problem in the generated routes and list controller", () => {
    const posts = pluralName("post");
    const problems = [
      ...checkFileConventions("src/app/posts/routes.ts", crudRoutesStub(posts), "/nonexistent"),
      ...checkFileConventions(
        "src/app/posts/controllers/list-posts.controller.ts",
        crudListControllerStub(posts),
        "/nonexistent",
      ),
    ];

    expect(problems.map((problem) => `${problem.file} ${problem.code}`)).toEqual([]);
  });
});

describe("a generated module reaches its data through the repository", () => {
  const posts = pluralName("posts");
  const post = singularName("posts");
  const repositoryCodes = /^WL90(28|29|30)$/;

  /** Writes the generated files into a temporary app and returns their repository warnings. */
  function repositoryWarnings(files: Record<string, string>): string[] {
    const root = mkdtempSync(path.join(os.tmpdir(), "warlock-generated-"));
    const all: Record<string, string> = {
      "models/post/post.model.ts": crudModelStub(post),
      "models/post/index.ts": 'export * from "./post.model";\n',
      ...files,
    };

    try {
      for (const [file, source] of Object.entries(all)) {
        const target = path.join(root, "src/app/posts", file);

        mkdirSync(path.dirname(target), { recursive: true });
        writeFileSync(target, source);
      }

      return Object.entries(all).flatMap(([file, source]) =>
        checkFileConventions(`src/app/posts/${file}`, source, root)
          .filter((problem) => repositoryCodes.test(problem.code))
          .map((problem) => `${file} ${problem.code}`),
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  it("creates through the repository in the create service", () => {
    const source = crudCreateServiceStub(post);

    expect(source).toContain('import { postsRepository } from "../repositories/posts.repository";');
    expect(source).toContain("postsRepository.create(data)");
    expect(source).not.toContain("Post.create(");
  });

  it("raises no repository warning on any generated file", () => {
    expect(
      repositoryWarnings({
        "repositories/posts.repository.ts": crudRepositoryStub(posts),
        "services/create-post.service.ts": crudCreateServiceStub(post),
        "services/update-post.service.ts": crudUpdateServiceStub(post),
        "services/list-posts.service.ts": crudListServiceStub(posts),
        "services/get-post.service.ts": crudGetServiceStub(post),
        "services/delete-post.service.ts": crudDeleteServiceStub(post),
        "controllers/create-post.controller.ts": crudCreateControllerStub(post),
        "controllers/update-post.controller.ts": crudUpdateControllerStub(post),
        "controllers/list-posts.controller.ts": crudListControllerStub(posts),
        "controllers/get-post.controller.ts": crudShowControllerStub(post),
        "controllers/delete-post.controller.ts": crudDeleteControllerStub(post),
      }),
    ).toEqual([]);
  });

  it("raises no repository warning on a standalone repository", () => {
    expect(
      repositoryWarnings({ "repositories/posts.repository.ts": repositoryStub(posts) }),
    ).toEqual([]);
  });

  it("does warn about a service that calls the generated model", () => {
    expect(
      repositoryWarnings({
        "services/create-post.service.ts":
          'import { Post } from "../models/post";\nexport const createPost = () => Post.create({});\n',
      }),
    ).toEqual(["services/create-post.service.ts WL9028"]);
  });
});
