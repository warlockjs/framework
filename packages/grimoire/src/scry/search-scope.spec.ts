import { describe, expect, it } from "vitest";
import { GrimoireError } from "../codes";
import type { BookFileType } from "../contracts/adapter";
import type { ScryQuery } from "../contracts/scry";
import type { GrimoireSnapshot } from "../contracts/snapshot";
import { formatScryResult } from "./format";
import { parseScryQuery } from "./parse";
import { scry } from "./query";

type FileSpec = {
  file: string;
  type?: BookFileType;
  about?: string;
  headerText?: string;
  imports?: string[];
  mobileApp?: string;
};

type FlowSpec = {
  feature?: string;
  id: string;
  heading: string;
  criteria?: string[];
  apps?: string[];
  entries?: string[];
  tests?: string[];
};

type Fixture = {
  files?: FileSpec[];
  flows?: FlowSpec[];
  pages?: { route: string; file: string }[];
  shows?: { ref: string; file: string }[];
  /** Written apps: a site app and a mobile app, each with its root folder. */
  apps?: { app: string; site?: string; mobile?: string }[];
};

const located = <T>(value: T) => ({ value, at: { file: "x.md", line: 1 } });
const refOf = (flow: FlowSpec): string => `${flow.feature ?? "onboarding"}/${flow.id}`;

function snapshotOf(fixture: Fixture): GrimoireSnapshot {
  const files = fixture.files ?? [];
  const flows = fixture.flows ?? [];
  const features = [...new Set(flows.map((flow) => flow.feature ?? "onboarding"))];

  return {
    root: "/p",
    routes: "fresh",
    written: {
      apps: [],
      features: features.map((id) => {
        const own = flows.filter((flow) => (flow.feature ?? "onboarding") === id);

        return {
          id,
          readme: {
            title: located(id),
            summary: null,
            why: null,
            audience: [],
            apps: (own[0]?.apps ?? []).map(located),
          },
          flows: own.map((flow) => ({
            id: located(flow.id),
            ref: refOf(flow),
            heading: located(flow.heading),
            summary: null,
            who: located("player"),
            story: [],
            cases: [],
            criteria: (flow.criteria ?? []).map((text, index) => ({ id: `AC-${index + 1}`, text })),
          })),
        };
      }),
    },
    proofs: [],
    book: {
      facts: {
        pages: (fixture.pages ?? []).map((page) => ({
          site: "web",
          layouts: [],
          setupFile: null,
          ...page,
        })),
        mobile: [],
        routes: [],
        named: [],
        tests: [],
        files: files.map((item) => ({
          file: item.file,
          module: item.file.split("/").slice(0, 3).join("/"),
          type: item.type ?? "source",
          about: item.about ?? null,
          ...(item.headerText === undefined ? {} : { headerText: item.headerText }),
          exports: [],
          imports: (item.imports ?? []).map((file) => ({ specifier: file, file })),
          importedBy: files
            .filter((other) => other.imports?.includes(item.file))
            .map((other) => other.file),
          mobileApp: item.mobileApp ?? null,
        })),
      },
    },
    ownership: { files: {} },
    apps: Object.fromEntries(
      (fixture.apps ?? []).map((app) => [
        app.app,
        {
          app: app.app,
          ...(app.site === undefined ? {} : { site: { id: app.app, root: app.site } }),
          ...(app.mobile === undefined ? {} : { mobile: { id: app.app, root: app.mobile } }),
        },
      ]),
    ),
    collected: {
      tasksIndex: { open: [], done: [] },
      flows: Object.fromEntries(
        flows.map((flow) => [
          refOf(flow),
          {
            steps: [{ entries: flow.entries ?? [] }],
            criteria: [{ tests: (flow.tests ?? []).map((file) => ({ file })) }],
          },
        ]),
      ),
    },
    shots: {
      shows: (fixture.shows ?? []).map((line) => ({
        ref: line.ref,
        at: { file: line.file, line: 1 },
      })),
    },
  } as unknown as GrimoireSnapshot;
}

