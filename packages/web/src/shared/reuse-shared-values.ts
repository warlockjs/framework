/** A frozen data tree is safe to reconcile by value. Skip graphs whose identity can be observable. */
function isReusableTree(value: unknown, seen: Set<object>): boolean {
  if (value === null || typeof value !== "object") {
    return typeof value !== "function" && typeof value !== "symbol";
  }
  if (seen.has(value) || !Object.isFrozen(value)) return false;

  const array = Array.isArray(value);
  const prototype: unknown = Object.getPrototypeOf(value);
  if (
    array ? prototype !== Array.prototype : prototype !== Object.prototype && prototype !== null
  ) {
    return false;
  }
  seen.add(value);

  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string") return false;
    if (array && key === "length") continue;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (
      descriptor === undefined ||
      !descriptor.enumerable ||
      !("value" in descriptor) ||
      !isReusableTree(descriptor.value, seen)
    ) {
      return false;
    }
  }
  return true;
}

/** Previous snapshots have already passed the reusable-tree check. */
function overlapsIncomingTree(previous: unknown, incomingObjects: Set<object>): boolean {
  return (
    previous !== null &&
    typeof previous === "object" &&
    (incomingObjects.has(previous) ||
      Object.values(previous).some((value) => overlapsIncomingTree(value, incomingObjects)))
  );
}

type PlainObject = Readonly<Record<string, unknown>>;

function reuse(previous: unknown, incoming: unknown): unknown {
  if (
    previous === incoming ||
    previous === null ||
    incoming === null ||
    typeof previous !== "object" ||
    typeof incoming !== "object"
  ) {
    return incoming;
  }

  const prototype = Object.getPrototypeOf(incoming) as object | null;
  if (Object.getPrototypeOf(previous) !== prototype) return incoming;

  const oldObject = previous as PlainObject;
  const newObject = incoming as PlainObject;
  const oldKeys = Object.keys(oldObject);
  const keys = Object.keys(newObject);
  const array = Array.isArray(incoming);
  let same = keys.length === oldKeys.length && (!array || incoming.length === oldObject.length);
  let replacements: Map<string, unknown> | undefined;

  for (const [index, key] of keys.entries()) {
    const incomingChild = newObject[key];
    const hadKey = Object.hasOwn(oldObject, key);
    const previousChild = hadKey ? oldObject[key] : undefined;
    const child = hadKey ? reuse(previousChild, incomingChild) : incomingChild;
    if (oldKeys[index] !== key || !Object.is(previousChild, child)) same = false;
    if (!Object.is(incomingChild, child)) (replacements ??= new Map()).set(key, child);
  }

  if (same) return previous;
  if (replacements === undefined) return incoming;

  const result = array ? new Array<unknown>(incoming.length) : Object.create(prototype);
  for (const key of keys) {
    Object.defineProperty(result, key, {
      enumerable: true,
      value: replacements.has(key) ? replacements.get(key) : newObject[key],
    });
  }
  return Object.freeze(result);
}

/** Reconcile one selector snapshot against the previous eligible selector snapshot. */
export function reuseSharedValues<T>(
  previous: T | undefined,
  incoming: T,
): { snapshot: T; reusable: boolean } {
  const incomingObjects = new Set<object>();
  if (!isReusableTree(incoming, incomingObjects)) return { snapshot: incoming, reusable: false };
  // An old object may have moved to another key in the new payload. Keep both
  // graphs intact rather than accidentally making two different values aliases.
  if (overlapsIncomingTree(previous, incomingObjects))
    return { snapshot: incoming, reusable: true };
  return { snapshot: reuse(previous, incoming) as T, reusable: true };
}
