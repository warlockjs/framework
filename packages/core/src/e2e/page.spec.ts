import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CdpConnection } from "./cdp";
import { fakeCdp, type FakeCommand } from "./fake-cdp.test-support";
import { boxesStable, BrowserPage } from "./page";
import type { E2EEvidence, E2ESpec } from "./types";

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});
export function makeEvidence(): E2EEvidence {
  return {
    schemaVersion: 1,
    startedAt: new Date().toISOString(),
    durationMs: 0,
    status: "running",
    steps: [],
    console: [],
    networkFailures: [],
    screenshots: [],
    processes: [],
    errors: [],
  };
}
async function setup(
  evaluate: (expression: string) => unknown = () => true,
  extra: Partial<E2ESpec> = {},
) {
  const endpoint = await fakeCdp((command: FakeCommand) => {
    if (command.method === "Runtime.evaluate")
      return { result: { result: { value: evaluate(String(command.params.expression)) } } };
    if (command.method === "Page.captureScreenshot")
      return { result: { data: Buffer.from("fake png").toString("base64") } };
    return { result: {} };
  });
  cleanups.push(endpoint.close);
  const cdp = await CdpConnection.connect(endpoint.url);
  cleanups.push(() => cdp.close());
  const directory = await mkdtemp(join(tmpdir(), "warlock-page-spec-"));
  cleanups.push(() => rm(directory, { recursive: true, force: true }));
  const evidence = makeEvidence();
  const page = new BrowserPage(cdp, "http://127.0.0.1:12345", directory, evidence, {
    app: {},
    run: async () => {},
    ...extra,
  });
  return { page, endpoint, evidence, directory };
}
const stable = { x: 50, y: 60, width: 100, height: 20, reason: "" };