function search(
  snapshot: GrimoireSnapshot,
  text: string,
  extra: Partial<Extract<ScryQuery, { type: "search" }>> = {},
) {
  const result = scry(snapshot, { type: "search", text, ...extra });

  if (result.type !== "search") throw new Error("expected a search answer");

  return result;
}

const listed = (result: ReturnType<typeof search>): string[] =>
  (result.alsoChanges ?? []).map((change) => change.file);

describe("weak matches", () => {
  it("warns when the only hit holds exactly half of the words", () => {
    const snapshot = snapshotOf({
      files: [
        {
          file: "src/app/daily/daily-reward.service.ts",
          about: "Pays the daily reward once an hour.",
        },
      ],
    });

    expect(search(snapshot, "the daily reward resets at the sign-up hour").weak).toBe(true);
  });

  it("warns when the best file holds few words although the first hit holds most", () => {
    const snapshot = snapshotOf({
      flows: [
        {
          id: "sessions",
          heading: "Stay signed in",
          criteria: [
            "A sign-in on a phone browser lands on the next page; when the server answers 200 the page never reports a network error.",
          ],
        },
      ],
      files: [
        { file: "src/web/start/home.server.ts", about: "Loader data for the guest landing page." },
      ],
    });
    const result = search(
      snapshot,
      "sign-in on a phone browser never lands; the server answers 200 but the page reports network error",
    );

    expect(result.hits[0]?.id).toBe("onboarding/sessions");
    expect(result.weak).toBe(true);
    expect(formatScryResult(result).join("\n")).toContain("weak match:");
  });
});

describe("files that change with the top hits: routes files and browser tests", () => {
  const siblings = ["account", "export", "help", "passport", "settings", "tips"].map(
    (name) => `src/app/users/controllers/${name}.controller.ts`,
  );
  const controller = "src/app/users/controllers/start.controller.ts";
  const service = "src/app/users/services/onboarding.service.ts";
  const files: FileSpec[] = [
    { file: "src/app/users/routes.ts", type: "routes", imports: [controller, ...siblings] },
    { file: controller, imports: [service] },
    { file: service },
    ...siblings.map((file) => ({ file })),
  ];

  it("follows only the route of a flow, not every controller of the routes file", () => {
    const snapshot = snapshotOf({
      files,
      flows: [
        {
          id: "role-pick",
          heading: "Pick a role",
          entries: ["src/app/users/routes.ts", controller],
        },
      ],
    });
    const found = listed(search(snapshot, "pick a role"));

    expect(found).toContain(service);
    expect(found.filter((file) => siblings.includes(file))).toEqual([]);
  });

  it("keeps the imports of a routes file that names no handler of the flow", () => {
    const snapshot = snapshotOf({
      files,
      flows: [{ id: "role-pick", heading: "Pick a role", entries: ["src/app/users/routes.ts"] }],
    });

    expect(listed(search(snapshot, "pick a role"))).toContain(controller);
  });

  it("lists the browser test that shows a flow hit", () => {
    const snapshot = snapshotOf({
      files,
      flows: [
        {
          id: "role-pick",
          heading: "Pick a role",
          entries: [controller],
          tests: ["src/app/users/tests/start.test.ts"],
        },
      ],
      shows: [{ ref: "onboarding/role-pick", file: "e2e/onboarding.web.e2e.ts" }],
    });
    const found = listed(search(snapshot, "pick a role"));

    expect(found).toContain("src/app/users/tests/start.test.ts");
    expect(found).toContain("e2e/onboarding.web.e2e.ts");
  });

  it("lists it for a page hit of a flow, keeping a place when the list is full", () => {
    const page = "src/web/start/page.tsx";
    const parts = Array.from({ length: 12 }, (_, index) => `src/web/start/part-${index}.tsx`);
    const snapshot = snapshotOf({
      files: [{ file: page, imports: parts }, ...parts.map((file) => ({ file }))],
      pages: [{ route: "/welcome", file: page }],
      flows: [{ id: "role-pick", heading: "Something else", entries: [page] }],
      shows: [{ ref: "onboarding/role-pick", file: "e2e/onboarding.web.e2e.ts" }],
    });
    const found = listed(search(snapshot, "welcome", { hitType: "page" }));

    expect(found).toHaveLength(10);
    expect(found.at(-1)).toBe("e2e/onboarding.web.e2e.ts");
  });
});

