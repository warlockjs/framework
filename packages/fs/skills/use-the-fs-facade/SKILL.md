---
name: use-the-fs-facade
description: "Use `fs.files`, `fs.dirs`, file and directory handles, `fs.hash`, and the blocking `fs.sync` equivalents in @warlock.js/fs. Covers JSON editing, exclusive creation, recursive walks, line reads and hashing. For untrusted paths use the read-a-folder-confined topic."
---

# `@warlock.js/fs` — the `fs` shorthand facade

Use `fs.files` and `fs.dirs` for async IO. Use `fs.sync.files`, `fs.sync.dirs`, `fs.sync.exists` and `fs.sync.hash` for blocking IO in scripts. A handle from `fs.sync.file(path)` or `fs.sync.dir(path)` remains synchronous across navigation and moves.

```ts
import { fs } from "@warlock.js/fs";

fs.sync.files.create("build/log.txt", "ready");
const log = fs.sync.file("build/log.txt");
for (const line of log.readLines()) console.log(line);
```

Use `SyncFile` and `SyncDirectory` for handle types and `SyncReadJsonOptions<T>` for blocking JSON reads. On both APIs, `prepend` preserves existing bytes. Atomic writes honor the text encoding and `ensureDir: false`. Use `ensure` and `touch` to create missing files without truncating concurrent writes.

Blocking operations throw directly. Editors must be synchronous. Use `for...of` for walks and lines. Blocking line reads and hashes load each file in memory. Use the async API for schema validation, confined reads, transactions, `moveNoReplace` and cross-device moves (sync moves throw `EXDEV`). Both APIs use exclusive creation for `create`, `createJson` and writes with `overwrite: false`. Atomic or Buffer exclusive writes need hard links.

> **`fs.files.*` / `fs.dirs.*` do NOT sandbox paths.** They are the raw-IO layer. To read a folder you do not control, use `fs.confined(root)` (the `read-a-folder-confined` topic).

```ts
import { fs } from "@warlock.js/fs";

type Pkg = { version: string; [key: string]: unknown };
declare const userId: string;
declare const action: string;

await fs.files.put("cache/data.json", "{}", { atomic: true }); // temp+rename; creates parents
const cfg = await fs.files.getJson("config.json", { default: {} }); // no throw when missing
await fs.files.editJson<Pkg>("package.json", (p) => ({ ...p, version: "4.7.0" }));
await fs.files.appendJsonLine("logs/audit.ndjson", { userId, action }); // one JSON record per line
```

## `fs.files.*`

Reads/writes: `get(path, { encoding? })` (string; `encoding:null` → `Buffer`), `getJson(path, { schema?, default? })`, `put(path, content, { atomic?, overwrite?, ensureDir?, encoding? })`, `putJson(path, value, { indent? })`, `create`/`createJson` (= `put`/`putJson` with `overwrite:false`), `append`/`prepend`, `appendLine`, `appendJsonLine`.

Read-modify-write (the win over `put`): `edit(path, (text) => text)`, `editJson(path, (value) => value)`, `mergeJson(path, partial, { deep? })`, `ensureJson(path, fallback)` (get-or-create).

Info + housekeeping: `exists`, `isEmpty`, `size`, `stats` (→ `{ path, name, size, type, lastModified, raw }`), `lastModified`, `hash`, `checksumMatches(path, expected)`, `readLines(path)` (async iterator), `ensure` (create-if-missing, never truncates), `touch`, `remove` (ENOENT-safe), `copy`, `move` (EXDEV-safe: creates parent, falls back to copy+unlink across devices).

`get()` returns a **`string`** by default (overloaded — no cast); pass `{ encoding: null }` for a `Buffer`.

## `fs.hash.*` — hashing

`fs.hash.string(content)` / `fs.hash.buffer(bytes)` are **sync** (pure, in-memory — no `await`); `fs.hash.file(path)` / `fs.hash.dir(path)` are **async** (read from disk). Defaults to SHA-256. (Handles also expose `file.hash()` / `directory.hash()`.)

