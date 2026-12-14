import { stringify } from "devalue";
import { useContext, useState, useSyncExternalStore } from "react";
import { sharedContext } from "../shared/shared-context";
import { clearPrefetchCache } from "../client/navigation/prefetch";
import type { GuardedPageRouteName } from "../routing/route-types";
import type { SessionUser } from "./session.types";

/** The wire shape of the payload's optional `session` key. */
export type SessionPayload = { readonly user?: SessionUser | null } | undefined;

let currentUser: SessionUser | null = null;

const listeners = new Set<() => void>();

/** `user?.id ?? null` — the identity prefetch entries are tagged with. */
function identityOf(user: SessionUser | null): string | number | null {
  return user === null ? null : (user as { id: string | number }).id;
}

/** The identity of the session the client currently holds. */
export function getSessionIdentity(): string | number | null {
  return identityOf(currentUser);
}

/** Session projections use the same graph format as the page data wire. */
function sameProjection(next: SessionUser | null, current: SessionUser | null): boolean {
  try {
    return stringify(next) === stringify(current);
  } catch {
    // Client code may have edited a projection in place. Replace it with
    // the server result even if the outgoing value cannot be serialized.
    return false;
  }
}

/**
 * Feed the client session store from a hydration payload's `session` key.
 * A missing key reads as a guest. Called before the initial `hydrateRoot` and
 * beside `hydrateShared` for every client navigation.
 *
 * A projection change clears the prefetch cache: entries fetched under the old
 * identity are pages the new one must not be served. Components re-render only
 * when the projection actually changed.
 */
export function installSession(session: SessionPayload | Readonly<Record<string, unknown>>): void {
  const raw = (session as { user?: unknown } | undefined)?.user;
  const next = (raw === undefined || raw === null ? null : raw) as SessionUser | null;

  if (next === currentUser) return;

  const identityChanged = identityOf(next) !== identityOf(currentUser);
  const changed = identityChanged || !sameProjection(next, currentUser);

  currentUser = next;

  if (changed) clearPrefetchCache();

  if (changed) for (const listener of [...listeners]) listener();
}

/** Test seam: back to a guest without notifying or clearing anything. */
export function resetSession(): void {
  currentUser = null;
  listeners.clear();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}

/** Current projection, including changes within the same user identity. */
export function getSessionSnapshot(): SessionUser | null {
  return currentUser;
}

/**
 * Server-render seam. The SSR provider wraps the tree in
 * `<SessionContext.Provider value={{ user }}>`; on the client no provider is
 * mounted and `useUser()` reads the store.
 */
export const SessionContext = sharedContext<{ readonly user: SessionUser | null } | undefined>(
  "WarlockSessionContext",
  undefined,
);

/**
 * The signed-in user's projection, or `null` for a guest. Typed by `SessionRegistry`.
 */
export function useUser(): SessionUser | null;
/**
 * The user of a page guarded by `requireUser()`: non-null in the type, because the page's
 * guard means a guest never reaches it. Pass the page's own route name (a `guard: "user"` entry of
 * the generated registry; any other name fails to compile).
 *
 * The name is the opt-in, not just a type hint. Signing out (or a session expiring) while the page
 * is still mounted flips the store to a guest before the navigation away completes; a plain
 * `useUser()` would then return `null` for a frame and crash a component that reads
 * `user.name`. With a name, the hook keeps returning the LAST signed-in user it saw in this
 * mounted component instead of `null`. Components that do not pass a name are unaffected.
 *
 * @example
 * const user = useUser("account.show"); // SessionUser, never null
 */
export function useUser<Name extends GuardedPageRouteName>(routeName: Name): SessionUser;
export function useUser(routeName?: string): SessionUser | null {
  const provided = useContext(SessionContext);
  const stored = useSyncExternalStore(subscribe, getSessionSnapshot, getSessionSnapshot);
  const current = provided !== undefined ? provided.user : stored;
  const [lastSignedIn, setLastSignedIn] = useState<SessionUser | null>(null);

  if (routeName === undefined) return current;

  // State belongs to the render being committed; an abandoned suspended render
  // must not overwrite the last user retained by the mounted tree.
  if (current !== null && current !== lastSignedIn) setLastSignedIn(current);

  return current ?? lastSignedIn;
}
