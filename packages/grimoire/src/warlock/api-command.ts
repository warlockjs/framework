/**
 * `warlock grimoire approve api`: write the routes into
 * `grimoire/approved/api.json`, the approved public API. The routes are read
 * from the current code first; when they cannot be, nothing is written.
 */
import { GrimoireError } from "../codes";
import type { BookAdapter } from "../contracts/adapter";
import type { GrimoireSnapshot } from "../contracts/snapshot";
import { GRIMOIRE_PATHS } from "../paths";
import {
  readApiSnapshot,
  routeLines,
  writeApiSnapshot,
  diffRoutes,
  describeRouteDiff,
} from "../guard";
import { openGrimoire } from "../workspace";
import { reportError, type CommandContext } from "./actions";

const REBUILD = "Run warlock grimoire build --force, then approve again.";

/** The snapshot with routes read from the current code, or a `GrimoireError` saying why not. */
async function openWithFreshRoutes(root: string, adapter: BookAdapter): Promise<GrimoireSnapshot> {
  let snapshot: GrimoireSnapshot;

  try {
    snapshot = await openGrimoire(root, adapter, { routes: "fresh" });
  } catch (error) {
    if (!(error instanceof GrimoireError) || error.code !== "GR8002") throw error;

    throw new GrimoireError(
      "GR8002",
      `${error.message.replace(/\.$/, "")}. Nothing was approved. ${REBUILD}`,
    );
  }

  if (snapshot.book.facts.routes === null) {
    throw new GrimoireError(
      "GR9006",
      `The book has no route facts, so there is no API to approve. ${REBUILD}`,
    );
  }

  if (snapshot.routes !== "fresh") {
    const why = snapshot.book.routeNote === undefined ? "" : ` (${snapshot.book.routeNote})`;

    throw new GrimoireError(
      "GR9006",
      `The stored routes are behind the code and could not be read again${why}. Nothing was approved. ${REBUILD}`,
    );
  }

  return snapshot;
}

/** Approve the current public API. Exit code 0 when written. */
export async function runApproveApi(
  context: CommandContext,
  options: Record<string, unknown> = {},
): Promise<number> {
  const { root, adapter, io } = context;

  try {
    const snapshot = await openWithFreshRoutes(root, adapter);
    const lines = routeLines(snapshot.book.facts.routes ?? []);
    const before = await readApiSnapshot(root);
    const diff = diffRoutes(before?.routes ?? [], lines);
    const approved = await writeApiSnapshot(root, lines);

    if (options.json === true) {
      io.out(JSON.stringify({ file: GRIMOIRE_PATHS.apiSnapshot, ...approved, ...diff }, null, 2));

      return 0;
    }

    io.out(
      `approved the public API: ${lines.length} route${lines.length === 1 ? "" : "s"} in ${GRIMOIRE_PATHS.apiSnapshot}${
        before === null
          ? ""
          : diff.added.length + diff.removed.length === 0
            ? " (unchanged)"
            : ` (${describeRouteDiff(diff)})`
      }`,
    );

    return 0;
  } catch (error) {
    return reportError(io, error);
  }
}
