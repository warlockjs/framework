/**
 * The files that usually change with the top hits of a search: what the hits'
 * files import and what imports them inside the same owning feature (the same
 * module when the file has no owner), and the tests that import them or prove
 * the hits' flows, with the browser tests that show those flows (`@shows`).
 * Pure: reads the snapshot only.
 */
import type { ScryAlsoChange, ScryHit } from "../contracts/scry";
import type { GrimoireSnapshot } from "../contracts/snapshot";

/** How many top hits that map to files bring files in. */
const TOP_HITS = 3;

/** The most files listed. */
export const ALSO_CHANGES_LIMIT = 10;

const REASON_ORDER: ScryAlsoChange["reason"][] = ["step", "imports", "imported-by", "test"];

const byText = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

/** The files a hit stands for: a file, the file of an export, page or screen, a flow's step entries, a route's handler. */
function filesOfHit(snapshot: GrimoireSnapshot, hit: ScryHit): string[] {
  const facts = snapshot.book.facts;

  switch (hit.type) {
    case "file":
      return [hit.id];
    case "export":
      return [hit.id.split("#")[0] ?? hit.id];
    case "page":
    case "screen":
    case "mail":
    case "job":
      return hit.detail === null ? [] : [hit.detail];
    case "flow": {
      const bookmap = snapshot.collected?.flows?.[hit.id];

      return [...new Set((bookmap?.steps ?? []).flatMap((step) => step.entries))].sort(byText);
    }
    case "route": {
      const found = (facts.routes ?? []).find(
        (route) => `${route.method} ${route.path}` === hit.id,
      );

      return found?.handlerFile == null ? [] : [found.handlerFile];
    }
    default:
      return [];
  }
}

/** Files that prove the flow of a flow hit. */
function provingTests(snapshot: GrimoireSnapshot, hit: ScryHit): string[] {
  if (hit.type !== "flow") return [];

  const bookmap = snapshot.collected?.flows?.[hit.id];

  return [
    ...new Set((bookmap?.criteria ?? []).flatMap((item) => item.tests.map((test) => test.file))),
  ];
}

/**
 * The flows a top hit shows on screen: a flow hit is its own; a page or screen
 * file belongs to the flows whose steps start from it.
 */
function flowsShownBy(
  snapshot: GrimoireSnapshot,
  hit: ScryHit,
  seeds: readonly string[],
  screenFiles: ReadonlySet<string>,
): string[] {
  if (hit.type === "flow") return [hit.id];

  const screens = seeds.filter((seed) => screenFiles.has(seed));

  if (screens.length === 0) return [];

  return Object.entries(snapshot.collected?.flows ?? {})
    .filter(([, bookmap]) =>
      bookmap.steps.some((step) => step.entries.some((entry) => screens.includes(entry))),
    )
    .map(([ref]) => ref)
    .sort(byText);
}

/**
 * The files that change with the top hits, most shared first (then step, imports,
 * imported-by, test, then path), at most ten, none of them a hit's own file.
 * A flow that starts from a routes file and from a controller it imports takes
 * that route only, not the file's other imports. A browser test that shows a
 * flow keeps one of the ten places.
 * `next` is the impact command for the file of the best top hit that is not a
 * flow (else the first step file of the top flow); `topFile` is that file.
 */