describe("browser page over a fake CDP endpoint", () => {
  it("waits for an uncovered, stationary box and rechecks after hover", async () => {
    let probe = 0;
    const { page, endpoint, evidence } = await setup(() => {
      probe++;
      if (probe === 1) return { ...stable, reason: "target is covered by DIALOG" };
      if (probe === 2) return { ...stable, width: 80 };
      if (probe === 5) return { ...stable, reason: "hover overlay" };
      return stable;
    });
    await page.click("#save", 2000);
    const mouse = endpoint.commands.filter(({ method }) => method === "Input.dispatchMouseEvent");
    expect(mouse.map(({ params }) => params.type)).toEqual([
      "mouseMoved",
      "mouseMoved",
      "mousePressed",
      "mouseReleased",
    ]);
    expect(probe).toBeGreaterThanOrEqual(8);
    expect(mouse.at(-2)?.params).toMatchObject({ x: 50, y: 60, buttons: 1, clickCount: 1 });
    expect(evidence.steps[0]).toMatchObject({ name: "click #save", status: "passed" });
  });

  it("fails a covered click with a clear reason and never presses the mouse", async () => {
    const { page, endpoint, evidence } = await setup(() => ({
      ...stable,
      reason: "target is covered by DIALOG#modal",
    }));
    await expect(page.click("#save", 100)).rejects.toThrow("target is covered by DIALOG#modal");
    expect(endpoint.commands.some(({ method }) => method === "Input.dispatchMouseEvent")).toBe(
      false,
    );
    expect(evidence.steps[0].status).toBe("failed");
  });

  it("keeps the covered reason when a later probe runs out of the deadline", async () => {
    // Only Date is faked, so the deadline does not depend on how fast this machine is:
    // the clock moves when the second probe arrives, never because wall time passed.
    vi.useFakeTimers({ toFake: ["Date"] });
    cleanups.push(() => {
      vi.useRealTimers();
    });
    let probes = 0;
    const endpoint = await fakeCdp((command: FakeCommand) => {
      if (command.method !== "Runtime.evaluate") return { result: {} };
      probes++;
      // The first probe answers with the covered target. The second gets no reply and
      // moves the clock past the deadline, so it fails with a CDP timeout.
      if (probes === 1)
        return {
          result: { result: { value: { ...stable, reason: "target is covered by DIALOG#modal" } } },
        };
      vi.setSystemTime(Date.now() + 1000);
      return undefined;
    });
    cleanups.push(endpoint.close);
    const cdp = await CdpConnection.connect(endpoint.url);
    cleanups.push(() => cdp.close());
    const directory = await mkdtemp(join(tmpdir(), "warlock-page-spec-"));
    cleanups.push(() => rm(directory, { recursive: true, force: true }));
    const page = new BrowserPage(cdp, "http://127.0.0.1:12345", directory, makeEvidence(), {
      app: {},
      run: async () => {},
    });
    await expect(page.click("#save", 100)).rejects.toThrow(
      /^Cannot click "#save" within 100ms: target is covered by DIALOG#modal$/,
    );
    expect(probes).toBe(2);
    expect(endpoint.commands.some(({ method }) => method === "Input.dispatchMouseEvent")).toBe(
      false,
    );
  });

  it("never centres a click target: a fully visible target keeps the page scroll", async () => {
    let probeSource = "";
    const { page } = await setup((expression) => {
      if (expression.includes("scrollIntoView")) {
        probeSource = expression;
        return stable;
      }
      return true;
    });
    await page.click("#save", 100);

    // The probe's own source is RUN, not grepped: a string match on generated
    // source proves only that the file says what the file says. Run it against
    // a small fake document whose
    // scrollIntoView follows the "nearest" contract.
    const run = async (top: number) => {
      let scrollY = 300;
      const height = 520;
      class FakeElement {
        isConnected = true;
        scrollIntoView(options: { block: string }) {
          if (options.block === "center") scrollY = Math.max(0, scrollY + top - height / 2);
          else if (top < 0) scrollY += top;
          else if (top + 40 > height) scrollY += top + 40 - height;
        }
        getBoundingClientRect() {
          return { x: 10, y: top, width: 80, height: 40 };
        }
        matches() {
          return false;
        }
        closest() {
          return null;
        }
        contains() {
          return true;
        }
      }
      const element = new FakeElement();
      vi.stubGlobal("HTMLElement", FakeElement);
      vi.stubGlobal("SVGElement", class {});
      vi.stubGlobal("document", {
        querySelector: () => element,
        elementFromPoint: () => element,
      });
      vi.stubGlobal("requestAnimationFrame", (callback: () => void) => callback());
      vi.stubGlobal("getComputedStyle", () => ({
        visibility: "visible",
        display: "block",
        opacity: "1",
      }));
      vi.stubGlobal("innerWidth", 1280);
      vi.stubGlobal("innerHeight", height);
      try {
        // The probe only exists as the source string the browser evaluates, so
        // the only way to test its behaviour is to evaluate that same string.
        // eslint-disable-next-line no-eval
        await (0, eval)(probeSource);
      } finally {
        vi.unstubAllGlobals();
      }
      return scrollY;
    };
    expect(await run(12)).toBe(300); // fully visible (sticky header): scroll untouched
    expect(await run(900)).toBeGreaterThan(300); // off screen: still scrolled into view
  });

  it("compares dimensions as well as centers for layout stability", () => {
    expect(boxesStable(stable, { ...stable, width: 101 })).toBe(false);
    expect(boxesStable(stable, { ...stable, x: 50.1 })).toBe(true);
    expect(boxesStable(stable, { ...stable, reason: "hidden" })).toBe(false);
  });

  it("clears with native setters, then fills and types Unicode using CDP text input", async () => {
    const { page, endpoint } = await setup((expression) =>
      expression.includes("scrollIntoView") ? stable : true,
    );
    await page.fill("#name", "Ada");
    await page.type("#name", " مرحبا");
    expect(
      endpoint.commands
        .filter(({ method }) => method === "Input.insertText")
        .map(({ params }) => params.text),
    ).toEqual(["Ada", " مرحبا"]);
    expect(
      endpoint.commands.some(({ params }) =>
        String(params.expression).includes("setter.call(element,''"),
      ),
    ).toBe(true);
  });

  it("waits for selector/text/URL conditions and records timeout failures", async () => {
    let polls = 0;
    const { page } = await setup(() => ++polls > 1);
    await page.waitFor({ selector: "h1", text: "Ready", url: "/ready", timeoutMs: 300 });
    await expect(page.waitFor({})).rejects.toThrow("selector, text, or URL");
    const never = await setup(() => false);
    await expect(never.page.waitFor({ text: "missing", timeoutMs: 60 })).rejects.toThrow("waitFor");
  });

  describe("waitFor with several elements matching the selector", () => {
    type FakeElement = { text: string; width?: number; visibility?: string };
    // Runs the browser-side expression against a minimal document.
    const withElements = (elements: FakeElement[], href = "http://127.0.0.1:12345/") => {
      const wrapped = elements.map((element) => ({
        innerText: element.text,
        getBoundingClientRect: () => ({ width: element.width ?? 10, height: 10 }),
        visibility: element.visibility ?? "visible",
      }));
      return (expression: string) =>
        new Function("document", "location", "getComputedStyle", `return ${expression};`)(
          { querySelectorAll: () => wrapped, body: wrapped[0] },
          { href },
          (element: { visibility: string }) => ({ visibility: element.visibility }),
        );
    };

    it("passes when the text is on a later match, not only the first", async () => {
      const { page } = await setup(withElements([{ text: "first" }, { text: "second needle" }]));
      await page.waitFor({ selector: ".row", text: "needle", timeoutMs: 300 });
    });

    it("still fails when no visible match holds the text", async () => {
      const { page } = await setup(
        withElements([
          { text: "first" },
          { text: "hidden needle", visibility: "hidden" },
          { text: "collapsed needle", width: 0 },
        ]),
      );
      await expect(
        page.waitFor({ selector: ".row", text: "needle", timeoutMs: 100 }),
      ).rejects.toThrow("waitFor");
    });

    it("passes on the first visible match when no text is asked", async () => {
      const { page } = await setup(
        withElements([{ text: "hidden", visibility: "hidden" }, { text: "shown" }]),
      );
      await page.waitFor({ selector: ".row", timeoutMs: 300 });
    });
  });

  it("arms navigation before invoking the action, including reloads", async () => {
    const before = { href: "http://127.0.0.1:12345/", timeOrigin: 1 };
    const { page, endpoint } = await setup((expression) =>
      expression.startsWith("({href:") ? before : true,
    );
    await page.waitForNavigation(
      async () => {
        expect(endpoint.commands[0]?.params.expression).toBe(
          "({href:location.href,timeOrigin:performance.timeOrigin})",
        );
      },
      { url: "/done" },
    );
    expect(endpoint.commands.at(-1)?.params.expression).toContain("performance.timeOrigin !== 1");
  });

  it("detects expanded phone viewports and still saves evidence screenshots", async () => {
    const report = {
      requestedWidth: 390,
      innerWidth: 448,
      documentWidth: 448,
      bodyWidth: 448,
      offenders: [
        {
          tag: "TABLE",
          width: 448,
          scrollWidth: 448,
          right: 448,
          left: 0,
          id: "wide",
          className: "",
        },
      ],
    };
    const { page, evidence, directory } = await setup((expression) =>
      expression.includes("requestedWidth:") ? report : true,
    );
    await expect(
      page.captureViewports("broken", [{ name: "phone", width: 390, height: 844, mobile: true }]),
    ).rejects.toThrow(/448.*TABLE/);
    expect(evidence.screenshots[0].viewport.width).toBe(390);
    expect(await readFile(join(directory, evidence.screenshots[0].file), "utf8")).toBe("fake png");
  });

  it("applies the requested metrics once and accepts a matching layout width", async () => {
    const { page, endpoint } = await setup(() => 390);
    await page.setViewport({ name: "phone", width: 390, height: 844, mobile: true });
    const overrides = endpoint.commands.filter(
      ({ method }) => method === "Emulation.setDeviceMetricsOverride",
    );
    expect(overrides).toHaveLength(1);
    expect(overrides[0].params).toMatchObject({ width: 390, height: 844, mobile: true });
  });

  it("fails loudly when a phone viewport still reports a wider layout width", async () => {
    const { page } = await setup((expression) => (expression.includes("clientWidth") ? 980 : true));
    await expect(
      page.setViewport({ name: "phone", width: 390, height: 844, mobile: true }),
    ).rejects.toThrow(/phone requested 390px but the document reports a 980px layout width/);
  });

  it("records errors, HTTP failures and canceled requests; allowlists retain evidence", async () => {
    const { page, endpoint, evidence } = await setup(() => true, {
      allowConsoleErrors: [/expected/g],
      allowNetworkFailures: [
        { url: "/missing", status: 404 },
        { url: "/cancel", errorText: "ERR_ABORTED" },
      ],
    });
    endpoint.event("Runtime.consoleAPICalled", {
      type: "error",
      args: [{ value: "expected warning" }],
    });
    endpoint.event("Runtime.exceptionThrown", { exceptionDetails: { text: "expected exception" } });
    endpoint.event("Network.requestWillBeSent", {
      requestId: "1",
      request: { url: "http://local/missing" },
    });
    endpoint.event("Network.responseReceived", {
      requestId: "1",
      response: { url: "http://local/missing", status: 404 },
    });
    endpoint.event("Network.loadingFinished", { requestId: "1" });
    endpoint.event("Network.requestWillBeSent", {
      requestId: "2",
      request: { url: "http://local/cancel" },
    });
    endpoint.event("Network.loadingFailed", {
      requestId: "2",
      errorText: "net::ERR_ABORTED",
      canceled: true,
    });
    await delay(20);
    expect(() => page.assertHealthy()).not.toThrow();
    expect(evidence.networkFailures).toHaveLength(2);
    expect(evidence.networkFailures.every(({ allowed }) => allowed)).toBe(true);
    expect(evidence.console.every(({ allowed }) => allowed)).toBe(true);
    endpoint.event("Log.entryAdded", { entry: { level: "error", text: "boom: not allowlisted" } });
    endpoint.event("Network.responseReceived", {
      requestId: "3",
      response: { url: "http://local/missing", status: 500 },
    });
    await delay(20);
    expect(() => page.assertHealthy()).toThrow("1 console errors, 1 failed HTTP/network requests");
  });

  it("does not silently pass while an HTTP request remains in flight", async () => {
    const { page, endpoint } = await setup();
    endpoint.event("Network.requestWillBeSent", {
      requestId: "1",
      request: { url: "http://local/slow" },
    });
    await delay(20);
    await expect(page.waitForNetworkIdle(50)).rejects.toThrow(
      "Pending requests: http://local/slow",
    );
  });
});

