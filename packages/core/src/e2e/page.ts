import { createRequire } from "node:module";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { type CdpEvents, type CdpMethods, CdpConnection, CdpTimeoutError } from "./cdp";
import { pageConnections } from "./page-connection";
import {
  type AccessibilityOptions,
  type AccessibilityEvidence,
  defaultViewports,
  errorMessage,
  matches,
  type E2EEvidence,
  type E2ESpec,
  type MockRequestRule,
  type PayloadEvidence,
  type Viewport,
} from "./types";

type WaitOptions = { selector?: string; text?: string; url?: string; timeoutMs?: number };
type ClickBox = { x: number; y: number; width: number; height: number; reason: string };
type ViewportReport = {
  requestedWidth: number;
  innerWidth: number;
  documentWidth: number;
  bodyWidth: number;
  offenders: {
    tag: string;
    id: string;
    className: string;
    width: number;
    scrollWidth: number;
    right: number;
    left: number;
  }[];
};

/** Runs inside the browser. Two paints plus cross-probe box comparison detect
 * scroll/animation/layout races. The hit test also accepts target descendants.
 */
function clickProbe(selector: string): Promise<ClickBox> {
  return (async () => {
    const empty = (reason: string): ClickBox => ({ x: 0, y: 0, width: 0, height: 0, reason });
    const element = document.querySelector(selector);
    if (!(element instanceof HTMLElement || element instanceof SVGElement))
      return empty("target is missing or is not an HTML/SVG element");
    // "nearest" is a no-op for an element already fully in view, so a target in
    // a sticky header never scrolls the document before the click.
    element.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    if (!element.isConnected || document.querySelector(selector) !== element)
      return empty("target was replaced during layout");
    const box = element.getBoundingClientRect();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const style = getComputedStyle(element);
    let reason = "";
    if (
      box.width <= 0 ||
      box.height <= 0 ||
      style.visibility !== "visible" ||
      style.display === "none" ||
      Number(style.opacity) === 0
    )
      reason = "target is hidden or has an empty box";
    else if (element.matches(":disabled") || element.closest('[inert], [aria-disabled="true"]'))
      reason = "target is disabled or inert";
    else if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight)
      reason = "target center is outside the viewport";
    else {
      const top = document.elementFromPoint(x, y);
      if (!top || !element.contains(top))
        reason = `target is covered by ${top?.tagName ?? "no element"}${top?.id ? "#" + top.id : ""}`;
    }
    return { x, y, width: box.width, height: box.height, reason };
  })();
}

export function boxesStable(first: ClickBox, second: ClickBox): boolean {
  return (
    !first.reason &&
    !second.reason &&
    (["x", "y", "width", "height"] as const).every(
      (key) => Math.abs(first[key] - second[key]) < 0.25,
    )
  );
}

/** Reason to report after a failed probe in a retry loop. A CDP timeout comes from
 * the deadline shrinking under the probe, not from the target, so it must not
 * replace a reason already observed on the target. Any other error is reported.
 */
function probeReason(error: unknown, observed: string | undefined): string {
  if (error instanceof CdpTimeoutError && observed !== undefined) return observed;
  return errorMessage(error);
}

/** Budget for the commands that set up or reach a child target; a target that detaches never replies. */
// fixed: internal budget so a detaching target cannot hold the page back; not a user-facing setting
const CHILD_COMMAND_TIMEOUT_MS = 5_000;
/** Pause new child targets (sandboxed or cross-site iframes run in their own process) until they are observed. */
const AUTO_ATTACH = { autoAttach: true, waitForDebuggerOnStart: true, flatten: true } as const;

/**
 * A navigation request's id is its loader id, unique across the browser, so the page session and the frame's
 * own session report the same one. Other request ids are per-process counters (`1234.5`) that can repeat across sessions.
 */
function isNavigationId(requestId: string): boolean {
  return !/^\d+\.\d+$/.test(requestId);
}

/** Request ids are only unique within one session, so a child session's ids carry its session id. */
function requestKey(requestId: string, sessionId?: string): string {
  return sessionId === undefined ? requestId : `${sessionId}:${requestId}`;
}

