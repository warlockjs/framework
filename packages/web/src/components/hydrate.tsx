import {
  Suspense,
  createContext,
  use,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from "react";

const HydrationBoundaryContext = createContext(false);

export type HydrateProps = ComponentPropsWithoutRef<"div"> & {
  /** When to hydrate the server-rendered contents of this container. */
  when: "visible" | "idle";
};

// The server snapshot is also read during an initial hydration render. A
// section mounted after a client-side navigation has no server DOM to defer.
const subscribe = () => () => {};
const getHydrationSnapshot = () => true;
const getClientSnapshot = () => false;

const interactionEvents = [
  "focusin",
  "pointerover",
  "pointerdown",
  "touchstart",
  "keydown",
  "click",
  "input",
  "change",
  "submit",
] as const;

function createHydrationGate() {
  let fulfill!: () => void;
  const promise = new Promise<void>((resolve) => {
    fulfill = resolve;
  }) as Promise<void> & { status?: "fulfilled"; value?: undefined };

  return {
    promise,
    release() {
      // Make React's synchronous hydration attempt during a discrete event
      // see the fulfilled value before the Promise microtasks run.
      promise.status = "fulfilled";
      promise.value = undefined;
      fulfill();
    },
  };
}

function WaitForHydration({
  children,
  promise,
  finish,
}: {
  children: ReactNode;
  promise: Promise<void> | undefined;
  finish?: (pending: undefined) => void;
}): ReactNode {
  const hydrating = useSyncExternalStore(subscribe, getClientSnapshot, getHydrationSnapshot);
  // React can switch a dehydrated boundary to client rendering after an
  // ancestor context update. Keep the section usable by rendering immediately.
  if (promise !== undefined && hydrating) use(promise);
  useLayoutEffect(() => finish?.(undefined), [finish]);
  return children;
}

/**
 * Keep a section's SSR markup and hydrate it on visibility, during idle time,
 * or when a visitor interacts with it. Renders a div around the section.
 */
export function Hydrate({ children, when, ...props }: HydrateProps): ReactNode {
  const hasDeferredAncestor = useContext(HydrationBoundaryContext);
  const initiallyHydrating = useRef<boolean | undefined>(undefined);
  const hydrating = useSyncExternalStore(
    subscribe,
    () => initiallyHydrating.current ?? false,
    getHydrationSnapshot,
  );
  // Use the initial snapshot for the lifetime of this wrapper. A store-driven
  // update during hydration would interrupt React's dehydrated boundary.
  initiallyHydrating.current ??= hydrating;
  const [pending, setPending] = useState(() =>
    !hasDeferredAncestor && hydrating && typeof window !== "undefined"
      ? { gate: createHydrationGate(), children }
      : undefined,
  );
  const wrapper = useRef<HTMLDivElement>(null);
  const content = pending === undefined ? children : pending.children;
  // Retain the dehydrated boundary on a parent update. When its contents change,
  // hydrate the initial tree first and apply the update once that tree commits.
  const boundary = useMemo(
    () => (
      <Suspense fallback={null}>
        <WaitForHydration
          promise={pending?.gate.promise}
          finish={pending === undefined ? undefined : setPending}
        >
          {/* During the first interaction, an inner boundary cannot install its own
              event listener until the outer boundary hydrates. Hydrate them together. */}
          <HydrationBoundaryContext.Provider value={true}>
            {content}
          </HydrationBoundaryContext.Provider>
        </WaitForHydration>
      </Suspense>
    ),
    [content, pending],
  );

  useLayoutEffect(() => {
    const element = wrapper.current;
    const view = element?.ownerDocument.defaultView;
    if (!pending || pending.gate.promise.status === "fulfilled" || !element || !view) return;

    let observer: IntersectionObserver | undefined;
    let idle: number | undefined;
    let timer: number | undefined;

    const cleanup = () => {
      observer?.disconnect();
      if (idle !== undefined) view.cancelIdleCallback(idle);
      if (timer !== undefined) view.clearTimeout(timer);
      for (const type of interactionEvents) view.removeEventListener(type, onInteraction, true);
    };

    const release = () => {
      cleanup();
      pending.gate.release();
    };

    // Window capture runs ahead of React's root listener, including when
    // Warlock hydrates the document itself. Leave the original event intact.
    const onInteraction = (event: Event) => {
      if (event.composedPath().includes(element)) release();
    };

    if (children !== pending.children || element.contains(element.ownerDocument.activeElement)) {
      release();
      return;
    }

    for (const type of interactionEvents) view.addEventListener(type, onInteraction, true);

    if (when === "visible" && typeof view.IntersectionObserver === "function") {
      observer = new view.IntersectionObserver((entries) => {
        if (entries.some((entry) => entry.isIntersecting)) release();
      });
      observer.observe(element);
    } else if (
      typeof view.requestIdleCallback === "function" &&
      typeof view.cancelIdleCallback === "function"
    ) {
      idle = view.requestIdleCallback(release, { timeout: 1_000 });
    } else {
      timer = view.setTimeout(release, 0);
    }

    return cleanup;
  }, [pending, when, children]);

  return (
    <div {...props} ref={wrapper}>
      {boundary}
    </div>
  );
}