describe("requests the page is never told the end of", () => {
  const request = (requestId: string, loaderId: string, path: string) => ({
    requestId,
    loaderId,
    request: { url: `http://127.0.0.1:12345${path}` },
  });
  const navigated = (loaderId: string, parentId?: string) => ({
    frame: { id: "main", loaderId, parentId },
  });

  it("stops waiting for the old document's requests when the page navigates", async () => {
    const { page, endpoint, evidence } = await setup();
    endpoint.event("Network.requestWillBeSent", request("9.1", "OLD", "/hang"));
    endpoint.event("Network.requestWillBeSent", request("NEW", "NEW", "/next"));
    endpoint.event("Page.frameNavigated", navigated("NEW"));
    await delay(20);
    // The new document's own request is still awaited.
    await expect(page.waitForNetworkIdle(50)).rejects.toThrow(
      "Pending requests: http://127.0.0.1:12345/next",
    );

    endpoint.event("Network.loadingFinished", { requestId: "NEW" });
    await page.waitForNetworkIdle(2000);
    expect(evidence.networkFailures).toEqual([]);
  });

  it("keeps the page's requests when only a child frame navigates", async () => {
    const { page, endpoint } = await setup();
    endpoint.event("Network.requestWillBeSent", request("9.1", "OLD", "/slow"));
    endpoint.event("Page.frameNavigated", navigated("CHILD", "main"));
    await delay(20);

    await expect(page.waitForNetworkIdle(50)).rejects.toThrow("Pending requests");
  });

  it("stops waiting for a removed frame's requests, not for a frame changing process", async () => {
    const { page, endpoint } = await setup();
    endpoint.event("Network.requestWillBeSent", {
      ...request("FRAME", "FRAME", "/frame"),
      frameId: "child",
    });
    endpoint.event("Page.frameDetached", { frameId: "child", reason: "swap" });
    await delay(20);
    await expect(page.waitForNetworkIdle(50)).rejects.toThrow("Pending requests");

    endpoint.event("Page.frameDetached", { frameId: "child", reason: "remove" });
    await page.waitForNetworkIdle(2000);
  });

  it("does not wait for a worker's script, which only the worker reports as finished", async () => {
    const { page, endpoint } = await setup();
    endpoint.event("Network.requestWillBeSent", request("WORKER", "", "/worker.js"));
    await delay(20);

    await page.waitForNetworkIdle(2000);
  });
});