export class BrowserPage {
  private viewport: Viewport = { ...defaultViewports[0]! };
  private loads = 0;
  private pendingRequests = new Map<string, string>();
  private requestUrls = new Map<string, string>();
  /** The frame and document (loader) that issued each request. */
  private requestIssuers = new Map<string, { loaderId?: string; frameId?: string }>();
  private lastNetworkActivity = Date.now();
  private mockRules: MockRequestRule[] = [];
  private mockListening = false;
  private mocking = false;
  private extraHeaders: Record<string, string> | undefined;
  /** Out-of-process iframes (sandboxed or cross-site) attached as child CDP sessions. */
  private frameSessions = new Set<string>();
  /** Request ids each child session reported, to settle the parent's matching navigation request on detach. */
  private sessionRequests = new Map<string, Set<string>>();

  constructor(
    private cdp: CdpConnection,
    private origin: string,
    private outputDirectory: string,
    private evidence: E2EEvidence,
    private spec: E2ESpec,
  ) {
    pageConnections.set(this, cdp);
    cdp.on("Page.loadEventFired", (_params, sessionId) => {
      if (sessionId === undefined) this.loads++;
    });
    cdp.on("Runtime.consoleAPICalled", ({ type, args }) =>
      evidence.console.push({
        at: new Date().toISOString(),
        level: type === "assert" ? "error" : type,
        text: args.map((arg) => String(arg.value ?? arg.description ?? "")).join(" "),
      }),
    );
    cdp.on("Runtime.exceptionThrown", ({ exceptionDetails }) =>
      evidence.console.push({
        at: new Date().toISOString(),
        level: "error",
        text: exceptionDetails.exception?.description ?? exceptionDetails.text,
      }),
    );
    cdp.on("Log.entryAdded", ({ entry }) =>
      evidence.console.push({ at: new Date().toISOString(), level: entry.level, text: entry.text }),
    );
    cdp.on("Page.frameNavigated", ({ frame }, sessionId) => {
      if (sessionId === undefined && frame.parentId === undefined)
        this.dropLeftBehind((issuer) => issuer.loaderId !== frame.loaderId);
    });
    cdp.on("Page.frameDetached", ({ frameId, reason }) => {
      // A frame moving to its own process ("swap") keeps its requests.
      if (reason === "remove") this.dropLeftBehind((issuer) => issuer.frameId === frameId);
    });
    cdp.on("Network.requestWillBeSent", (params, sessionId) => {
      const { requestId, request, loaderId, frameId } = params;
      if (sessionId !== undefined) this.sessionRequests.get(sessionId)?.add(requestId);
      const key = requestKey(requestId, sessionId);
      // A worker's script has no loader, and the page is never told it finished.
      if (loaderId !== "") this.pendingRequests.set(key, request.url);
      this.requestIssuers.set(key, { loaderId, frameId });
      this.requestUrls.set(key, request.url);
      this.lastNetworkActivity = Date.now();
    });
    cdp.on("Network.responseReceived", ({ requestId, response }, sessionId) => {
      this.requestUrls.set(requestKey(requestId, sessionId), response.url);
      if (response.status >= 400)
        evidence.networkFailures.push({
          at: new Date().toISOString(),
          url: response.url,
          status: response.status,
        });
    });
    cdp.on("Network.loadingFailed", ({ requestId, errorText, canceled }, sessionId) => {
      evidence.networkFailures.push({
        at: new Date().toISOString(),
        url:
          this.requestUrls.get(requestKey(requestId, sessionId)) ?? `unknown request ${requestId}`,
        errorText,
        canceled,
      });
      this.completeRequest(requestId, sessionId);
    });
    cdp.on("Network.loadingFinished", ({ requestId }, sessionId) =>
      this.completeRequest(requestId, sessionId),
    );
    cdp.on("Target.attachedToTarget", (params) => {
      void this.attachTarget(params);
    });
    cdp.on("Target.detachedFromTarget", ({ sessionId }) => this.detachTarget(sessionId));
  }

