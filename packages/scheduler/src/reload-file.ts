/**
 * The file `warlock dev` is loading right now. The object is the same across
 * reloads of one file, and its cleanups run synchronously just before the file
 * is re-run.
 */
export type ReloadFile = {
  addCleanup(cleanup: () => void): void;
};

/**
 * The file being loaded, or `undefined` in production and outside module
 * loading. Read from `globalThis` so this package never imports the host.
 */
export function currentReloadFile(): ReloadFile | undefined {
  return (globalThis as { __currentModuleFile?: ReloadFile }).__currentModuleFile;
}
