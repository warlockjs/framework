/**
 * The identity of the client build a production process serves. A cached
 * document names that build's hashed scripts and styles, so the id is part of
 * every page cache key (`page-cache-key.ts`) and a deploy never replays HTML
 * of a build whose files are gone.
 *
 * It is a hash of the client manifest's bytes: the same in every process and on
 * every host that runs the same build output, and different once a hashed file
 * name changes. Development has no built manifest and so no id.
 */
import { clientManifestHash } from "./client-manifest";

// fixed: the key only has to tell builds apart, and 64 bits of the hash do.
const BUILD_ID_LENGTH = 16;

/**
 * The build id of `clientDir`; `undefined` without a manifest, which the
 * hydration entry resolver refuses by name.
 */
export function clientBuildIdOf(clientDir: string): string | undefined {
  return clientManifestHash(clientDir)?.slice(0, BUILD_ID_LENGTH);
}
