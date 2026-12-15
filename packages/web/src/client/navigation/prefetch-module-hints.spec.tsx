// @vitest-environment jsdom
import { stringify } from "devalue";
import { act } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import { Link } from "../../components/link";
import { publishRouteTable, resetRouteTable } from "../../routing/route-table";
import { connectPrefetchChunkWarmer, resetPrefetchCache, takePrefetchedPageData } from "./prefetch";
import {
  PREFETCH_MODULES_ATTRIBUTE,
  readDocumentPrefetchModuleHints,
} from "./prefetch-module-hints";

afterEach(() => {
  resetPrefetchCache();
  resetRouteTable();
  document.head.replaceChildren();
  document.body.replaceChildren();
  readDocumentPrefetchModuleHints(document);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("hydrates matching hints and preloads only JS while a named prefetch redirects", async () => {
  const guessed = { name: "guessed", path: "/guess" };
  const destination = { name: "dest", path: "/destination" };
  publishRouteTable([{ ...guessed, prefetchModuleUrls: ["/assets/guess.js"] }, destination]);

  const renderLinks = () => (
    <>
      <Link to="guessed" prefetch>
        Hover or focus
      </Link>
      <Link to="guessed">Regular link</Link>
    </>
  );
  const container = document.createElement("div");
  container.innerHTML = renderToString(renderLinks());
  document.body.append(container);
  const [prefetch, regular] = container.querySelectorAll("a");
  expect(prefetch!.getAttribute(PREFETCH_MODULES_ATTRIBUTE)).toBe('["guessed","/assets/guess.js"]');
  expect(regular!.hasAttribute(PREFETCH_MODULES_ATTRIBUTE)).toBe(false);

  publishRouteTable([guessed, destination]);
  readDocumentPrefetchModuleHints(document);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(DOMTokenList.prototype, "supports").mockImplementation(
    (token) => token === "modulepreload",
  );
  const errors = vi.spyOn(console, "error");
  const hydrationError = vi.fn();
  let root!: ReturnType<typeof hydrateRoot>;
  await act(async () => {
    root = hydrateRoot(container, renderLinks(), { onRecoverableError: hydrationError });
  });

  const loadPage = vi.fn();
  const disconnect = connectPrefetchChunkWarmer(loadPage);
  let resolveResponse!: (value: unknown) => void;
  const response = new Promise((resolve) => {
    resolveResponse = resolve;
  });
  const fetchMock = vi.fn(() => response);
  vi.stubGlobal("fetch", fetchMock);
  try {
    expect(document.head.children).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
    await act(async () => prefetch!.focus());

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(
      [...document.head.children].map((element) => [
        element.getAttribute("rel"),
        element.getAttribute("href"),
      ]),
    ).toEqual([["modulepreload", "/assets/guess.js"]]);
    expect(loadPage).not.toHaveBeenCalled();

    resolveResponse({
      ok: true,
      status: 200,
      url: "/destination",
      redirected: true,
      headers: new Headers({ "content-type": "application/json" }),
      text: async () =>
        stringify({
          name: "dest",
          locale: "en",
          appData: {},
          layoutData: {},
          pageData: {},
          shared: {},
          translations: {},
        }),
    });
    await vi.waitFor(() => {
      expect(takePrefetchedPageData("/guess")).toMatchObject({ payload: { name: "dest" } });
    });
    expect(loadPage).not.toHaveBeenCalled();
    expect(document.head.querySelector('link[rel="stylesheet"]')).toBeNull();
    expect(errors).not.toHaveBeenCalled();
    expect(hydrationError).not.toHaveBeenCalled();
  } finally {
    disconnect();
    await act(async () => root.unmount());
  }
});