export function alsoChangesOf(
  snapshot: GrimoireSnapshot,
  hits: readonly ScryHit[],
): { alsoChanges: ScryAlsoChange[]; next: string | undefined; topFile: string | undefined } {
  const files = new Map(snapshot.book.facts.files.map((file) => [file.file, file]));
  const owner = (file: string): string | null => snapshot.ownership?.files?.[file]?.owner ?? null;
  const sameGroup = (left: string, right: string): boolean => {
    const leftOwner = owner(left);

    if (leftOwner !== null) return leftOwner === owner(right);

    const leftFile = files.get(left);

    return (
      owner(right) === null &&
      leftFile !== undefined &&
      leftFile.module === files.get(right)?.module
    );
  };
  const isSpec = (file: string): boolean => files.get(file)?.type === "spec";

  const top = hits
    .map((hit) => ({ hit, seeds: filesOfHit(snapshot, hit).filter((file) => files.has(file)) }))
    .filter((item) => item.seeds.length > 0)
    .slice(0, TOP_HITS);
  // A hit's own file is already in the answer; the step files of a flow hit are not.
  const hitFiles = new Set(
    hits.filter((hit) => hit.type !== "flow").flatMap((hit) => filesOfHit(snapshot, hit)),
  );
  const found = new Map<string, { reason: ScryAlsoChange["reason"]; via: Set<string> }>();
  const add = (file: string, reason: ScryAlsoChange["reason"], via: string): void => {
    if (hitFiles.has(file)) return;

    const existing = found.get(file);

    if (existing === undefined) {
      found.set(file, { reason, via: new Set([via]) });

      return;
    }

    existing.via.add(via);

    if (REASON_ORDER.indexOf(reason) < REASON_ORDER.indexOf(existing.reason))
      existing.reason = reason;
  };

  const screenFiles = new Set([
    ...snapshot.book.facts.pages.map((page) => page.file),
    ...snapshot.book.facts.mobile.flatMap((app) => app.screens.map((screen) => screen.file)),
  ]);
  const shows = snapshot.shots?.shows ?? [];
  const showing = new Set<string>();

  for (const { hit, seeds } of top) {
    if (hit.type === "flow") {
      for (const seed of seeds) add(seed, "step", hit.id);
    }

    for (const seed of seeds) {
      const book = files.get(seed);

      if (book === undefined) continue;

      // A routes file imports every controller of its module. When the flow already names the
      // one its route leads to, the others do not change with it.
      const routed =
        hit.type === "flow" &&
        book.type === "routes" &&
        (book.imports ?? []).some((entry) => entry.file !== null && seeds.includes(entry.file));

      // Facts built by hand (an adapter's own, a spec's) may leave the import lists out.
      for (const entry of routed ? [] : (book.imports ?? [])) {
        if (entry.file === null || isSpec(entry.file) || !files.has(entry.file)) continue;
        if (sameGroup(seed, entry.file)) add(entry.file, "imported-by", hit.id);
      }

      for (const importer of book.importedBy ?? []) {
        if (!files.has(importer)) continue;
        if (isSpec(importer)) add(importer, "test", hit.id);
        else if (sameGroup(seed, importer)) add(importer, "imports", hit.id);
      }
    }

    for (const test of provingTests(snapshot, hit)) add(test, "test", hit.id);

    const flows = flowsShownBy(snapshot, hit, seeds, screenFiles);

    for (const line of shows) {
      if (!flows.includes(line.ref)) continue;

      add(line.at.file, "test", hit.id);
      showing.add(line.at.file);
    }
  }

  const ranked = [...found]
    .map(([file, { reason, via }]) => ({ file, reason, via: [...via] }))
    .sort(
      (left, right) =>
        right.via.length - left.via.length ||
        REASON_ORDER.indexOf(left.reason) - REASON_ORDER.indexOf(right.reason) ||
        byText(left.file, right.file),
    );
  const alsoChanges = ranked.slice(0, ALSO_CHANGES_LIMIT);
  const shown = ranked.find((change) => showing.has(change.file));

  // Browser tests rank last by reason, so a long list would always cut them.
  if (shown !== undefined && !alsoChanges.some((change) => showing.has(change.file))) {
    alsoChanges[alsoChanges.length - 1] = shown;
  }
  // The file of the best hit that is a file itself (a flow hit's step files have no order of their own).
  const first = (top.find((item) => item.hit.type !== "flow") ?? top[0])?.seeds[0];

  return {
    alsoChanges,
    next: first === undefined ? undefined : `warlock scry --impact ${first}`,
    topFile: first,
  };
}