describe("--type", () => {
  const flows = Array.from({ length: 12 }, (_, index) => ({
    id: `step-${index}`,
    heading: `Start step ${index}`,
    criteria: ["Members without a role are sent to the role pick."],
  }));
  const snapshot = snapshotOf({
    flows,
    files: [
      { file: "src/app/users/utils/start-gate.ts", about: "Sends members to the role pick." },
    ],
  });

  it("keeps one type of hit", () => {
    const result = search(snapshot, "members without a role are sent to the role pick", {
      hitType: "file",
      limit: 10,
    });

    expect(result.hits.map((hit) => hit.id)).toEqual(["src/app/users/utils/start-gate.ts"]);
    expect(result.counts).toEqual({ file: 1 });
  });

  it("is read from the options", () => {
    expect(parseScryQuery([], { search: "role pick", type: "file" })).toEqual({
      type: "search",
      text: "role pick",
      hitType: "file",
    });
  });

  it("refuses an unknown type and an unknown option, naming the valid ones", () => {
    expect(() => parseScryQuery([], { search: "x", type: "files" })).toThrow(
      /--type must be one of feature, .*file/,
    );
    expect(() => parseScryQuery([], { search: "x", fileOnly: true })).toThrow(
      /Unknown option --file-only\. Valid options: --impact, .*--search.*--type/,
    );
    expect(() => parseScryQuery(["src/a.ts"], { verbose: true })).toThrow(GrimoireError);
  });

  it("accepts the options the CLI adds on its own", () => {
    expect(() =>
      parseScryQuery(["src/a.ts"], { json: true, j: true, noCache: true }),
    ).not.toThrow();
  });
});

describe("--app", () => {
  const snapshot = snapshotOf({
    apps: [
      { app: "default", site: "src/web" },
      { app: "mobile", mobile: "mobile" },
    ],
    flows: [
      { id: "role-pick", heading: "Pick a role" },
      { feature: "camera", id: "scan", heading: "Scan a role card", apps: ["mobile"] },
    ],
    files: [
      { file: "src/web/start/RoleCards.tsx", about: "Role cards; pick a role." },
      { file: "src/app/users/services/onboarding.service.ts", about: "Saves the picked role." },
      { file: "mobile/src/screens/RolePick.tsx", mobileApp: "mobile" },
    ],
  });

  it("keeps server code and shared flows, and says what it left out", () => {
    const result = search(snapshot, "pick a role", { app: "default" });
    const ids = result.hits.map((hit) => hit.id);

    expect(ids).toContain("onboarding/role-pick");
    expect(ids).toContain("src/app/users/services/onboarding.service.ts");
    expect(ids).toContain("src/web/start/RoleCards.tsx");
    expect(ids).not.toContain("mobile/src/screens/RolePick.tsx");
    expect(ids).not.toContain("camera/scan");
    expect(result.leftOut).toEqual({ mobile: 2 });
    expect(formatScryResult(result)).toContain("left out by --app: 2 of mobile");
  });
});

describe("the rest of a file's header comment", () => {
  const snapshot = snapshotOf({
    files: [
      {
        file: "src/app/auth/utils/session-cookies.ts",
        about: "Writes the session cookies.",
        headerText: "Writes the session cookies. No response sends Clear-Site-Data.",
      },
      { file: "src/app/auth/utils/site-data.ts", about: "Clears the site data." },
    ],
  });

  it("is searchable, ranks below the header sentence and is not shown", () => {
    const hits = search(snapshot, "clear site data").hits;

    expect(hits.map((hit) => hit.id)).toEqual([
      "src/app/auth/utils/site-data.ts",
      "src/app/auth/utils/session-cookies.ts",
    ]);
    expect(hits[1]?.detail).toBe("Writes the session cookies.");
  });
});