  private completeRequest(requestId: string, sessionId?: string): void {
    const key = requestKey(requestId, sessionId);
    this.pendingRequests.delete(key);
    this.requestUrls.delete(key);
    this.requestIssuers.delete(key);
    // The parent session sees a frame document's request start, but the frame's own session reports its end, under the same id.
    if (sessionId !== undefined && isNavigationId(requestId)) {
      this.pendingRequests.delete(requestId);
      this.requestUrls.delete(requestId);
    }
    this.lastNetworkActivity = Date.now();
  }

  /**
   * The browser reports no end for a request still in flight when the page moves
   * to another document, nor for some requests of a removed frame, so stop
   * waiting for the requests of a document or frame that is gone.
   */
  private dropLeftBehind(
    isGone: (issuer: { loaderId?: string; frameId?: string }) => boolean,
  ): void {
    for (const [key, issuer] of this.requestIssuers) {
      if (!isGone(issuer)) continue;
      if (this.pendingRequests.delete(key)) this.lastNetworkActivity = Date.now();
      this.requestIssuers.delete(key);
    }
  }

  /**
   * A child target paused at start (`waitForDebuggerOnStart`). An iframe gets the
   * same observation as the page (network, console) and the active request mocks
   * before it runs; any other target (a worker, say) is only resumed.
   * Resuming always happens, so a failed setup never leaves a target frozen.
   */
  private async attachTarget({
    sessionId,
    targetInfo,
    waitingForDebugger,
  }: CdpEvents["Target.attachedToTarget"]): Promise<void> {
    const send = <K extends keyof CdpMethods>(method: K, params: CdpMethods[K]["params"]) =>
      this.cdp.command(method, params, CHILD_COMMAND_TIMEOUT_MS, sessionId);
    try {
      if (targetInfo.type === "iframe") {
        this.frameSessions.add(sessionId);
        this.sessionRequests.set(sessionId, new Set());
        await send("Network.enable", {});
        await send("Runtime.enable", {});
        await send("Log.enable", {});
        if (this.extraHeaders)
          await send("Network.setExtraHTTPHeaders", { headers: this.extraHeaders });
        if (this.mocking) await send("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
        // Frames nested in this frame attach to its session, not to the page's.
        await send("Target.setAutoAttach", AUTO_ATTACH);
      }
    } catch {
      // The target went away while it was being set up.
    } finally {
      if (waitingForDebugger) await send("Runtime.runIfWaitingForDebugger", {}).catch(() => {});
    }
  }

  private detachTarget(sessionId: string): void {
    this.frameSessions.delete(sessionId);
    for (const requestId of this.sessionRequests.get(sessionId) ?? [])
      if (isNavigationId(requestId)) {
        this.pendingRequests.delete(requestId);
        this.requestUrls.delete(requestId);
      }
    this.sessionRequests.delete(sessionId);
    for (const key of [...this.pendingRequests.keys()])
      if (key.startsWith(`${sessionId}:`)) {
        this.pendingRequests.delete(key);
        this.requestUrls.delete(key);
      }
    this.lastNetworkActivity = Date.now();
  }

  /** Runs a command on every attached iframe session, ignoring one that already went away. */
  private async eachFrame<K extends keyof CdpMethods>(
    method: K,
    params: CdpMethods[K]["params"],
  ): Promise<void> {
    await Promise.all(
      [...this.frameSessions].map((sessionId) =>
        this.cdp.command(method, params, CHILD_COMMAND_TIMEOUT_MS, sessionId).catch(() => {}),
      ),
    );
  }

  async initialize(): Promise<void> {
    await this.cdp.command("Page.enable", {});
    await this.cdp.command("Runtime.enable", {});
    await this.cdp.command("Network.enable", {});
    await this.cdp.command("Log.enable", {});
    await this.cdp.command("Target.setAutoAttach", AUTO_ATTACH);
    await this.setViewport(this.spec.viewports?.[0] ?? defaultViewports[0]!);
  }

  async step<T>(name: string, action: () => Promise<T>): Promise<T> {
    const start = performance.now();
    const entry = {
      name,
      startedAt: new Date().toISOString(),
      durationMs: 0,
      status: "passed" as "passed" | "failed",
      error: undefined as string | undefined,
    };
    this.evidence.steps.push(entry);
    try {
      return await action();
    } catch (error) {
      entry.status = "failed";
      entry.error = errorMessage(error);
      throw error;
    } finally {
      entry.durationMs = Math.round(performance.now() - start);
    }
  }

  async evaluate<T = unknown>(expression: string, timeoutMs = 10_000): Promise<T> {
    const response = await this.cdp.command(
      "Runtime.evaluate",
      { expression, returnByValue: true, awaitPromise: true, silent: true },
      timeoutMs,
    );
    if (response.exceptionDetails)
      throw new Error(
        `Browser evaluation failed: ${response.exceptionDetails.exception?.description ?? response.exceptionDetails.text}`,
      );
    return response.result.value as T;
  }

  private async poll(
    description: string,
    check: (remainingMs: number) => Promise<boolean>,
    timeoutMs: number,
  ): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    let reason: string | undefined;
    while (Date.now() < deadline) {
      try {
        if (await check(Math.max(1, deadline - Date.now()))) return;
      } catch (error) {
        reason = probeReason(error, reason);
      }
      await delay(Math.min(50, Math.max(0, deadline - Date.now())));
    }
    throw new Error(
      `${description} timed out after ${timeoutMs}ms: ${reason ?? "condition stayed false"}`,
    );
  }