### The JSON family — pick the right one

- `getJson` — read (+ optional `schema` validation, + `default` when missing).
- `putJson` — overwrite the whole document.
- `mergeJson(path, partial, { deep? })` — **patch an object** (shallow spread; `deep:true` recurses). `__proto__`/`constructor`/`prototype` keys are dropped from both sides at every depth (not merged) — so a caller-supplied `partial` (e.g. a PATCH request body) can't prototype-pollute the merged object or the file written back to disk. The rest of the payload merges as normal.
- `editJson(path, fn)` — arbitrary transform, e.g. push into an array `(arr) => [...arr, x]`.
- `ensureJson(path, fallback)` — return the parsed doc, or create it with `fallback`.
- `appendJsonLine(path, value)` — **NDJSON**: one JSON record per line (a log/journal), NOT one JSON document; never parses or merges.

### Schema-validated reads (`getJson({ schema })`)

`schema` is any [Standard Schema](https://standardschema.dev) validator — `@warlock.js/seal` (every seal validator qualifies), zod, valibot. fs calls the schema's own `~standard.validate`, so there's **no dependency** on any validator. A failed read throws `JsonSchemaValidationError`.

```ts
import { fs } from "@warlock.js/fs";
import { v } from "@warlock.js/seal";
const cfg = await fs.files.getJson("config.json", { schema: v.object({ port: v.number() }) });
```

## `fs.dirs.*`

`ensure`, `remove` (recursive), `empty` (clear contents, keep the dir), `exists`, `isEmpty`, `count`, `copy`, `move` (EXDEV-safe), `stats`, `size` (recursive byte sum), `list` / `listFiles` / `listDirs` (add `{ recursive: true }`), `walk(path, { recursive?, followSymlinks? })` (constant-memory async iterator of `{ path, name, type }`), `hash` (stable directory fingerprint).

```ts
for await (const entry of fs.dirs.walk("src")) {
  /* { path, name, type: "file"|"directory" } */
}
const tsFiles = await fs.dirs.listFiles("src", { recursive: true });
```

## `fs.file(path)` / `fs.dir(path)` — lazy, immutable handles

The constructor does **zero IO**. Path helpers are pure `node:path`; `copy`/`move`/`rename`/`copyTo`/`moveTo` return a **new** handle and never mutate `this.path`.

```ts
const pkg = fs.file("package.json");
pkg.name; // "package.json"
pkg.extension; // ".json"
pkg.basename; // "package"
pkg.parent(); // Directory handle
await pkg.editJson<Pkg>((p) => ({ ...p, version: "4.7.0" }));

const src = fs.dir("src");
for (const f of await src.listFiles({ recursive: true })) {
  // File[]
  if (f.extension === ".ts") await f.appendJsonLine({/* … */});
}
const moved = await fs.file("a.txt").moveTo(fs.dir("archive")); // new File handle
```

`Directory.file(...segments)` / `.dir(...segments)` build child handles; `listFiles`/`listDirs` return `File[]` / `Directory[]`.

## Facade vs primitives — when to use which

- **Facade (`fs.*`)** — async app/runtime code; read-modify-write; JSON patching; recursive listing/walking; you want an OO handle. One import, ergonomic verbs.
- **Bare primitives (`getFile`/`putFile`/…)** — synchronous CLI tools / codegen / one-shot scripts (no `Async`), or when you want the smallest possible call. See the `read-and-write-files` topic / the `manage-directories` topic.

## Gotchas

- **Blocking IO.** Keep `fs.sync` out of request handlers.
- **`edit`/`mergeJson` are sugar, not a lock.** Concurrent edits race (last-write-wins); `atomic` only makes the _write_ atomic, not the read+write pair. No file locking.
- **`get()` reads the whole file.** For large text use `readLines`; for large-file digests `hash` already streams.
- **Still no glob / watch / chmod** — see the package skill index. Use `walk` + filter instead of glob.

## See also

- The package skill index — the package front door + the `*Async`/bare convention.
- The `write-atomically` topic — `put({ atomic })` delegates to this.