describe("accessibility scans", () => {
  const violation = {
    id: "label",
    impact: "critical",
    help: "Label inputs",
    helpUrl: "https://example.test/label",
    nodes: [{ target: ["#email"] }, { target: ["#name"] }],
  };
  it("injects axe through CDP, reports selectors and retains failed results", async () => {
    const { page, endpoint, evidence } = await setup((expression) =>
      expression.includes("const results = await axe.run")
        ? { url: "http://fixture/", violations: [structuredClone(violation)], incomplete: [] }
        : true,
    );
    await expect(page.assertAccessible()).rejects.toThrow('label: ["#email"]');
    expect(evidence.accessibility?.[0].violations).toHaveLength(1);
    expect(
      endpoint.commands.some(
        (command) =>
          command.method === "Runtime.evaluate" &&
          String(command.params.expression).includes("axe"),
      ),
    ).toBe(true);
  });
  it("allows exact rule/selector pairs without hiding other nodes", async () => {
    const { page, evidence } = await setup((expression) =>
      expression.includes("const results = await axe.run")
        ? { url: "http://fixture/", violations: [structuredClone(violation)], incomplete: [] }
        : true,
    );
    await expect(
      page.assertAccessible({ allow: [{ id: "label", selector: "#email" }] }),
    ).rejects.toThrow("#name");
    expect(evidence.accessibility?.[0].violations[0].nodes.map((node) => node.allowed)).toEqual([
      true,
      false,
    ]);
    await expect(page.assertAccessible({ allow: [{ id: "label" }] })).resolves.toBeDefined();
  });
  it("retains incomplete checks for manual review on a passing scan", async () => {
    const { page, evidence } = await setup((expression) =>
      expression.includes("const results = await axe.run")
        ? { url: "http://fixture/", violations: [], incomplete: [violation] }
        : true,
    );
    await page.assertAccessible({ selector: "main", tags: ["wcag2aa"] });
    expect(evidence.accessibility?.[0].incomplete).toHaveLength(1);
  });
});