  async goto(path: string, timeoutMs = 10_000): Promise<void> {
    await this.step(`goto ${path}`, async () => {
      const url = new URL(path, this.origin).href;
      const before = this.loads;
      const navigation = await this.cdp.command("Page.navigate", { url }, timeoutMs);
      if (navigation.errorText) throw new Error(`Navigation failed: ${navigation.errorText}`);
      await this.poll(
        `Navigation to ${url}`,
        (remaining) =>
          this.evaluate<boolean>(
            `document.readyState === 'complete' && ${navigation.loaderId ? this.loads > before : "true"}`,
            remaining,
          ),
        timeoutMs,
      );
    });
  }

  async waitFor(options: WaitOptions): Promise<void> {
    if (options.selector === undefined && options.text === undefined && options.url === undefined)
      throw new Error("waitFor requires a selector, text, or URL");
    await this.step(`waitFor ${JSON.stringify(options)}`, () =>
      this.poll(
        "waitFor " + JSON.stringify(options),
        (remaining) =>
          this.evaluate<boolean>(
            `(() => {
      const options = ${JSON.stringify(options)};
      if (options.url !== undefined && location.href !== new URL(options.url, ${JSON.stringify(this.origin)}).href) return false;
      const hasText = (element) => options.text === undefined || (element.innerText ?? element.textContent ?? '').includes(options.text);
      if (!options.selector) return !!document.body && hasText(document.body);
      // Any visible match may hold the text, not only the first one.
      return [...document.querySelectorAll(options.selector)].some((element) => {
        const box = element.getBoundingClientRect();
        const css = getComputedStyle(element);
        return !!box.width && !!box.height && css.visibility === 'visible' && hasText(element);
      });
    })()`,
            remaining,
          ),
        options.timeoutMs ?? 10_000,
      ),
    );
  }

  /** Arms the document/URL comparison BEFORE invoking the navigation action,
   * covering full loads, reloads, hash changes and client-side routing.
   */
  async waitForNavigation(
    action: () => Promise<unknown>,
    options: { url?: string; timeoutMs?: number } = {},
  ): Promise<void> {
    await this.step("waitForNavigation", async () => {
      const before = await this.evaluate<{ href: string; timeOrigin: number }>(
        "({href:location.href,timeOrigin:performance.timeOrigin})",
      );
      await action();
      await this.poll(
        "Navigation",
        (remaining) =>
          this.evaluate<boolean>(
            `document.readyState === 'complete' && (location.href !== ${JSON.stringify(before.href)} || performance.timeOrigin !== ${before.timeOrigin}) && ${options.url ? `location.href === ${JSON.stringify(new URL(options.url, this.origin).href)}` : "true"}`,
            remaining,
          ),
        options.timeoutMs ?? 10_000,
      );
    });
  }

