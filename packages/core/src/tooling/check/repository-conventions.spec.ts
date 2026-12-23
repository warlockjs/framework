import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkFileConventions, runConventions } from "./conventions-step";

let root: string;

function write(relative: string, source: string): void {
  const file = path.join(root, relative);

  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, source);
}

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "warlock-repositories-"));
  write(
    "src/app/users/models/user/user.model.ts",
    'import { Auth } from "@warlock.js/auth";\nexport class User extends Auth {}\n',
  );
  write("src/app/users/models/user/index.ts", 'export * from "./user.model";\n');
  write(
    "src/app/posts/models/post.model.ts",
    'import { Model } from "@warlock.js/cascade";\nclass Base extends Model {}\nexport default class Post extends Base {}\n',
  );
  write("src/app/posts/services/mailer.ts", "export class Mailer {}\n");
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function codes(file: string, source: string): string[] {
  write(file, source);

  return checkFileConventions(file, source, root)
    .map((problem) => problem.code)
    .filter((code) => /^WL90(28|29|30)$/.test(code));
}

const USER = 'import { User } from "app/users/models/user";\n';
const POST = 'import Post from "../models/post.model";\n';

describe("WL9028: a model called from a service or controller", () => {
  const service = "src/app/posts/services/publish.service.ts";

  it("warns for data calls on an imported model, through barrels and base classes", () => {
    write(service, "");

    const source = `${USER}${POST}export async function publishService(id: string) {
  await User.find(id);
  await Post.query().where("id", id).get();
  return Post.create({});
}
`;
    const problems = checkFileConventions(service, source, root).filter(
      (problem) => problem.code === "WL9028",
    );

    expect(problems.map((problem) => problem.line)).toEqual([4, 5, 6]);
    expect(problems.every((problem) => problem.severity === "warning")).toBe(true);
    expect(
      codes("src/app/posts/controllers/show.controller.ts", `${USER}User.first({});\n`),
    ).toEqual(["WL9028"]);
  });

  it("leaves instance calls, non-models and non-data statics alone", () => {
    const source = `${USER}import { Mailer } from "./mailer";
export async function publishService(user: User) {
  user.merge({});
  await user.save();
  Mailer.create();
  Date.now();
  User.events();
}
`;

    expect(codes(service, source)).toEqual([]);
    expect(codes(service, "class Report { static find() {} }\nReport.find();\n")).toEqual([]);
  });

  it("ignores repositories, models, seeds, migrations, commands and tests", () => {
    const source = `${USER}User.create({});\n`;

    for (const file of [
      "src/app/users/repositories/users.repository.ts",
      "src/app/users/models/user/user.hooks.ts",
      "src/app/users/seeds/users.seed.ts",
      "src/app/users/commands/import.command.ts",
      "src/app/users/services/users.service.spec.ts",
      "src/app/users/tests/make-user.service.ts",
    ]) {
      expect(codes(file, source), file).not.toContain("WL9028");
    }
  });

  it("can be silenced on the line", () => {
    const source = `${USER}// warlock-check-ignore WL9028 -- raw upsert\nUser.upsert({}, {});\n`;

    expect(codes(service, source)).toEqual([]);
  });
});

describe("WL9029: a repository that is not a RepositoryManager", () => {
  const file = "src/app/users/repositories/users.repository.ts";

  it("warns for a plain object or class over a model", () => {
    expect(codes(file, `${USER}export const usersRepository = { all: () => [User] };\n`)).toEqual([
      "WL9029",
    ]);
    expect(codes(file, `${USER}export class UsersRepository { user?: User }\n`)).toEqual([
      "WL9029",
    ]);
  });

  it("accepts a RepositoryManager, directly or through a project base", () => {
    write(
      "src/app/shared/base-repository.ts",
      'import { RepositoryManager } from "@warlock.js/core";\nexport abstract class BaseRepository<T> extends RepositoryManager<T> {}\n',
    );

    expect(
      codes(
        file,
        `${USER}import { BaseRepository } from "../../shared/base-repository";
class UsersRepository extends BaseRepository<User> { public source = User; }
export const usersRepository = new UsersRepository();
`,
      ),
    ).toEqual([]);
  });

  it("leaves a repository that touches no model, or has an unknown base, alone", () => {
    expect(codes(file, "export const ratesRepository = { get: () => fetch('/') };\n")).toEqual([]);
    expect(
      codes(
        file,
        `${USER}import { Base } from "some-package";\nexport class UsersRepository extends Base<User> {}\n`,
      ),
    ).toEqual([]);
  });
});

