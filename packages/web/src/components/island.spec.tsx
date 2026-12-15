// @vitest-environment jsdom
import { act, useState, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { hydrateIslands } from "../client/hydrate-islands";
import { markNonHydrating } from "../server/page-render-bundle";
import { DocumentContext, type DocumentContextValue } from "./document-context";
import { Island } from "./island";
import { Scripts } from "./scripts";

const documentValue = {
  nonce: "abc",
  islandModuleUrl: "/assets/islands.mjs",
  payload: markNonHydrating({ pageData: { secret: "private-data" } }),
} as unknown as DocumentContextValue;

function render(children: ReactNode): void {
  document.body.innerHTML = renderToString(
    <DocumentContext.Provider value={documentValue}>{children}</DocumentContext.Provider>,
  );
}

function Counter({ label }: { label: string }) {
  const [count, update] = useState(0);
  return (
    <button onClick={() => update(count + 1)}>
      {label} {count}
    </button>
  );
}

beforeEach(() => vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true));
afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

it("sends just the island entry and public props and hydrates each root once", async () => {
  const label = '<demo " &>';
  render(
    <>
      <p>Static</p>
      <Island name="counter" component={Counter} props={{ label }} />
      <Scripts />
    </>,
  );
  expect(document.body.innerHTML).not.toContain("private-data");
  const scripts = [...document.querySelectorAll("script")];
  expect(scripts.map((script) => [script.type, script.getAttribute("src"), script.nonce])).toEqual([
    ["module", "/assets/islands.mjs", "abc"],
  ]);
  const button = document.querySelector("button")!;
  const load = vi.fn(async () => ({ default: Counter }));
  const root = document.querySelector("p");

  await act(async () => {
    hydrateIslands({ counter: load });
    hydrateIslands({ counter: load });
    await vi.dynamicImportSettled();
  });
  await act(async () => button.click());

  expect(load).toHaveBeenCalledTimes(1);
  expect(button.textContent).toBe(`${label} 1`);
  expect(document.querySelector("button")).toBe(button);
  expect(document.querySelector("p")).toBe(root);
});

it("defers idle and visible islands, supports focus, and ignores inherited registrations", async () => {
  const observe = vi.fn();
  const disconnect = vi.fn();
  let reportVisibility!: IntersectionObserverCallback;
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: IntersectionObserverCallback) {
        reportVisibility = callback;
      }
      observe = observe;
      disconnect = disconnect;
    },
  );
  let onIdle!: IdleRequestCallback;
  const requestIdle = vi.fn((callback: IdleRequestCallback) => {
    onIdle = callback;
    return 17;
  });
  const cancelIdle = vi.fn();
  vi.stubGlobal("requestIdleCallback", requestIdle);
  vi.stubGlobal("cancelIdleCallback", cancelIdle);
  render(
    <>
      <Island name="idle" component={Counter} props={{ label: "Idle" }} when="idle" />
      <Island name="visible" component={Counter} props={{ label: "Visible" }} when="visible" />
      <Island name="foreign" component={Counter} props={{ label: "Foreign" }} />
    </>,
  );
  const idle = vi.fn(async () => ({ default: Counter }));
  const visible = vi.fn(async () => ({ default: Counter }));
  const foreign = vi.fn();
  const registered = Object.assign(Object.create({ foreign }), { idle, visible });
  const [idleButton, visibleButton, foreignButton] = document.querySelectorAll("button");

  hydrateIslands(registered);
  await vi.dynamicImportSettled();
  expect(idle).not.toHaveBeenCalled();
  expect(visible).not.toHaveBeenCalled();
  expect(foreign).not.toHaveBeenCalled();
  expect(observe).toHaveBeenCalledExactlyOnceWith(visibleButton!.parentElement);
  expect(requestIdle).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { timeout: 1000 });

  await act(async () => {
    idleButton!.focus();
    onIdle({ didTimeout: true, timeRemaining: () => 0 });
    reportVisibility(
      [{ isIntersecting: true } as IntersectionObserverEntry],
      {} as IntersectionObserver,
    );
    await vi.dynamicImportSettled();
  });
  await act(async () => {
    for (const button of [idleButton, visibleButton, foreignButton]) button!.click();
  });
  expect(idle).toHaveBeenCalledTimes(1);
  expect(visible).toHaveBeenCalledTimes(1);
  expect(foreign).not.toHaveBeenCalled();
  expect(disconnect).toHaveBeenCalledTimes(1);
  expect(cancelIdle).toHaveBeenCalledExactlyOnceWith(17);
  expect([...document.querySelectorAll("button")].map((button) => button.textContent)).toEqual([
    "Idle 1",
    "Visible 1",
    "Foreign 0",
  ]);
});
