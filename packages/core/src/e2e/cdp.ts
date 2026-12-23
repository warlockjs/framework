/** Wire shapes verified against the official protocol viewer and its source JSON:
 * https://chromedevtools.github.io/devtools-protocol/
 * https://github.com/ChromeDevTools/devtools-protocol/tree/master/json
 * Only the fields consumed by this harness are modeled here.
 */
type RemoteObject = { value?: unknown; description?: string };
type ExceptionDetails = { text: string; exception?: RemoteObject };
export type CdpMethods = {
  // https://chromedevtools.github.io/devtools-protocol/tot/Runtime/#method-enable
  "Runtime.enable": { params: Record<string, never>; result: Record<string, never> };
  // https://chromedevtools.github.io/devtools-protocol/tot/Runtime/#method-evaluate
  "Runtime.evaluate": {
    params: { expression: string; returnByValue: boolean; awaitPromise: boolean; silent: boolean };
    result: { result: RemoteObject; exceptionDetails?: ExceptionDetails };
  };
  // https://chromedevtools.github.io/devtools-protocol/tot/Runtime/#method-runIfWaitingForDebugger
  "Runtime.runIfWaitingForDebugger": {
    params: Record<string, never>;
    result: Record<string, never>;
  };
  // https://chromedevtools.github.io/devtools-protocol/tot/Target/#method-setAutoAttach
  "Target.setAutoAttach": {
    params: { autoAttach: boolean; waitForDebuggerOnStart: boolean; flatten?: boolean };
    result: Record<string, never>;
  };
  // https://chromedevtools.github.io/devtools-protocol/tot/Page/#method-enable
  "Page.enable": { params: Record<string, never>; result: Record<string, never> };
  // https://chromedevtools.github.io/devtools-protocol/tot/Page/#method-navigate
  "Page.navigate": {
    params: { url: string };
    result: { frameId: string; loaderId?: string; errorText?: string };
  };
  // https://chromedevtools.github.io/devtools-protocol/tot/Page/#method-captureScreenshot
  "Page.captureScreenshot": { params: { format: "png" }; result: { data: string } };
  // https://chromedevtools.github.io/devtools-protocol/tot/Fetch/#method-enable
  "Fetch.enable": {
    params: { patterns: { urlPattern: string }[] };
    result: Record<string, never>;
  };
  // https://chromedevtools.github.io/devtools-protocol/tot/Fetch/#method-disable
  "Fetch.disable": { params: Record<string, never>; result: Record<string, never> };
  // https://chromedevtools.github.io/devtools-protocol/tot/Fetch/#method-continueRequest
  "Fetch.continueRequest": { params: { requestId: string }; result: Record<string, never> };
  // https://chromedevtools.github.io/devtools-protocol/tot/Fetch/#method-failRequest
  "Fetch.failRequest": {
    params: { requestId: string; errorReason: "ConnectionRefused" };
    result: Record<string, never>;
  };
  // https://chromedevtools.github.io/devtools-protocol/tot/Fetch/#method-fulfillRequest
  "Fetch.fulfillRequest": {
    params: {
      requestId: string;
      responseCode: number;
      responseHeaders: { name: string; value: string }[];
      body: string;
    };
    result: Record<string, never>;
  };
  // https://chromedevtools.github.io/devtools-protocol/tot/Network/#method-setExtraHTTPHeaders
  "Network.setExtraHTTPHeaders": {
    params: { headers: Record<string, string> };
    result: Record<string, never>;
  };
  // https://chromedevtools.github.io/devtools-protocol/tot/Emulation/#method-setDeviceMetricsOverride
  "Emulation.setDeviceMetricsOverride": {
    params: { width: number; height: number; deviceScaleFactor: number; mobile: boolean };
    result: Record<string, never>;
  };
  // https://chromedevtools.github.io/devtools-protocol/tot/Input/#method-dispatchMouseEvent
  "Input.dispatchMouseEvent": {
    params: {
      type: "mouseMoved" | "mousePressed" | "mouseReleased";
      x: number;
      y: number;
      button?: "left";
      buttons?: number;
      clickCount?: number;
    };
    result: Record<string, never>;
  };
  // https://chromedevtools.github.io/devtools-protocol/tot/Input/#method-insertText
  "Input.insertText": { params: { text: string }; result: Record<string, never> };
  // https://chromedevtools.github.io/devtools-protocol/tot/Input/#method-dispatchKeyEvent
  "Input.dispatchKeyEvent": {
    params: { type: "keyDown" | "keyUp"; key: string; code: string; windowsVirtualKeyCode: number };
    result: Record<string, never>;
  };
  // https://chromedevtools.github.io/devtools-protocol/tot/Network/#method-enable
  "Network.enable": { params: Record<string, never>; result: Record<string, never> };
  // https://chromedevtools.github.io/devtools-protocol/tot/Log/#method-enable
  "Log.enable": { params: Record<string, never>; result: Record<string, never> };
  // https://chromedevtools.github.io/devtools-protocol/tot/WebAuthn/#method-enable
  "WebAuthn.enable": { params: { enableUI?: boolean }; result: Record<string, never> };
  // https://chromedevtools.github.io/devtools-protocol/tot/WebAuthn/#method-addVirtualAuthenticator
  "WebAuthn.addVirtualAuthenticator": {
    params: {
      options: {
        protocol: "ctap2" | "u2f";
        ctap2Version?: "ctap2_0" | "ctap2_1";
        transport: "usb" | "nfc" | "ble" | "cable" | "internal";
        hasResidentKey?: boolean;
        hasUserVerification?: boolean;
        automaticPresenceSimulation?: boolean;
        isUserVerified?: boolean;
      };
    };
    result: { authenticatorId: string };
  };
  // https://chromedevtools.github.io/devtools-protocol/tot/WebAuthn/#method-getCredentials
  "WebAuthn.getCredentials": {
    params: { authenticatorId: string };
    result: {
      credentials: {
        credentialId: string;
        isResidentCredential: boolean;
        rpId?: string;
        signCount: number;
      }[];
    };
  };
  // https://chromedevtools.github.io/devtools-protocol/tot/WebAuthn/#method-removeVirtualAuthenticator
  "WebAuthn.removeVirtualAuthenticator": {
    params: { authenticatorId: string };
    result: Record<string, never>;
  };
};
export type CdpEvents = {
  // https://chromedevtools.github.io/devtools-protocol/tot/Page/#event-loadEventFired
  "Page.loadEventFired": { timestamp: number };
  // https://chromedevtools.github.io/devtools-protocol/tot/Page/#event-frameNavigated
  "Page.frameNavigated": { frame: { id: string; parentId?: string; loaderId: string } };
  // https://chromedevtools.github.io/devtools-protocol/tot/Page/#event-frameDetached
  "Page.frameDetached": { frameId: string; reason: "remove" | "swap" };
  // https://chromedevtools.github.io/devtools-protocol/tot/Runtime/#event-consoleAPICalled
  "Runtime.consoleAPICalled": { type: string; args: RemoteObject[] };
  // https://chromedevtools.github.io/devtools-protocol/tot/Runtime/#event-exceptionThrown
  "Runtime.exceptionThrown": { exceptionDetails: ExceptionDetails };
  // https://chromedevtools.github.io/devtools-protocol/tot/Log/#event-entryAdded
  "Log.entryAdded": { entry: { level: string; text: string } };
  // https://chromedevtools.github.io/devtools-protocol/tot/Target/#event-attachedToTarget
  "Target.attachedToTarget": {
    sessionId: string;
    targetInfo: { targetId: string; type: string; url: string };
    waitingForDebugger: boolean;
  };
  // https://chromedevtools.github.io/devtools-protocol/tot/Target/#event-detachedFromTarget
  "Target.detachedFromTarget": { sessionId: string };
  // https://chromedevtools.github.io/devtools-protocol/tot/Fetch/#event-requestPaused
  "Fetch.requestPaused": { requestId: string; request: { url: string } };
  // https://chromedevtools.github.io/devtools-protocol/tot/Network/#event-requestWillBeSent
  "Network.requestWillBeSent": {
    requestId: string;
    request: { url: string };
    /** Empty for a worker's own script, whose end only the worker is told about. */
    loaderId?: string;
    frameId?: string;
  };
  // https://chromedevtools.github.io/devtools-protocol/tot/Network/#event-responseReceived
  "Network.responseReceived": { requestId: string; response: { url: string; status: number } };
  // https://chromedevtools.github.io/devtools-protocol/tot/Network/#event-loadingFailed
  "Network.loadingFailed": { requestId: string; errorText: string; canceled?: boolean };
  // https://chromedevtools.github.io/devtools-protocol/tot/Network/#event-loadingFinished
  "Network.loadingFinished": { requestId: string };
};
type Pending = {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

/** A command got no reply within its budget. Retry loops that shrink their budget use this type to tell a timeout apart from a reply that failed. */
export class CdpTimeoutError extends Error {
  constructor(timeoutMs: number, method: string) {
    super(`CDP timeout after ${timeoutMs}ms: ${method}`);
    this.name = "CdpTimeoutError";
  }
}

export class CdpConnection {
  private sequence = 0;
  private pending = new Map<number, Pending>();
  private listeners = new Map<string, Set<(params: unknown, sessionId?: string) => void>>();
  private closed = false;

  private constructor(private socket: WebSocket) {
    socket.addEventListener("message", ({ data }) => {
      try {
        const message = JSON.parse(String(data)) as {
          id?: number;
          method?: string;
          params?: unknown;
          sessionId?: string;
          result?: unknown;
          error?: { message: string };
        };
        if (typeof message.id === "number") {
          const pending = this.pending.get(message.id);
          if (!pending) return;
          clearTimeout(pending.timer);
          this.pending.delete(message.id);
          if (message.error) pending.reject(new Error(`CDP: ${message.error.message}`));
          else pending.resolve(message.result);
        } else if (message.method) {
          for (const listener of this.listeners.get(message.method) ?? [])
            listener(message.params, message.sessionId);
        }
      } catch (error) {
        this.fail(new Error(`Invalid CDP message: ${String(error)}`));
      }
    });
    socket.addEventListener("close", () => this.fail(new Error("CDP connection closed")));
    socket.addEventListener("error", () => this.fail(new Error("CDP WebSocket error")));
  }

  static async connect(url: string, timeoutMs = 10_000): Promise<CdpConnection> {
    // Stable since Node 22.4, present in the minimum supported Node 22.15.
    // https://nodejs.org/download/release/v22.15.0/docs/api/globals.html#websocket
    if (typeof WebSocket !== "function")
      throw new Error(
        "Browser e2e requires Node's global WebSocket (Node >=22.15, without --no-experimental-websocket)",
      );
    const socket = new WebSocket(url);
    const connection = new CdpConnection(socket);
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        socket.removeEventListener("open", opened);
        socket.removeEventListener("error", failed);
        socket.removeEventListener("close", failed);
      };
      const opened = () => {
        cleanup();
        resolve();
      };
      const failed = () => {
        cleanup();
        socket.close();
        reject(new Error(`Cannot connect to owned browser CDP endpoint ${url}`));
      };
      const timer = setTimeout(failed, timeoutMs);
      socket.addEventListener("open", opened, { once: true });
      socket.addEventListener("error", failed, { once: true });
      socket.addEventListener("close", failed, { once: true });
    });
    return connection;
  }

  /** Pass `sessionId` to address a child target attached in flat mode instead of the connection's own target. */
  command<K extends keyof CdpMethods>(
    method: K,
    params: CdpMethods[K]["params"],
    timeoutMs = 10_000,
    sessionId?: string,
  ): Promise<CdpMethods[K]["result"]> {
    if (this.closed) return Promise.reject(new Error(`CDP closed before ${method}`));
    return new Promise<CdpMethods[K]["result"]>((resolve, reject) => {
      const id = ++this.sequence;
      const timer = setTimeout(
        () => {
          this.pending.delete(id);
          reject(new CdpTimeoutError(timeoutMs, method));
        },
        Math.max(1, timeoutMs),
      );
      this.pending.set(id, {
        resolve: (value) => resolve(value as CdpMethods[K]["result"]),
        reject,
        timer,
      });
      try {
        this.socket.send(
          JSON.stringify(
            sessionId === undefined ? { id, method, params } : { id, method, params, sessionId },
          ),
        );
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  /** `sessionId` is set when the event comes from a child target attached with `Target.setAutoAttach` (flat mode), and undefined for the connection's own target. */
  on<K extends keyof CdpEvents>(
    method: K,
    listener: (params: CdpEvents[K], sessionId?: string) => void,
  ): () => void {
    const wrapped = (params: unknown, sessionId?: string) =>
      listener(params as CdpEvents[K], sessionId);
    const listeners = this.listeners.get(method) ?? new Set();
    listeners.add(wrapped);
    this.listeners.set(method, listeners);
    return () => {
      listeners.delete(wrapped);
    };
  }

  private fail(error: Error): void {
    this.closed = true;
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
  }

  close(): void {
    this.fail(new Error("CDP connection closed by harness"));
    this.listeners.clear();
    this.socket.close();
  }
}
