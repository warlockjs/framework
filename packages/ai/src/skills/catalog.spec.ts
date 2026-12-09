import { describe, expect, it } from "vitest";
import { firstSentence, renderCatalogPrompt } from "./catalog";
import type { SkillCatalogEntry } from "./contracts/skill-record.type";
import { skills } from "./skills";
import { MockSkillsStore } from "./store/mock-skills-store";
import { makeSkill, recordingAnalytics } from "./test-support/make-skill";

describe("catalog — progressive disclosure", () => {
  it("lists name/version/description and never the body", async () => {
    const store = new MockSkillsStore([
      makeSkill({ name: "scaffold", description: "Scaffold a form", body: "SECRET BODY" }),
    ]);

    const lib = skills({ name: "build", sources: [{ type: "store", store }] });

    const entries = await lib.catalog();

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      name: "scaffold",
      version: 1,
      description: "Scaffold a form",
    });
    expect(JSON.stringify(entries)).not.toContain("SECRET BODY");
    expect((entries[0] as Record<string, unknown>).body).toBeUndefined();
  });

  it("renders the catalog prompt as one line per skill", async () => {
    const store = new MockSkillsStore([
      makeSkill({ name: "a", description: "First skill" }),
      makeSkill({ name: "b", description: "Second skill" }),
    ]);

    const lib = skills({ name: "build", sources: [{ type: "store", store }] });

    const prompt = await lib.catalogPrompt();

    expect(prompt).toContain("- a (v1): First skill");
    expect(prompt).toContain("- b (v1): Second skill");
    expect(prompt).toContain("loadSkill");
  });

  it("returns an empty prompt when no skills are in scope", async () => {
    const lib = skills({
      name: "empty",
      sources: [{ type: "store", store: new MockSkillsStore([]) }],
    });

    expect(await lib.catalogPrompt()).toBe("");
  });

  it("filters the catalog by scope tags", async () => {
    const store = new MockSkillsStore([
      makeSkill({ name: "fe", tags: ["frontend"] }),
      makeSkill({ name: "be", tags: ["backend"] }),
      makeSkill({ name: "untagged" }),
    ]);

    const lib = skills({
      name: "scoped",
      sources: [{ type: "store", store }],
      scope: { tags: ["frontend"] },
    });

    const entries = await lib.catalog();

    expect(entries.map((entry) => entry.name)).toEqual(["fe"]);
  });

  it("merges multiple sources with later-source-wins precedence", async () => {
    const base = new MockSkillsStore([
      makeSkill({ name: "shared", description: "from base", version: 1 }),
      makeSkill({ name: "only-base" }),
    ]);
    const override = new MockSkillsStore([
      makeSkill({ name: "shared", description: "from override", version: 2 }),
      makeSkill({ name: "only-override" }),
    ]);

    const lib = skills({
      name: "merged",
      sources: [
        { type: "store", store: base },
        { type: "store", store: override },
      ],
    });

    const entries = await lib.catalog();
    const shared = entries.find((entry) => entry.name === "shared");

    expect(shared?.description).toBe("from override");
    expect(shared?.version).toBe(2);
    expect(entries.map((entry) => entry.name).sort()).toEqual([
      "only-base",
      "only-override",
      "shared",
    ]);
  });

  it("fires a catalogued analytics event per skill", async () => {
    const analytics = recordingAnalytics();
    const store = new MockSkillsStore([makeSkill({ name: "x" }), makeSkill({ name: "y" })]);

    const lib = skills({
      name: "tracked",
      sources: [{ type: "store", store }],
      analytics: analytics.record,
    });

    await lib.catalog();

    const catalogued = analytics.events.filter((event) => event.type === "catalogued");
    expect(catalogued.map((event) => event.skill).sort()).toEqual(["x", "y"]);
  });

  it("excludes inert candidates from the catalog", async () => {
    const store = new MockSkillsStore([]);
    await store.saveCandidate({ name: "candidate", description: "inert", body: "nope" });

    const lib = skills({ name: "gated", sources: [{ type: "store", store }] });

    expect(await lib.catalog()).toHaveLength(0);
  });

  it("rejects a config with no sources", () => {
    expect(() => skills({ name: "bad", sources: [] })).toThrow(/at least one source/);
  });
});

describe("catalog — detail levels", () => {
  const entries: SkillCatalogEntry[] = [
    {
      name: "deploy",
      version: 2,
      type: "authored",
      description: "Ship a release. Covers rollback, canaries and checks.",
    },
  ];

  it("defaults to the first sentence of each description", () => {
    expect(renderCatalogPrompt("ops", entries)).toMatch(/- deploy \(v2\): Ship a release\.$/);
    expect(renderCatalogPrompt("ops", entries)).not.toContain("rollback");
  });

  it("keeps the whole description with full", () => {
    expect(renderCatalogPrompt("ops", entries, "full")).toContain(
      "- deploy (v2): Ship a release. Covers rollback, canaries and checks.",
    );
  });

  it("lists only names and versions with names", () => {
    const prompt = renderCatalogPrompt("ops", entries, "names");

    expect(prompt).toContain("- deploy (v2)");
    expect(prompt).not.toContain("Ship a release");
  });

  it("keeps a description with no sentence end whole", () => {
    expect(firstSentence("Scaffold a form")).toBe("Scaffold a form");
  });

  it("applies the catalogDetail option through the library", async () => {
    const store = new MockSkillsStore([makeSkill({ name: "a", description: "First. Second." })]);
    const lib = skills({ name: "b", sources: [{ type: "store", store }], catalogDetail: "names" });

    expect(await lib.catalogPrompt()).not.toContain("First");
  });
});

describe("catalog — retention validation", () => {
  const sources = [
    { type: "store" as const, store: new MockSkillsStore([makeSkill({ name: "a" })]) },
  ];

  it("refuses an afterTurns below 1 or not an integer", () => {
    expect(() => skills({ name: "ops", sources, retention: { afterTurns: 0 } })).toThrow(
      /afterTurns must be an integer of at least 1/,
    );
    expect(() => skills({ name: "ops", sources, retention: { afterTurns: 1.5 } })).toThrow(
      /afterTurns/,
    );
  });

  it("refuses a negative cacheTtlMs and accepts a valid rule", () => {
    expect(() =>
      skills({ name: "ops", sources, retention: { afterTurns: 2, cacheTtlMs: -1 } }),
    ).toThrow(/cacheTtlMs/);
    expect(() =>
      skills({ name: "ops", sources, retention: { afterTurns: 2, cacheTtlMs: 0 } }),
    ).not.toThrow();
  });
});
