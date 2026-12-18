import { defineCommand } from "citty";
import { exportMigrationsSQL } from "../../operations/migrations";
import { loadMigrations } from "../load-migrations";
import { withCliConnection } from "../with-cli-connection";

/**
 * `cascade migrate:export-sql` — write `.up.sql` /
 * `.down.sql` files for the registered migrations under
 * `<cwd>/database/sql/`. No DB writes occur.
 */
export const migrateExportSqlCommand = defineCommand({
  meta: {
    name: "migrate:export-sql",
    description: "Write SQL files, in migration order, for the registered migrations.",
  },
  args: {
    "pending-only": {
      type: "boolean",
      description: "Export only pending migrations.",
      default: false,
    },
    compact: {
      type: "boolean",
      alias: "c",
      description: "Strip generated comments and blank lines.",
      default: false,
    },
    path: {
      type: "string",
      alias: "p",
      description: "Glob pattern overriding the default ./migrations/**/*.{ts,js,mjs,cjs}.",
    },
  },
  async run({ args }) {
    await withCliConnection(async () => {
      await loadMigrations(args.path);

      await exportMigrationsSQL({
        pendingOnly: Boolean(args["pending-only"]),
        compact: Boolean(args.compact),
      });
    });
  },
});