  async click(selector: string, timeoutMs = 10_000): Promise<void> {
    await this.step(`click ${selector}`, async () => {
      const deadline = Date.now() + timeoutMs;
      let previous: ClickBox | undefined;
      let reason: string | undefined;
      while (Date.now() < deadline) {
        const remaining = () => Math.max(1, deadline - Date.now());
        let box: ClickBox;
        try {
          box = await this.evaluate<ClickBox>(
            `(${clickProbe.toString()})(${JSON.stringify(selector)})`,
            remaining(),
          );
        } catch (error) {
          reason = probeReason(error, reason);
          previous = undefined;
          await delay(25);
          continue;
        }
        reason = box.reason || "target box is moving";
        if (previous && boxesStable(previous, box)) {
          // Hover can move menus and overlays. Re-measure and hit-test after it.
          let hovered: ClickBox;
          try {
            await this.cdp.command(
              "Input.dispatchMouseEvent",
              { type: "mouseMoved", x: box.x, y: box.y },
              remaining(),
            );
            hovered = await this.evaluate<ClickBox>(
              `(${clickProbe.toString()})(${JSON.stringify(selector)})`,
              remaining(),
            );
          } catch (error) {
            reason = probeReason(error, reason);
            previous = undefined;
            await delay(Math.min(25, remaining()));
            continue;
          }
          if (Date.now() < deadline && boxesStable(box, hovered)) {
            await this.cdp.command(
              "Input.dispatchMouseEvent",
              {
                type: "mousePressed",
                x: hovered.x,
                y: hovered.y,
                button: "left",
                buttons: 1,
                clickCount: 1,
              },
              remaining(),
            );
            await this.cdp.command(
              "Input.dispatchMouseEvent",
              {
                type: "mouseReleased",
                x: hovered.x,
                y: hovered.y,
                button: "left",
                buttons: 0,
                clickCount: 1,
              },
              remaining(),
            );
            return;
          }
          reason = hovered.reason || "hover changed the target box";
          previous = undefined;
        } else previous = box;
        await delay(Math.min(50, remaining()));
      }
      throw new Error(
        `Cannot click ${JSON.stringify(selector)} within ${timeoutMs}ms: ${reason ?? "layout has not settled"}`,
      );
    });
  }

  async fill(selector: string, value: string): Promise<void> {
    await this.step(`fill ${selector}`, async () => {
      await this.click(selector);
      // The native value setter works with controlled inputs; input/change are
      // emitted after clearing. CDP insertText then performs actual text input.
      await this.evaluate(`(() => {
        const element=document.querySelector(${JSON.stringify(selector)});
        if (element !== document.activeElement) throw new Error('Fill target lost focus');
        if ((element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) && !element.readOnly && !element.disabled) {
          const prototype=element instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
          const setter=Object.getOwnPropertyDescriptor(prototype,'value')?.set;
          if (!setter) throw new Error('Fill target has no native value setter');
          setter.call(element,'');
        } else if (element instanceof HTMLElement && element.isContentEditable) element.textContent='';
        else throw new Error('Fill target must be an editable input, textarea or contenteditable');
        element.dispatchEvent(new Event('input',{bubbles:true}));
      })()`);
      await this.evaluate(
        `document.activeElement === document.querySelector(${JSON.stringify(selector)}) || (() => { throw new Error("Fill target lost focus after input"); })()`,
      );
      if (value) await this.cdp.command("Input.insertText", { text: value });
      await this.evaluate(
        "document.activeElement?.dispatchEvent(new Event('change',{bubbles:true}))",
      );
    });
  }

  /** Appends Unicode text through the browser's text-input path. */
  async type(selector: string, text: string): Promise<void> {
    await this.step(`type ${selector}`, async () => {
      await this.click(selector);
      const needsEndKey = await this.evaluate<boolean>(
        `(() => { const element=document.querySelector(${JSON.stringify(selector)}); if (element !== document.activeElement || !((element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) && !element.readOnly && !element.disabled || element instanceof HTMLElement && element.isContentEditable)) throw new Error('Type target is not focused and editable'); if(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) { if (typeof element.selectionStart !== "number") return true; element.setSelectionRange(element.value.length,element.value.length); } else { const range=document.createRange(); range.selectNodeContents(element); range.collapse(false); const selection=getSelection(); selection?.removeAllRanges(); selection?.addRange(range); } return false; })()`,
      );
      // Email/number inputs do not expose selectionRange; use their native
      // keyboard editing path instead of throwing on setSelectionRange.
      if (needsEndKey) {
        await this.cdp.command("Input.dispatchKeyEvent", {
          type: "keyDown",
          key: "End",
          code: "End",
          windowsVirtualKeyCode: 35,
        });
        await this.cdp.command("Input.dispatchKeyEvent", {
          type: "keyUp",
          key: "End",
          code: "End",
          windowsVirtualKeyCode: 35,
        });
      }
      await this.cdp.command("Input.insertText", { text });
    });
  }

