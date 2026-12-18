import { migrateAction } from "../../database/migrate-action";
import { command } from "../../commands/cli-command";

export const migrateCommand = command({
  action: migrateAction,
  name: "migrate",
  description: "Run database migrations",
  preload: {
    config: ["database", "log"],
    connectors: ["database", "logger", "storage"],
  },
  options: [
    {
      text: "--fresh, -f",
      description: "Drop all tables and re-run migrations",
      type: "boolean",
    },
    {
      text: "--rollback, -r",
      description: "Rollback migrations, drop all tables",
      type: "boolean",
    },
    {
      text: "--yes, -y",
      description:
        "With --fresh or --rollback: confirm a rollback that removes data without asking (required outside development when there is no terminal)",
      type: "boolean",
    },
    {
      text: "--force",
      description: "Same as --yes",
      type: "boolean",
    },
    {
      text: "--prune-missing",
      description:
        "With --fresh or --rollback: delete the records of executed migrations whose file no longer exists, instead of failing on them",
      type: "boolean",
    },
    {
      text: "--path, -p",
      description: "Migration file path, if not provided, all migrations will be wroking",
      type: "string",
    },
    {
      text: "--timeout, -t",
      description:
        "Abort a migration that runs longer than this many seconds (off by default; env WARLOCK_MIGRATION_TIMEOUT_MS in milliseconds). Long migrations print a still-running notice instead",
      type: "number",
    },
    {
      text: "--list, -l",
      description: "Show migration state: executed migrations, then what will run next",
      type: "boolean",
    },
    {
      text: "--pending",
      description:
        "List only what will run next, in execution order. Exits 0 if nothing is pending, 1 if something is, 2 if it could not be determined",
      type: "boolean",
    },
    {
      text: "--all, -a",
      description: "List all migrations files in the app",
      type: "boolean",
    },
    {
      text: "--sql, -s",
      description:
        "Export all migrations as SQL files, in migration order, instead of executing them",
      type: "boolean",
    },
    {
      text: "--pending-only",
      description: "When used with --sql, exports only pending migrations instead of all",
      type: "boolean",
    },
    {
      text: "--compact, -c",
      description:
        "When used with --sql, strips out generated comments and blank lines to reduce file size",
      type: "boolean",
    },
  ],
});
