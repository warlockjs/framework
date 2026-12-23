// @ts-check
// Red/green control for the SemVer 2.0.0 descending comparator used to order
// the unified changelog. Run with `node --test scripts/generate-changelog.test.mjs`
// (or `pnpm test:changelog`) from docs/. Importing this module — or
// generate-changelog.mjs itself — must never trigger the generator; see the
// direct-execution guard at the bottom of generate-changelog.mjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { cmpVersionDesc, linkErrorCodes, releaseEntryFields } from "./generate-changelog.mjs";

function assertDesc(
  /** @type {string} */ higher,
  /** @type {string} */ lower,
  /** @type {string} */ msg,
) {
  assert.ok(cmpVersionDesc(higher, lower) < 0, `${msg}: expected ${higher} before ${lower}`);
  assert.ok(cmpVersionDesc(lower, higher) > 0, `${msg}: expected ${lower} after ${higher}`);
}

test("a release outranks its own prerelease", () => {
  assertDesc("1.0.0", "1.0.0-rc.1", "release vs rc");
});

test("prerelease numeric identifiers compare numerically, not lexically", () => {
  assertDesc("1.0.0-rc.10", "1.0.0-rc.2", "rc.10 vs rc.2");
});

test("numeric prerelease identifiers always sort below alphanumeric ones", () => {
  assertDesc("1.0.0-alpha", "1.0.0-1", "alpha vs numeric identifier");
});

test("a shorter equal-prefix prerelease sorts below the longer one", () => {
  assertDesc("1.0.0-alpha.1", "1.0.0-alpha", "alpha.1 vs alpha");
});

test("core version precedence (major, then minor, then patch)", () => {
  assertDesc("2.0.0", "1.9.9", "major");
  assertDesc("1.2.0", "1.1.9", "minor");
  assertDesc("1.1.2", "1.1.1", "patch");
  assertDesc(
    "90071992547409930.0.0",
    "90071992547409929.99999999999999999.99999999999999999",
    "arbitrarily large numeric identifiers",
  );
});

test("build metadata is ignored for precedence — a tie stays a tie", () => {
  assert.equal(cmpVersionDesc("1.0.0+build.1", "1.0.0+build.2") === 0, true);
});

test("malformed versions are rejected with a clear error, never silently tied", () => {
  assert.throws(() => cmpVersionDesc("1.0", "1.0.0"), /Invalid SemVer version/);
  assert.throws(() => cmpVersionDesc("1.0.0", "v1.0.0"), /Invalid SemVer version/);
  assert.throws(() => cmpVersionDesc("1.00.0", "1.0.0"), /Invalid SemVer version/);
  assert.throws(() => cmpVersionDesc("1.0.0-01", "1.0.0"), /Invalid SemVer version/);
  assert.throws(() => cmpVersionDesc(" 1.0.0", "1.0.0"), /Invalid SemVer version/);
});

test("sorts a mixed version list into descending SemVer order", () => {
  const input = [
    "1.0.0-rc.2",
    "1.0.0",
    "2.0.0",
    "1.0.0-alpha",
    "1.0.0-rc.10",
    "1.2.3",
    "1.0.0-alpha.1",
  ];
  const expected = [
    "2.0.0",
    "1.2.3",
    "1.0.0",
    "1.0.0-rc.10",
    "1.0.0-rc.2",
    "1.0.0-alpha.1",
    "1.0.0-alpha",
  ];
  assert.deepEqual([...input].sort(cmpVersionDesc), expected);
});

test("a release entry renders its headline, bullets and upgrade notes, and none of the process fields", () => {
  const fields = releaseEntryFields(
    {
      headline: "Ships `thing`.",
      highlights: ["First **change**.", "  ", "Second change."],
      upgradeNotes: ["Run `npx warlock update`."],
      matrix: "none",
      matrixRows: ["a"],
    },
    "5.42.0",
  );
  assert.equal(fields.headlineHtml, "Ships <code>thing</code>.");
  assert.deepEqual(fields.highlights, ["First <strong>change</strong>.", "Second change."]);
  assert.deepEqual(fields.upgradeNotes, ["Run <code>npx warlock update</code>."]);
  assert.equal(fields.summaryHtml, null);
  assert.match(fields.notesUrl ?? "", /releases\/5\.42\.0-summary\.md$/);
  assert.ok(!("matrix" in fields) && !("matrixRows" in fields));
});

test("an older entry with only a summary paragraph still renders it", () => {
  const fields = releaseEntryFields({ summary: "Old **text**." }, "5.1.0");
  assert.equal(fields.headlineHtml, null);
  assert.equal(fields.summaryHtml, "Old <strong>text</strong>.");
  assert.deepEqual(fields.highlights, []);
});

test("a non-release key gets no release-notes link", () => {
  assert.equal(releaseEntryFields({}, "Unreleased").notesUrl, null);
});

test("process sentences are cut from an older summary paragraph", () => {
  const fields = releaseEntryFields(
    {
      summary:
        "Fixes `x`. No breaking changes. Lockstep release across all 33 packages. Generator matrix scope: `none`; before publishing, the blog passed the release gate.",
    },
    "5.39.0",
  );
  assert.equal(fields.summaryHtml, "Fixes <code>x</code>. No breaking changes.");
});

test("an error code links to its entry; links, longer samples and unknown codes stay as they are", () => {
  const urls = new Map([["WL9031", "/codes/#wl9031"]]);
  const linked = '<a href="/codes/#wl9031"><code>WL9031</code></a>';
  assert.equal(linkErrorCodes("Warns (<code>WL9031</code>).", urls), `Warns (${linked}).`);
  assert.equal(
    linkErrorCodes("Warns (WL9031).", urls),
    'Warns (<a href="/codes/#wl9031">WL9031</a>).',
  );
  for (const same of [
    '<a href="/x"><code>WL9031</code></a>',
    "<code>npx warlock explain WL9031</code>",
    "<code>WL0000</code> and WL0001",
  ]) {
    assert.equal(linkErrorCodes(same, urls), same);
  }
});

test("the codes of both tools are found in the docs", () => {
  assert.match(linkErrorCodes("WL9031"), /href="\/v\/latest\/core\/cli\/error-codes\/#wl9031"/);
  assert.match(linkErrorCodes("GR9006"), /href="\/v\/latest\/grimoire\/guides\/04-check\/#gr9006"/);
});

test("from 5.76.0 the headline, highlights and upgrade notes say it in words, without error codes", () => {
  /** @type {Record<string, { headline?: string, highlights?: string[], upgradeNotes?: string[] }>} */
  const releases = JSON.parse(
    readFileSync(new URL("../src/data/releases.json", import.meta.url), "utf8"),
  );
  for (const [version, entry] of Object.entries(releases)) {
    if (version.startsWith("_") || cmpVersionDesc(version, "5.76.0") > 0) continue;
    const text = [entry.headline ?? "", ...(entry.highlights ?? []), ...(entry.upgradeNotes ?? [])];
    for (const line of text) {
      assert.doesNotMatch(line, /\b(?:WL|GR|TS)\d{4}\b/, `${version}: "${line}"`);
    }
  }
});