  async setViewport(viewport: Viewport): Promise<void> {
    if (
      !/^[a-z0-9_-]+$/i.test(viewport.name) ||
      !Number.isInteger(viewport.width) ||
      !Number.isInteger(viewport.height) ||
      viewport.width <= 0 ||
      viewport.height <= 0
    )
      throw new Error("Viewport requires a safe name and positive integer width/height");
    await this.step(`viewport ${viewport.name} ${viewport.width}x${viewport.height}`, async () => {
      await this.cdp.command("Emulation.setDeviceMetricsOverride", {
        width: viewport.width,
        height: viewport.height,
        deviceScaleFactor: 1,
        mobile: viewport.mobile ?? false,
      });
      this.viewport = { ...viewport };
      await this.evaluate(
        "new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))",
      );
      // A document without a viewport meta tag lays out at 980px in mobile
      // emulation, which silently screenshots and asserts the wrong layout, so
      // the switch fails loudly instead of continuing.
      if (viewport.mobile) {
        const layoutWidth = await this.evaluate<number>("document.documentElement.clientWidth");
        if (layoutWidth > viewport.width)
          throw new Error(
            `Viewport ${viewport.name} requested ${viewport.width}px but the document reports a ${layoutWidth}px layout width after switching emulation. ` +
              "A document without a viewport meta tag (a JSON response or about:blank, say) lays out wider than a phone: add the tag to the page.",
          );
      }
    });
  }

  /** Inject the installed axe distribution through Runtime.evaluate on every scan.
   * API: https://github.com/dequelabs/axe-core/blob/develop/doc/API.md#api-name-axerun
   * No CDN, DOM script element, or application dependency is required.
   */
  /**
   * Measures the inline payload of the document the page currently shows and
   * records it under `evidence.payloads`. Measure after a full load: a client
   * navigation replaces the data it reads. Pass `limit` to mark an overage.
   */
  async measurePayload(options: { limit?: number } = {}): Promise<PayloadEvidence> {
    return this.step(`measurePayload ${this.viewport.name}`, async () => {
      const measured = await this.evaluate<Pick<PayloadEvidence, "url" | "data" | "routes">>(
        `(() => {
          const bytes = (id) => {
            const node = document.getElementById(id);
            return node === null ? 0 : new TextEncoder().encode(node.textContent || "").length;
          };
          return { url: location.href, data: bytes("__WARLOCK_DATA__"), routes: bytes("__WARLOCK_NAMED_API_ROUTES__") };
        })()`,
        10_000,
      );
      const total = measured.data + measured.routes;
      const report: PayloadEvidence = {
        at: new Date().toISOString(),
        viewport: { ...this.viewport },
        ...measured,
        total,
        ...(options.limit === undefined
          ? {}
          : { limit: options.limit, overBudget: total > options.limit }),
      };
      (this.evidence.payloads ??= []).push(report);
      return report;
    });
  }

