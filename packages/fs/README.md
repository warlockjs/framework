# @warlock.js/fs

A pocket-sized filesystem toolkit for Node — the shape you wish `node:fs/promises` had, without pulling in `fs-extra`, `rimraf`, `mkdirp`, `write-file-atomic`, and `hasha`. Standalone: usable in any Node project, no `@warlock.js/core` required.

Every helper picks the right defaults — writes create parent directories for you, deletes swallow `ENOENT`, `atomicWriteAsync` writes-then-renames, and `hashFileAsync` streams so a 1 GB file doesn't blow the heap.

## Install

```bash
yarn add @warlock.js/fs
# or
npm install @warlock.js/fs
```

## Server-only package

`@warlock.js/fs`'s entire runtime surface is server-only. Its `package.json` declares `"warlock": { "environment": "server" }` — build-boundary metadata that `@warlock.js/web`'s Gate A (import resolution) and Gate C (emitted-bundle verification) read to keep it out of the browser bundle.

- App code that reaches the client bundle (including page and layout modules) must not value-import `@warlock.js/fs` — Gate A refuses the build.
- A type-only import (`import type { ... } from "@warlock.js/fs"`) is allowed — it carries no runtime edge.
- Server loaders, controllers, and modules may import it freely.

## Async and synchronous IO

```ts
import { fs } from "@warlock.js/fs";

await fs.files.create("build/app.txt", "hello");
fs.sync.files.create("build/status.txt", "ready");
const status = fs.sync.file("build/status.txt").get();
```

Use `fs.sync` in CLI tools and build scripts. Files, directories, lazy handles, existence checks and hashes return directly and throw on failure. Use the async API in request handlers and for schema validation, transactions, confined reads, `moveNoReplace` and cross-device moves. Blocking hashes and line reads load each file into memory.

Exclusive creation refuses existing paths on both APIs. Atomic and Buffer exclusive writes require hard links. Individual functions keep their naming convention, for example `getFile` and `getFileAsync`.

## 30-second tour

```ts
import {
  putJsonFileAsync,
  getJsonFileAsync,
  atomicWriteAsync,
  ensureDirectoryAsync,
  listFilesAsync,
  hashFileAsync,
} from "@warlock.js/fs";

// Write JSON (parent dirs auto-created, pretty-printed at 2 spaces)
await putJsonFileAsync("./build/manifest.json", { version: "1.0.0" });

// Read it back, typed
const manifest = await getJsonFileAsync<{ version: string }>("./build/manifest.json");

// Atomic write — concurrent readers never see a half-written file
await atomicWriteAsync("./build/state.lock", manifest.version);

// Directory ops
await ensureDirectoryAsync("./build/cache");
const files = await listFilesAsync("./build"); // full paths, not bare names

// Content fingerprint (streaming — constant memory)
const digest = await hashFileAsync("./build/manifest.json");
```

## What you get

- **Read + write text and JSON** — `getFileAsync`, `getJsonFileAsync`, `putFileAsync`, `putJsonFileAsync`. Writes auto-create parent directories; JSON variants pretty-print at 2-space indent.
- **Atomic writes** — `atomicWriteAsync` (accepts `string | Buffer`) and `atomicWriteJsonAsync`, for files other processes read concurrently.
- **Directory management** — `ensureDirectoryAsync`, `list(Async)` / `listFiles(Async)` / `listDirectories(Async)`, `copyFile(Async)` / `copyDirectory(Async)`, `renameFile(Async)`.
- **Delete** — `unlink(Async)` and `removeDirectory(Async)`, both `ENOENT`-safe (no-op on missing targets).
- **Content hashing** — `hashFileAsync` (streaming), `hashFileSmallAsync`, `hashString`, `hashBuffer`. SHA-256 default; `sha1` / `md5` / `sha512` supported.
- **Existence + stats** — `pathExists`, `fileExists`, `directoryExists`, `lastModified`, `stats` (each with an `*Async` twin).

## Full documentation

The complete guide — getting started, essentials, task guides, recipes, and API reference — lives at **[warlockjs.dev](https://warlockjs.dev/v/latest/fs/)**.

## Tests

This package uses Vitest:

```bash
yarn test
```

## License

MIT

## Directory moves with concurrent writers

`moveDirectoryNoReplaceAsync` (`fs.dirs.moveNoReplace`) exclusively claims an unused destination before renaming and refuses an already occupied name. It requires cooperating writers: Node has no atomic no-replace directory rename, so a process replacing the empty claim before its first identity read or after its last check can have its empty directory silently replaced. Source and parent-path changes can race too. Use it where all writers honor the claim, or hold an exclusive lock controlling mutations to both parent directories throughout the call. `expectedSource` and `syncParents` add sequential identity checks and durability, respectively; neither closes these windows.