describe("WL9030: a method that only repeats a built-in", () => {
  const file = "src/app/users/repositories/users.repository.ts";

  function repository(body: string): string {
    return `import { RepositoryManager } from "@warlock.js/core";
${USER}class UsersRepository extends RepositoryManager<User> {
  public source = User;
  ${body}
}
`;
  }

  it.each([
    "public findById(id: string) { return this.find(id); }",
    "public async findById(id: string) { return await User.find(id); }",
    "public findById = (id: string) => this.source.find(id);",
    "public make(data: object) { return User.create(data); }",
    "public getByColumn(column: string, value: string) { return this.findBy(column, value); }",
  ])("warns for %s", (body) => {
    expect(codes(file, repository(body))).toEqual(["WL9030"]);
  });

  it("warns in a plain object too", () => {
    expect(
      codes(
        file,
        `${USER}export const usersRepository = { findById: (id: string) => User.find(id) };\n`,
      ),
    ).toEqual(["WL9029", "WL9030"]);
  });

  it.each([
    'public findByEmail(email: string) { return this.findBy("email", email); }',
    'public findById(id: string) { return User.query().where("id", id).whereNull("deletedAt").first(); }',
    "public findById(id: string) { return User.with('roles').find(id); }",
    "public findById(id: string) { return this.find(Number(id)); }",
    "public findById(id: string, options: object) { return this.find(id); }",
    "public findByIds(ids: string) { return this.findActive(ids) ?? null; }",
    "public remove(filter: object) { return User.delete(filter); }",
    "public async findById(id: string) { const user = await this.find(id); return user; }",
  ])("accepts %s", (body) => {
    expect(codes(file, repository(body))).toEqual([]);
  });
});

describe("the output cap", () => {
  const files = Array.from(
    { length: 4 },
    (_, index) => `src/app/users/services/find-${index}.service.ts`,
  );

  beforeEach(() => {
    for (const file of files) write(file, `${USER}User.all();\nUser.first({});\n`);
  });

  function run() {
    return runConventions(root, files).filter((problem) => problem.code === "WL9028");
  }

  it("lists 10 findings and a summary by default", () => {
    write("src/app/users/services/find-4.service.ts", `${USER}User.all();\nUser.first({});\n`);
    files.push(
      "src/app/users/services/find-4.service.ts",
      "src/app/users/services/find-5.service.ts",
    );
    write("src/app/users/services/find-5.service.ts", `${USER}User.all();\nUser.first({});\n`);

    expect(run()).toHaveLength(11);
    files.splice(4);
  });

  it("sums up what is past maxRuleFindings", () => {
    write(".warlock-check.json", '{ "maxRuleFindings": 3 }');

    const problems = run();

    expect(problems).toHaveLength(4);
    expect(problems.at(-1)).toMatchObject({ file: null, severity: "warning" });
    expect(problems.at(-1)?.message).toContain("5 more WL9028 finding(s) in 3 file(s)");
  });

  it("lists every finding of a rule the project raised to an error", () => {
    write(".warlock-check.json", '{ "maxRuleFindings": 3, "rules": { "WL9028": "error" } }');

    const problems = run();

    expect(problems).toHaveLength(8);
    expect(problems.every((problem) => problem.severity === "error")).toBe(true);
  });

  it("lists everything with 0 and rejects other values", () => {
    write(".warlock-check.json", '{ "maxRuleFindings": 0 }');
    expect(run()).toHaveLength(8);

    write(".warlock-check.json", '{ "maxRuleFindings": -1 }');
    expect(run).toThrow(TypeError);
  });
});