  async assertAccessible(options: AccessibilityOptions = {}): Promise<AccessibilityEvidence> {
    return this.step(`assertAccessible ${this.viewport.name}`, async () => {
      const source = await readFile(
        createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
        "utf8",
      );
      const timeout = options.timeoutMs ?? 30_000;
      await this.evaluate(source, timeout);
      const result = await this.evaluate<
        Pick<AccessibilityEvidence, "url" | "violations" | "incomplete">
      >(
        `(async () => {
        const selector = ${JSON.stringify(options.selector ?? null)};
        const context = selector === null ? document : document.querySelector(selector);
        if (!context) throw new Error('Accessibility scan selector did not match: ' + selector);
        const results = await axe.run(context, ${JSON.stringify(options.tags ? { runOnly: { type: "tag", values: options.tags } } : {})});
        const summarize = entries => entries.map(({id, impact, help, helpUrl, nodes}) => ({
          id, impact, help, helpUrl, nodes: nodes.map(({target, failureSummary}) => ({target, failureSummary}))
        }));
        return {url: location.href, violations: summarize(results.violations), incomplete: summarize(results.incomplete)};
      })()`,
        timeout,
      );
      for (const violation of result.violations) {
        for (const node of violation.nodes) {
          node.allowed =
            options.allow?.some(
              (rule) =>
                rule.id === violation.id &&
                (rule.selector === undefined ||
                  (node.target.length === 1 && node.target[0] === rule.selector)),
            ) ?? false;
        }
      }
      const report = { at: new Date().toISOString(), viewport: { ...this.viewport }, ...result };
      (this.evidence.accessibility ??= []).push(report);
      const failures = report.violations.flatMap((violation) =>
        violation.nodes
          .filter((node) => !node.allowed)
          .map((node) => `${violation.id}: ${JSON.stringify(node.target)} — ${violation.help}`),
      );
      if (failures.length) throw new Error(`Accessibility violations:\n${failures.join("\n")}`);
      return report;
    });
  }

  async assertViewport(): Promise<ViewportReport> {
    return this.step(`assertViewport ${this.viewport.name}`, async () => {
      const report = await this.evaluate<ViewportReport>(`({
        requestedWidth:${this.viewport.width},innerWidth,documentWidth:document.documentElement.scrollWidth,bodyWidth:document.body?.scrollWidth ?? 0,
        offenders:[...document.querySelectorAll('*')].map(element=>{const box=element.getBoundingClientRect();return {tag:element.tagName,id:element.id,className:element.getAttribute('class')??'',width:box.width,scrollWidth:element.scrollWidth,right:box.right,left:box.left}})
          .filter(element=>element.right>${this.viewport.width} || element.left<0 || element.width>${this.viewport.width} || element.scrollWidth>${this.viewport.width})
          .sort((a,b)=>Math.max(b.width,b.scrollWidth,b.right)-Math.max(a.width,a.scrollWidth,a.right)).slice(0,10)
      })`);
      if (
        report.innerWidth !== report.requestedWidth ||
        report.documentWidth > report.requestedWidth ||
        report.bodyWidth > report.requestedWidth
      )
        throw new Error(
          `Horizontal overflow or expanded viewport at ${this.viewport.name}: ${JSON.stringify(report)}`,
        );
      return report;
    });
  }

  async screenshot(name: string): Promise<string> {
    if (!/^[a-z0-9_-]+$/i.test(name))
      throw new Error("Screenshot names must contain only letters, digits, '_' or '-'");
    return this.step(`screenshot ${name}`, async () => {
      const file = `${String(this.evidence.screenshots.length + 1).padStart(3, "0")}-${name}-${this.viewport.name}.png`;
      const { data } = await this.cdp.command("Page.captureScreenshot", { format: "png" });
      await writeFile(join(this.outputDirectory, file), Buffer.from(data, "base64"));
      this.evidence.screenshots.push({ name, file, viewport: { ...this.viewport } });
      return join(this.outputDirectory, file);
    });
  }

  async captureViewports(
    name: string,
    viewports = this.spec.viewports ?? defaultViewports,
  ): Promise<void> {
    const failures: unknown[] = [];
    const original = this.viewport;
    for (const viewport of viewports) {
      try {
        await this.setViewport(viewport);
        try {
          await this.assertViewport();
        } finally {
          await this.screenshot(name);
        }
      } catch (error) {
        failures.push(error);
      }
    }
    try {
      await this.setViewport(original);
    } catch (error) {
      failures.push(error);
    }
    if (failures.length) throw new AggregateError(failures, failures.map(errorMessage).join("; "));
  }

  async waitForNetworkIdle(timeoutMs = 10_000): Promise<void> {
    await this.step("waitForNetworkIdle", () =>
      this.poll(
        "Network idle",
        async () => {
          const pending = [...this.pendingRequests.values()].filter(
            (url) => !this.spec.allowPendingRequests?.some((pattern) => matches(pattern, url)),
          );
          if (pending.length) throw new Error(`Pending requests: ${pending.join(", ")}`);
          return Date.now() - this.lastNetworkActivity >= 300;
        },
        timeoutMs,
      ),
    );
  }