describe("mocked requests and extra headers", () => {
  const paused = (requestId: string, url: string) => ({ requestId, request: { url } });
  const commandsOf = (endpoint: { commands: FakeCommand[] }, method: string) =>
    endpoint.commands.filter((command) => command.method === method);

  it("fulfils a matching request with JSON and continues the others", async () => {
    const { page, endpoint } = await setup();

    await page.mockRequests([{ url: "/api/contact", status: 500, body: { error: "down" } }]);
    expect(commandsOf(endpoint, "Fetch.enable")).toHaveLength(1);

    endpoint.event("Fetch.requestPaused", paused("a", "http://app/api/contact"));
    endpoint.event("Fetch.requestPaused", paused("b", "http://app/other"));

    await vi.waitFor(() => {
      expect(commandsOf(endpoint, "Fetch.fulfillRequest")).toHaveLength(1);
      expect(commandsOf(endpoint, "Fetch.continueRequest")).toHaveLength(1);
    });

    const fulfilled = commandsOf(endpoint, "Fetch.fulfillRequest")[0]!;

    expect(fulfilled.params).toMatchObject({
      requestId: "a",
      responseCode: 500,
      responseHeaders: [{ name: "content-type", value: "application/json" }],
    });
    expect(Buffer.from(String(fulfilled.params.body), "base64").toString()).toBe(
      '{"error":"down"}',
    );
    expect(commandsOf(endpoint, "Fetch.continueRequest")[0]!.params).toEqual({ requestId: "b" });
  });

  it("fails a request as unreachable and stops answering after clearMocks", async () => {
    const { page, endpoint } = await setup();

    await page.mockRequests([{ url: /\/api\//, fail: "unreachable" }]);
    endpoint.event("Fetch.requestPaused", paused("a", "http://app/api/contact"));

    await vi.waitFor(() => expect(commandsOf(endpoint, "Fetch.failRequest")).toHaveLength(1));
    expect(commandsOf(endpoint, "Fetch.failRequest")[0]!.params).toEqual({
      requestId: "a",
      errorReason: "ConnectionRefused",
    });

    await page.clearMocks();
    expect(commandsOf(endpoint, "Fetch.disable")).toHaveLength(1);

    endpoint.event("Fetch.requestPaused", paused("b", "http://app/api/contact"));
    await vi.waitFor(() => expect(commandsOf(endpoint, "Fetch.continueRequest")).toHaveLength(1));
  });

  it("sends extra headers with every request", async () => {
    const { page, endpoint } = await setup();

    await page.setExtraHeaders({ locale: "ar" });

    expect(commandsOf(endpoint, "Network.setExtraHTTPHeaders")[0]!.params).toEqual({
      headers: { locale: "ar" },
    });
  });
});

describe("out-of-process iframes", () => {
  const attached = (sessionId: string, type = "iframe", waitingForDebugger = true) => ({
    sessionId,
    targetInfo: { targetId: `target-${sessionId}`, type, url: "http://frame.test/" },
    waitingForDebugger,
  });
  const commandsOf = (endpoint: { commands: FakeCommand[] }, method: string, sessionId?: string) =>
    endpoint.commands.filter(
      (command) => command.method === method && command.sessionId === sessionId,
    );
  const methodsOn = (endpoint: { commands: FakeCommand[] }, sessionId: string) =>
    endpoint.commands
      .filter((command) => command.sessionId === sessionId)
      .map(({ method }) => method);

  it("asks the page to attach child targets paused at start, in flat mode", async () => {
    const { page, endpoint } = await setup();
    await page.initialize();
    expect(commandsOf(endpoint, "Target.setAutoAttach")[0]!.params).toEqual({
      autoAttach: true,
      waitForDebuggerOnStart: true,
      flatten: true,
    });
  });

  it("observes an attached iframe, then resumes it", async () => {
    const { page, endpoint } = await setup();
    await page.initialize();
    endpoint.event("Target.attachedToTarget", attached("frame-1"));

    await vi.waitFor(() =>
      expect(commandsOf(endpoint, "Runtime.runIfWaitingForDebugger", "frame-1")).toHaveLength(1),
    );
    // Observation and nested auto-attach come first; resuming is last. No mocks yet: no Fetch.
    expect(methodsOn(endpoint, "frame-1")).toEqual([
      "Network.enable",
      "Runtime.enable",
      "Log.enable",
      "Target.setAutoAttach",
      "Runtime.runIfWaitingForDebugger",
    ]);
  });

  it("only resumes a target that is not an iframe, and nothing that is not waiting", async () => {
    const { endpoint } = await setup();
    endpoint.event("Target.attachedToTarget", attached("worker-1", "worker"));
    endpoint.event("Target.attachedToTarget", attached("frame-2", "iframe", false));

    await vi.waitFor(() =>
      expect(methodsOn(endpoint, "frame-2")).toContain("Target.setAutoAttach"),
    );
    expect(methodsOn(endpoint, "worker-1")).toEqual(["Runtime.runIfWaitingForDebugger"]);
    expect(methodsOn(endpoint, "frame-2")).not.toContain("Runtime.runIfWaitingForDebugger");
  });

  it("resumes the iframe even when setting it up fails", async () => {
    const endpoint = await fakeCdp((command) =>
      command.method === "Network.enable" && command.sessionId === "frame-3"
        ? { error: { message: "Target closed" } }
        : { result: {} },
    );
    cleanups.push(endpoint.close);
    const cdp = await CdpConnection.connect(endpoint.url);
    cleanups.push(() => cdp.close());
    new BrowserPage(cdp, "http://127.0.0.1:12345", tmpdir(), makeEvidence(), {
      app: {},
      run: async () => {},
    });

    endpoint.event("Target.attachedToTarget", attached("frame-3"));
    await vi.waitFor(() =>
      expect(commandsOf(endpoint, "Runtime.runIfWaitingForDebugger", "frame-3")).toHaveLength(1),
    );
  });

  it("routes child console output into the run evidence", async () => {
    const { endpoint, evidence } = await setup();
    endpoint.event(
      "Runtime.consoleAPICalled",
      { type: "error", args: [{ value: "from the frame" }] },
      "frame-1",
    );
    await vi.waitFor(() => expect(evidence.console).toHaveLength(1));
    expect(evidence.console[0]).toMatchObject({ level: "error", text: "from the frame" });
  });

  it("finishes the parent-seen frame document request when the child session ends it", async () => {
    const { page, endpoint } = await setup();
    endpoint.event("Network.requestWillBeSent", {
      requestId: "DOC1",
      request: { url: "http://127.0.0.1:12345/frame.html" },
    });
    endpoint.event("Target.attachedToTarget", attached("frame-1"));
    endpoint.event(
      "Network.requestWillBeSent",
      { requestId: "DOC1", request: { url: "http://127.0.0.1:12345/frame.html" } },
      "frame-1",
    );
    endpoint.event(
      "Network.requestWillBeSent",
      { requestId: "7.2", request: { url: "http://127.0.0.1:12345/frame.css" } },
      "frame-1",
    );
    await delay(50);
    await expect(page.waitForNetworkIdle(100)).rejects.toThrow("frame.html");

    endpoint.event("Network.loadingFinished", { requestId: "DOC1" }, "frame-1");
    await delay(50);
    // The frame's stylesheet is still loading.
    const message = String(
      await page.waitForNetworkIdle(100).catch((error: Error) => error.message),
    );
    expect(message).toContain("frame.css");
    expect(message).not.toContain("frame.html");

    endpoint.event("Network.loadingFinished", { requestId: "7.2" }, "frame-1");
    await page.waitForNetworkIdle(2000);
  });

  it("keeps request ids of different sessions apart", async () => {
    const { page, endpoint } = await setup();
    endpoint.event("Network.requestWillBeSent", {
      requestId: "9.1",
      request: { url: "http://127.0.0.1:12345/page-api" },
    });
    endpoint.event(
      "Network.requestWillBeSent",
      { requestId: "9.1", request: { url: "http://127.0.0.1:12345/frame-api" } },
      "frame-1",
    );
    endpoint.event("Network.loadingFinished", { requestId: "9.1" }, "frame-1");
    await delay(50);
    await expect(page.waitForNetworkIdle(100)).rejects.toThrow(/page-api/);
  });

  it("records a failed frame request against the frame's URL", async () => {
    const { endpoint, evidence } = await setup();
    endpoint.event(
      "Network.requestWillBeSent",
      { requestId: "3.1", request: { url: "http://127.0.0.1:12345/frame-api" } },
      "frame-1",
    );
    endpoint.event(
      "Network.loadingFailed",
      { requestId: "3.1", errorText: "net::ERR_FAILED" },
      "frame-1",
    );
    await vi.waitFor(() => expect(evidence.networkFailures).toHaveLength(1));
    expect(evidence.networkFailures[0]).toMatchObject({
      url: "http://127.0.0.1:12345/frame-api",
      errorText: "net::ERR_FAILED",
    });
  });

  it("clears what a frame left pending when its target detaches", async () => {
    const { page, endpoint } = await setup();
    endpoint.event("Network.requestWillBeSent", {
      requestId: "DOC2",
      request: { url: "http://127.0.0.1:12345/frame.html" },
    });
    endpoint.event("Target.attachedToTarget", attached("frame-1"));
    endpoint.event(
      "Network.requestWillBeSent",
      { requestId: "DOC2", request: { url: "http://127.0.0.1:12345/frame.html" } },
      "frame-1",
    );
    endpoint.event(
      "Network.requestWillBeSent",
      { requestId: "5.5", request: { url: "http://127.0.0.1:12345/slow" } },
      "frame-1",
    );
    await delay(50);
    await expect(page.waitForNetworkIdle(100)).rejects.toThrow("Pending requests");

    endpoint.event("Target.detachedFromTarget", { sessionId: "frame-1" });
    await delay(50);
    await page.waitForNetworkIdle(2000);
  });

  it("enables request mocks on iframes that attach after mockRequests()", async () => {
    const { page, endpoint } = await setup();
    await page.mockRequests([{ url: "/frame.css", body: "p{color:blue}" }]);

    endpoint.event("Target.attachedToTarget", attached("frame-1"));
    await vi.waitFor(() =>
      expect(commandsOf(endpoint, "Runtime.runIfWaitingForDebugger", "frame-1")).toHaveLength(1),
    );
    const methods = methodsOn(endpoint, "frame-1");
    expect(commandsOf(endpoint, "Fetch.enable", "frame-1")[0]!.params).toEqual({
      patterns: [{ urlPattern: "*" }],
    });
    // Mocks are active before the frame runs.
    expect(methods.indexOf("Fetch.enable")).toBeLessThan(
      methods.indexOf("Runtime.runIfWaitingForDebugger"),
    );
  });

  it("enables request mocks added later on iframes already attached, and clears them", async () => {
    const { page, endpoint } = await setup();
    endpoint.event("Target.attachedToTarget", attached("frame-1"));
    await vi.waitFor(() =>
      expect(commandsOf(endpoint, "Runtime.runIfWaitingForDebugger", "frame-1")).toHaveLength(1),
    );
    expect(commandsOf(endpoint, "Fetch.enable", "frame-1")).toHaveLength(0);

    await page.mockRequests([{ url: "/frame.css", body: "p{color:blue}" }]);
    expect(commandsOf(endpoint, "Fetch.enable", "frame-1")).toHaveLength(1);
    expect(commandsOf(endpoint, "Fetch.enable")).toHaveLength(1);

    await page.clearMocks();
    expect(commandsOf(endpoint, "Fetch.disable", "frame-1")).toHaveLength(1);

    // A detached frame is no longer addressed.
    await page.mockRequests([{ url: "/x", body: "" }]);
    endpoint.event("Target.detachedFromTarget", { sessionId: "frame-1" });
    await delay(20);
    await page.clearMocks();
    expect(commandsOf(endpoint, "Fetch.disable", "frame-1")).toHaveLength(1);
  });

  it("answers a request paused inside a frame on the frame's session", async () => {
    const { page, endpoint } = await setup();
    await page.mockRequests([{ url: "/frame.css", body: "p{color:blue}", status: 200 }]);

    endpoint.event(
      "Fetch.requestPaused",
      { requestId: "F1", request: { url: "http://127.0.0.1:12345/frame.css" } },
      "frame-1",
    );
    endpoint.event(
      "Fetch.requestPaused",
      { requestId: "F2", request: { url: "http://127.0.0.1:12345/other" } },
      "frame-1",
    );
    endpoint.event("Fetch.requestPaused", {
      requestId: "P1",
      request: { url: "http://127.0.0.1:12345/other" },
    });

    await vi.waitFor(() => {
      expect(commandsOf(endpoint, "Fetch.fulfillRequest", "frame-1")).toHaveLength(1);
      expect(commandsOf(endpoint, "Fetch.continueRequest", "frame-1")).toHaveLength(1);
      expect(commandsOf(endpoint, "Fetch.continueRequest")).toHaveLength(1);
    });
    expect(commandsOf(endpoint, "Fetch.fulfillRequest", "frame-1")[0]!.params).toMatchObject({
      requestId: "F1",
      responseCode: 200,
    });
    expect(commandsOf(endpoint, "Fetch.continueRequest", "frame-1")[0]!.params).toEqual({
      requestId: "F2",
    });
  });

  it("sends extra headers to iframes, including ones that attach later", async () => {
    const { page, endpoint } = await setup();
    endpoint.event("Target.attachedToTarget", attached("frame-1"));
    await vi.waitFor(() =>
      expect(commandsOf(endpoint, "Runtime.runIfWaitingForDebugger", "frame-1")).toHaveLength(1),
    );
    await page.setExtraHeaders({ locale: "ar" });
    expect(commandsOf(endpoint, "Network.setExtraHTTPHeaders", "frame-1")[0]!.params).toEqual({
      headers: { locale: "ar" },
    });

    endpoint.event("Target.attachedToTarget", attached("frame-2"));
    await vi.waitFor(() =>
      expect(commandsOf(endpoint, "Runtime.runIfWaitingForDebugger", "frame-2")).toHaveLength(1),
    );
    expect(commandsOf(endpoint, "Network.setExtraHTTPHeaders", "frame-2")[0]!.params).toEqual({
      headers: { locale: "ar" },
    });
  });
});