  /**
   * Answer matching requests with a fixed response, or fail them as if the
   * server were unreachable, until `clearMocks()`. Rules replace the ones set
   * before; the first matching rule wins and other requests reach the network.
   * A mocked failure or an error status still counts as a failed request in
   * the run's evidence, so list it under `allowNetworkFailures`.
   */
  async mockRequests(rules: readonly MockRequestRule[]): Promise<void> {
    await this.step(`mockRequests ${rules.length}`, async () => {
      this.mockRules = [...rules];

      if (!this.mockListening) {
        this.mockListening = true;
        this.cdp.on("Fetch.requestPaused", ({ requestId, request }, sessionId) => {
          void this.answerPaused(requestId, request.url, sessionId);
        });
      }

      this.mocking = true;
      const patterns = [{ urlPattern: "*" }];
      await this.cdp.command("Fetch.enable", { patterns });
      await this.eachFrame("Fetch.enable", { patterns });
    });
  }

  /** Stop answering requests set by `mockRequests()`. */
  async clearMocks(): Promise<void> {
    await this.step("clearMocks", async () => {
      this.mockRules = [];
      this.mocking = false;
      await this.cdp.command("Fetch.disable", {});
      await this.eachFrame("Fetch.disable", {});
    });
  }

  /** Send these headers with every request of the page (an empty object clears them). */
  async setExtraHeaders(headers: Record<string, string>): Promise<void> {
    await this.step(`setExtraHeaders ${Object.keys(headers).join(",")}`, async () => {
      this.extraHeaders = headers;
      await this.cdp.command("Network.setExtraHTTPHeaders", { headers });
      await this.eachFrame("Network.setExtraHTTPHeaders", { headers });
    });
  }

  private async answerPaused(requestId: string, url: string, sessionId?: string): Promise<void> {
    const rule = this.mockRules.find((candidate) => matches(candidate.url, url));

    try {
      if (!rule) {
        await this.cdp.command("Fetch.continueRequest", { requestId }, undefined, sessionId);
      } else if (rule.fail) {
        await this.cdp.command(
          "Fetch.failRequest",
          { requestId, errorReason: "ConnectionRefused" },
          undefined,
          sessionId,
        );
      } else {
        const text =
          typeof rule.body === "string"
            ? rule.body
            : rule.body === undefined
              ? ""
              : JSON.stringify(rule.body);
        const headers = {
          ...(typeof rule.body === "string" || rule.body === undefined
            ? {}
            : { "content-type": "application/json" }),
          ...rule.headers,
        };

        await this.cdp.command(
          "Fetch.fulfillRequest",
          {
            requestId,
            responseCode: rule.status ?? 200,
            responseHeaders: Object.entries(headers).map(([name, value]) => ({ name, value })),
            body: Buffer.from(text).toString("base64"),
          },
          undefined,
          sessionId,
        );
      }
    } catch {
      // The page navigated away or closed: the paused request no longer exists.
    }
  }

  assertHealthy(): void {
    for (const entry of this.evidence.console)
      if (entry.level === "error")
        entry.allowed =
          this.spec.allowConsoleErrors?.some((pattern) => matches(pattern, entry.text)) ?? false;
    for (const entry of this.evidence.networkFailures)
      entry.allowed =
        this.spec.allowNetworkFailures?.some(
          (rule) =>
            matches(rule.url, entry.url) &&
            (rule.status === undefined || rule.status === entry.status) &&
            (rule.errorText === undefined || matches(rule.errorText, entry.errorText ?? "")),
        ) ?? false;
    const consoleErrors = this.evidence.console.filter(
      (entry) => entry.level === "error" && !entry.allowed,
    );
    const networkErrors = this.evidence.networkFailures.filter((entry) => !entry.allowed);
    if (consoleErrors.length || networkErrors.length)
      throw new Error(
        `Browser health failed: ${consoleErrors.length} console errors, ${networkErrors.length} failed HTTP/network requests\n${JSON.stringify({ console: consoleErrors, network: networkErrors })}`,
      );
  }
}
