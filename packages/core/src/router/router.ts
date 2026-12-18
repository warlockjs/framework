import config from "@mongez/config";
import type { FastifyHttpProxyOptions } from "@fastify/http-proxy";
import { WarlockError } from "../errors/warlock-error";
import type { FastifyStaticOptions } from "@fastify/static";
import { type GenericObject, ltrim, merge, toCamelCase, trim } from "@mongez/reinforcements";
import { isEmpty } from "@mongez/supportive-is";
import { log } from "@warlock.js/logger";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { Readable } from "node:stream";
import { container } from "../container";
import { registerLazyStatic } from "../http/lazy-static";
import { buildCorsOptions } from "../http/build-cors-options";
import { Request } from "../http/request";
import {
  createRequestLogExclusionCheck,
  isRequestLogEnabled,
  trackRequestLog,
} from "../http/request-log";
import { buildRequestLogSnapshot } from "../http/request-log-snapshot";
import { Response, type SendFileOptions } from "../http/response";
import { type FastifyInstance } from "../http/server";
import { buildTracingContext, dispatchPhase, isTracingEnabled } from "../http/tracing";
import { describeRouteForLog } from "./describe-route-for-log";
import { logRequestLifecycle, type RequestLogPorts } from "./log-request-lifecycle";
import {
  forgetPositionalHandlerSuspects,
  inspectHandlerSignature,
  reportPositionalHandlerSuspects,
} from "./positional-handler-diagnostics";
import { isRequiredGuardRoute, reportUnguardedMutatingRoutes } from "./unguarded-route-diagnostics";
import { config as configAccessor } from "../config/config-getter";
import { buildSerializerSchemas } from "../openapi/serializer-schemas";
import { normalizeRoutePath } from "./normalize-route-path";
import { RouteBuilder } from "./route-builder";
import { resolveRouteRateLimit, resolveStaticRateLimit } from "./resolve-route-rate-limit";
import { RouteNameTakenError } from "./route-name-taken-error";
import { DEV_DISPATCH_METHODS, buildNotFoundBody, createDevRateLimiter } from "./dev-dispatch";
import {
  DEV_BODY_LIMIT_CEILING,
  createDevBodyLimitHook,
  describeUnsupportedServerOptions,
} from "./dev-body-limit";
import { rawBodyPreParsing } from "../http/raw-body";
import { RouteRegistry } from "./route-registry";
import { REFUSAL_STATUS, requestAcceptsHtml, setRefusalDispatcher } from "../http/refusal-dispatch";
import { routeNameMethodSuffix } from "./route-name-method-suffix";
import type {
  GroupedRoutesOptions,
  HttpContext,
  NamedApiRoute,
  NamedApiRoutesOptions,
  RequestHandler,
  RequestHandlerType,
  RequestHandlerValidation,
  ResourceMethod,
  Route,
  RouteOptions,
  RouteResource,
  RouterGroupCallback,
  RouterStacks,
  StaticMountOptions,
} from "./types";

/**
 * A Fastify lifecycle hook as it may be declared in a route's `serverOptions`.
 * Fastify accepts a single hook or an array in either position.
 */
type RouteLifecycleHook = (
  request: FastifyRequest,
  reply: FastifyReply,
) => unknown | Promise<unknown>;

/**
 * The pre-handler phases the dev server forwards from a route's `serverOptions`.
 *
 * These are the admission-control phases and they share the `(request, reply)`
 * signature. `preParsing` and `bodyLimit` are emulated separately by
 * `createDevBodyLimitHook`: `preParsing` must return the payload stream, and
 * the body limit is enforced while the stream is counted.
 */
const FORWARDED_ROUTE_PHASES = ["onRequest", "preValidation", "preHandler"] as const;

type ForwardedRoutePhase = (typeof FORWARDED_ROUTE_PHASES)[number];

/**
 * The route the dev dispatcher matched, stashed on the request so the hooks and
 * the wildcard handler all act on one match rather than each matching again.
 */
type DevMatchedRoute = { route: Route; params: Record<string, string> };

type DevDispatchRequest = FastifyRequest & {
  matchedDevRoute?: DevMatchedRoute;
};

function toHookList(
  hook: RouteLifecycleHook | RouteLifecycleHook[] | undefined,
): RouteLifecycleHook[] {
  if (!hook) {
    return [];
  }

  return Array.isArray(hook) ? hook : [hook];
}

/**
 * Run a matched route's hooks for one phase.
 *
 * Returning the reply is how an async Fastify hook signals that it has answered
 * the request; the chain must stop there, so the value is propagated rather
 * than discarded.
 */
async function runRouteHooks(
  route: Route,
  phase: ForwardedRoutePhase,
  request: FastifyRequest,
  reply: FastifyReply,
) {
  const hooks = toHookList(
    route.serverOptions?.[phase] as RouteLifecycleHook | RouteLifecycleHook[] | undefined,
  );

  for (const hook of hooks) {
    const outcome = await hook(request, reply);

    if (outcome === reply) {
      return reply;
    }
  }

  return undefined;
}

/**
 * What a route's async handler hands back to Fastify. Once the reply is out
 * (`response.success()`, `response.send()`, a redirect, ...) nothing is
 * returned: Fastify sends a returned value, and a second send on a finished
 * reply makes it build and log an already-sent error on every request. Until
 * the reply is out (a handler that only returned a value), the value is sent
 * as before.
 */
function answeredReturn<T>(reply: FastifyReply, value: T): T | undefined {
  return reply.sent ? undefined : value;
}

/** Class name of a controller instance or class; `null` for a plain object literal. */
function controllerClassName(controller: GenericObject): string | null {
  const name = typeof controller === "function" ? controller.name : controller.constructor?.name;

  return name && name !== "Object" && name !== "Function" ? name : null;
}

/**
 * Bound functions do not inherit static properties, so the handler metadata that
 * documentation and typings read (`responseSchema`) is copied onto the bound copy.
 */
function copyResponseSchema(source: unknown, target: RequestHandler): void {
  const responseSchema = (source as RequestHandler | undefined)?.responseSchema;

  if (responseSchema) {
    target.responseSchema = responseSchema;
  }
}

/**
 * Bind a restful resource method to its resource, keeping its `responseSchema`.
 */
function bindResourceHandler(
  resource: RouteResource,
  method: ResourceMethod | "bulkDelete",
): RequestHandler {
  const source = resource[method];
  const handler = source?.bind(resource) as RequestHandler;

  copyResponseSchema(source, handler);

  return handler;
}

/**
 * Describe one claimant of a route name, for the duplicate-name error.
 *
 * `warlock dev` registers SSR page routes on the same router as API routes, so
 * the two share a single route-name namespace and collide across kinds. The
 * error is only actionable if it says which claimant is which, so `isPage` —
 * the router's only route-kind discriminator — is what separates them here.
 *
 * `sourceFile` is stamped only on routes registered through `withSourceFile`.
 * Routes registered without that scope have no owner, so say the source is
 * unknown rather than printing an empty string.
 */
function describeRouteClaimant(route: Route) {
  const type = route.isPage ? "page route" : "API route";
  const source = route.sourceFile ? `declared in ${route.sourceFile}` : "source file unknown";

  return `${type} ${route.method} ${route.path} (${source})`;
}

/**
 * The log sink of every request's lifecycle entries. One object for the
 * process rather than four closures per request; `isEnabled` lets the
 * lifecycle skip building an entry no log channel would keep.
 */
const requestLifecycleLogPorts: RequestLogPorts = {
  debug: (entry) => log.debug(entry),
  info: (entry) => log.info(entry),
  warn: (entry) => log.warn(entry),
  error: (entry) => log.error(entry),
  now: () => performance.now(),
  // A logger replaced by a partial test double may lack `isEnabled`: keep the line.
  isEnabled: (level) => log.isEnabled?.(level) ?? true,
};

/**
 * The same ports with every line switched off, for a path registered with
 * `excludeFromRequestLog` (a private path must not reach the log). Tracing
 * still runs.
 */
const excludedRequestLifecycleLogPorts: RequestLogPorts = {
  ...requestLifecycleLogPorts,
  isEnabled: () => false,
};

export class Router {
  /**
   * Routes list
   */
  private routes: Route[] = [];

  /**
   * Bumped on every mutation of {@link routes}.
   *
   * The dev dispatcher caches a route registry and needs to know when it is
   * stale. Comparing `routes.length` would miss an HMR reload that replaces a
   * route without changing the count — the registry would then keep matching
   * paths that no longer exist. A version counter cannot miss that.
   */
  private routesVersion = 0;

  /**
   * Route name to the first route carrying it, for one route array (the
   * live table or a replacement draft). Rebuilt when the array or its length
   * changes, so name checks at registration and `getRoute()` stay constant
   * time instead of scanning every route.
   */
  private nameIndex?: { routes: Route[]; length: number; byName: Map<string, Route> };

  /**
   * The route table a worker-scoped test runtime returns to between files.
   */
  private bootSnapshot?: Route[];

  /**
   * In-progress atomic replacement, when one exists. Reads continue to use
   * {@link routes}; mutations and collision checks use this isolated draft.
   */
  private routeReplacementTransaction?: {
    routes: Route[];
    removedSourceFiles: Set<string>;
    addedRoutes: Route[];
  };

  /**
   * Set by the dev server: whether to warn about mutating routes that have no
   * auth middleware and no `public: true` (`http.warnUnguardedRoutes`).
   */
  private warnUnguardedRoutes = false;

  /**
   * Router Instance
   */
  private static instance: Router;

  /**
   * Static paths
   */
  protected staticDirectories: {
    options: FastifyStaticOptions;
    rateLimit: StaticMountOptions["rateLimit"];
  }[] = [];

  /**
   * Event listeners
   */
  protected eventListeners: Record<string, ((router: Router, server: FastifyInstance) => void)[]> =
    {};

  /**
   * Stacks
   * Stacks will be used for grouping routes to add prefix, name or middleware
   */
  protected stacks: RouterStacks = {
    prefix: [],
    name: [],
    middleware: [],
  };

  /**
   * Get router instance
   */
  public static getInstance() {
    if (!Router.instance) {
      Router.instance = new Router();
    }

    return Router.instance;
  }

  private constructor() {
    setRefusalDispatcher((request, reply, status) => this.dispatchRefusal(request, reply, status));

    //
  }

  /**
   * Listen to router before scan
   */
  public beforeScanning(callback: (router: Router, server: FastifyInstance) => void) {
    this.eventListeners.beforeScan = [...(this.eventListeners.beforeScan || []), callback];

    return this;
  }

  /**
   * Listen to router after scanning
   */
  public afterScanning(callback: (router: Router, server: FastifyInstance) => void) {
    this.eventListeners.afterScanning = [...(this.eventListeners.afterScanning || []), callback];

    return this;
  }

  /**
   * Redirect path to another path
   */
  public redirect(from: string, to: string, redirectMode: "temporary" | "permanent" = "temporary") {
    return this.get(from, ({ response }) => {
      response.redirect(to, redirectMode === "temporary" ? 302 : 301);
    });
  }

  /**
   * Serve a static folder.
   *
   * Static mounts are exempt from the global rate limiter by default; set
   * `http.rateLimit.staticFiles: true` to count every mount, or pass
   * `{ rateLimit }` to decide for this mount alone: `true` counts it against
   * the global limiter, `false` exempts it, and an object gives it its own
   * limit and bucket.
   *
   * @example
   * router.directory({ root: rootPath("docs"), prefix: "/docs/" });
   * router.directory({ root: rootPath("exports"), prefix: "/exports/" }, { rateLimit: true });
   */
  public directory(options: FastifyStaticOptions, mountOptions: StaticMountOptions = {}) {
    this.staticDirectories.push({ options, rateLimit: mountOptions.rateLimit });

    return this;
  }

  /** Declare static routes at boot; load the upstream sender on the first file request. */
  protected registerStaticDirectories(server: FastifyInstance) {
    for (const directory of this.staticDirectories) {
      registerLazyStatic(
        server,
        { ...directory.options, decorateReply: false },
        { rateLimit: resolveStaticRateLimit(directory.rateLimit) },
      );
    }
  }

  /**
   * Register a GET route that serves a static file. Like `directory()`, it is
   * exempt from the global rate limiter unless `http.rateLimit.staticFiles`
   * or its own `rateLimit` says otherwise.
   */
  protected addStaticFileRoute(
    path: string,
    handler: RequestHandler,
    mountOptions: StaticMountOptions = {},
  ) {
    this.get(
      path,
      handler,
      mountOptions.rateLimit === undefined ? {} : { rateLimit: mountOptions.rateLimit },
    );

    const routes = this.routeReplacementTransaction?.routes ?? this.routes;
    const route = routes[routes.length - 1];

    if (route) route.$staticFile = true;

    return this;
  }

  /**
   * Serve file
   */
  public file(
    path: string,
    location: string,
    cacheTime?: number | SendFileOptions,
    mountOptions: StaticMountOptions = {},
  ) {
    return this.addStaticFileRoute(
      path,
      ({ response }) => {
        response.sendFile(location, cacheTime);
      },
      mountOptions,
    );
  }

  /**
   * Serve cached file, it will cache the file to 1 year by default
   */
  public cachedFile(
    path: string,
    location: string,
    cacheTime?: number,
    mountOptions: StaticMountOptions = {},
  ) {
    return this.addStaticFileRoute(
      path,
      ({ response }) => {
        response.sendCachedFile(location, cacheTime);
      },
      mountOptions,
    );
  }

  /**
   * Serve list of files
   */
  public files(
    files: Record<string, string>,
    cacheTime?: number | SendFileOptions,
    mountOptions: StaticMountOptions = {},
  ) {
    for (const [path, location] of Object.entries(files)) {
      this.file(path, location, cacheTime, mountOptions);
    }
  }

  /**
   * Serve list of cached files, it will cache the file to 1 year by default
   */
  public cachedFiles(
    files: Record<string, string>,
    cacheTime?: number,
    mountOptions: StaticMountOptions = {},
  ) {
    for (const [path, location] of Object.entries(files)) {
      this.cachedFile(path, location, cacheTime, mountOptions);
    }
  }

  /**
   * Add proxy route
   */
  public proxy(
    path: string,
    baseUrl: string,
    options?: Omit<FastifyHttpProxyOptions, "prefix" | "upstream">,
  ): this;
  public proxy(options: FastifyHttpProxyOptions): this;
  public proxy(...args: any[]) {
    this.beforeScanning((_router, server) => {
      // Loaded when a proxy route is declared, not on every boot: the plugin
      // pulls in an HTTP client and a WebSocket stack most apps never use.
      const proxy = import("@fastify/http-proxy");

      if (args.length === 1) {
        server.register(proxy, args[0]);
      } else {
        server.register(proxy, {
          prefix: args[0],
          upstream: args[1],
          ...args[2],
        });
      }
    });

    return this;
  }

  /**
   * Add route to routes list
   */
  public add(
    method: Route["method"],
    path: string | string[],
    handler: RequestHandlerType,
    options: RouteOptions = {},
  ) {
    if (Array.isArray(path)) {
      path.forEach((p) => this.add(method, p, handler, options));
      return this;
    }

    const prefix = this.stacks.prefix.reduce((path, prefix) => {
      return normalizeRoutePath(path, prefix);
    }, "");

    const name = this.stacks.name.reduceRight(
      (name, prefixName) => {
        return trim(prefixName + "." + name, ".");
      },
      options.name || trim(path.replace(/\//g, "."), "."),
    );

    // The one place a route path becomes canonical. `normalizeRoutePath` is
    // exported so the build-time page-route manifest can produce the very same
    // string without registering anything.
    path = normalizeRoutePath(prefix, path);

    const middlewarePrecedence = options.middlewarePrecedence || "after";

    // Work on a copy: the caller may reuse one options object for several
    // routes, and merging the group stack into it would compound per route.
    options = { ...options };

    if (middlewarePrecedence === "before") {
      options.middleware = [...(options.middleware || []), ...this.stacks.middleware];
    } else {
      options.middleware = [...this.stacks.middleware, ...(options.middleware || [])];
    }

    // An enclosing `router.group({ public: true })` makes the route public
    // unless it says otherwise itself.
    if (options.public === undefined && (this.stacks.public ?? 0) > 0) {
      options.public = true;
    }

    // An enclosing `router.group({ sites })` scopes the route's browser table
    // entry unless the route names its own sites.
    const groupSites = this.stacks.sites?.at(-1);

    if (options.sites === undefined && groupSites !== undefined) {
      options.sites = groupSites;
    }

    let controllerName: string | null | undefined;
    let actionName: string | undefined;

    if (Array.isArray(handler)) {
      const [controller, action] = handler;

      controllerName = controllerClassName(controller);
      actionName = String(action);

      if (typeof controller[action] !== "function") {
        throw new WarlockError(
          "WL3002",
          `Invalid controller action "${action}" for controller "${controller.constructor.name}"`,
        );
      }

      handler = controller[action].bind(controller) as RequestHandler;
      copyResponseSchema(controller[action], handler);

      if (!handler.validation) {
        handler.validation = {};
        if (controller[`${action}ValidationSchema`]) {
          handler.validation.schema = controller[`${action}ValidationSchema`]();
        }

        if (controller[`${action}Validate`]) {
          handler.validation.validate = controller[`${action}Validate`];
        }
      }
    }

    const routeData: Route = {
      method,
      path,
      handler,
      ...options,
      name,
      rateLimit: options.rateLimit,
      $prefix: prefix || "/",
      // it must be a new array to avoid modifying the original array
      $prefixStack: [...this.stacks.prefix],
      // Inject source file from stacks if set
      sourceFile: this.stacks.sourceFile || "",
      ...(actionName !== undefined
        ? { $controller: controllerName ?? null, $action: actionName }
        : {}),
    };

    const routes = this.routeReplacementTransaction?.routes ?? this.routes;

    if (routeData.name) {
      // check if the name exists
      const route = this.routeNamed(routes, routeData.name);

      if (route) {
        // check again if the route name exists with the same method
        if (route.method === routeData.method) {
          throw new RouteNameTakenError(
            routeData.name,
            `Route name "${routeData.name}" is already taken.\n` +
              `  already registered: ${describeRouteClaimant(route)}\n` +
              `  now being added:    ${describeRouteClaimant(routeData)}\n` +
              `Pages and API routes share one route-name namespace, so a name can only be ` +
              `claimed once. Rename one of them via the "name" route option.`,
          );
        } else {
          routeData.name += routeNameMethodSuffix(routeData.method);
        }
      }
    }

    // Registration-time only — nothing here runs per request. Suspects are
    // collected now and reported together at boot (see `scan`), so a route file
    // written against v4 produces one legible list instead of a mystery 500 per
    // request. Recorded after the collision check so a route that never lands
    // is never reported.
    if (this.routeReplacementTransaction) {
      this.routeReplacementTransaction.addedRoutes.push(routeData);
    } else {
      inspectHandlerSignature(routeData.handler, routeData);
    }

    const nameIndex = this.nameIndex;
    const indexed = nameIndex?.routes === routes && nameIndex.length === routes.length;

    routes.push(routeData);

    // Keep the name index in step instead of rebuilding it on the next add.
    if (indexed && nameIndex) {
      nameIndex.length = routes.length;

      if (routeData.name && !nameIndex.byName.has(routeData.name)) {
        nameIndex.byName.set(routeData.name, routeData);
      }
    }

    if (!this.routeReplacementTransaction) {
      this.routesVersion++;
    }

    return this;
  }

  /**
   * The first route in `routes` named `name` (what `routes.find()` by name
   * returns), through {@link nameIndex}.
   */
  private routeNamed(routes: Route[], name: string): Route | undefined {
    let index = this.nameIndex;

    if (!index || index.routes !== routes || index.length !== routes.length) {
      const byName = new Map<string, Route>();

      for (const route of routes) {
        if (route.name && !byName.has(route.name)) byName.set(route.name, route);
      }

      index = { routes, length: routes.length, byName };
      this.nameIndex = index;
    }

    const route = index.byName.get(name);

    // A route renamed after it was indexed: fall back to a scan, re-index later.
    if (route && route.name !== name) {
      this.nameIndex = undefined;

      return routes.find((candidate) => candidate.name === name);
    }

    return route;
  }

  /**
   * Add a request that accepts all methods
   */
  public any(path: string | string[], handler: RequestHandlerType, options: RouteOptions = {}) {
    return this.add("all" as Route["method"], path, handler, options);
  }

  /**
   * Add get request method
   */
  public get(path: string | string[], handler: RequestHandlerType, options: RouteOptions = {}) {
    return this.add("GET", path, handler, options);
  }

  /**
   * Add post request method
   */
  public post(path: string | string[], handler: RequestHandlerType, options: RouteOptions = {}) {
    return this.add("POST", path, handler, options);
  }

  /**
   * Add put request method
   */
  public put(path: string | string[], handler: RequestHandlerType, options: RouteOptions = {}) {
    return this.add("PUT", path, handler, options);
  }

  /**
   * Add delete request method
   */
  public delete(path: string | string[], handler: RequestHandlerType, options: RouteOptions = {}) {
    return this.add("DELETE", path, handler, options);
  }

  /**
   * Add patch request method
   */
  public patch(path: string | string[], handler: RequestHandlerType, options: RouteOptions = {}) {
    return this.add("PATCH", path, handler, options);
  }

  /**
   * Add head request method
   */
  public head(path: string | string[], handler: RequestHandlerType, options: RouteOptions = {}) {
    return this.add("HEAD", path, handler, options);
  }

  /**
   * Add options request method
   */
  public options(path: string | string[], handler: RequestHandlerType, options: RouteOptions = {}) {
    return this.add("OPTIONS", path, handler, options);
  }

  /**
   * Get a chainable route builder for the same route path
   */
  public route(path: string, options: RouteOptions = {}) {
    return new RouteBuilder(this, path, options);
  }

  /**
   * Add full restful resource routes
   * This method will generate the following routes:
   * 1. GET /path: list all resources
   * 2. GET /path/:id: get a single resource
   * 3. POST /path: create a new resource
   * 4. PUT /path/:id: update a resource
   * 5. DELETE /path/:id: delete a resource
   * 6. PATCH /path/:id: update a resource partially
   */
  public restfulResource(
    path: string,
    resource: RouteResource,
    options: RouteOptions & {
      only?: ResourceMethod[];
      except?: ResourceMethod[];
      replace?: Partial<Record<ResourceMethod, RequestHandler>> & {
        bulkDelete?: RequestHandler;
      };
    } = {},
  ) {
    // Derive the base resource name from the path before the group below
    // clears it for use as the routes' relative path. `options.name`, when
    // given, replaces the path-derived name entirely (see the explicit
    // `name` passed to `group()`) rather than composing with it.
    const baseResourceName = options.name || toCamelCase(ltrim(path, "/"));

    return this.group({ prefix: path, name: baseResourceName }, () => {
      const path = "";

      // clone the resource so we don't mess up with it
      const routeResource = resource;

      const isAcceptableResource = (type: ResourceMethod) => {
        return Boolean(
          // check if the route is not excluded
          (!options.except || !options.except.includes(type)) &&
          // check if the only option is set and the route is included
          (!options.only || options.only.includes(type)),
        );
      };

      if (routeResource.list && isAcceptableResource("list")) {
        this.get(path, options.replace?.list || bindResourceHandler(routeResource, "list"), {
          ...options,
          name: "list",
          restful: true,
        });
      }

      if (routeResource.get && isAcceptableResource("get")) {
        this.get(path + "/:id", options.replace?.get || bindResourceHandler(routeResource, "get"), {
          ...options,
          name: "single",
          restful: true,
        });
      }

      if (routeResource.create && isAcceptableResource("create")) {
        const handler = options.replace?.create || this.manageValidation(routeResource, "create");

        this.post(path, handler, {
          ...options,
          name: "create",
          restful: true,
        });
      }

      if (routeResource.update && isAcceptableResource("update")) {
        const handler = options.replace?.update || this.manageValidation(routeResource, "update");

        this.put(path + "/:id", handler, {
          ...options,
          name: "update",
          restful: true,
        });
      }

      if (routeResource.patch && isAcceptableResource("patch")) {
        const handler = options.replace?.patch || this.manageValidation(routeResource, "patch");

        this.patch(path + "/:id", handler, {
          ...options,
          name: "patch",
          restful: true,
        });
      }

      if (routeResource.delete && isAcceptableResource("delete")) {
        this.delete(
          path + "/:id",
          options.replace?.delete || bindResourceHandler(routeResource, "delete"),
          {
            ...options,
            name: "delete",
            restful: true,
          },
        );
      }

      if (routeResource.bulkDelete && isAcceptableResource("delete")) {
        this.delete(
          path,
          options.replace?.bulkDelete || bindResourceHandler(routeResource, "bulkDelete"),
          {
            ...options,
            name: "bulkDelete",
            restful: true,
          },
        );
      }

      return this;
    });
  }

  /**
   * Group routes with options
   */
  public group(options: GroupedRoutesOptions, callback: RouterGroupCallback) {
    const {
      prefix,
      // name must always be defined because
      // if there are multiple groups without name
      // they might generate the same route name
      // thus causing an error
      // in this case we need always to make sure that
      // the name is always defined.
      name = prefix ? trim(prefix.replace(/\//g, "."), ".") : undefined,
      middleware,
      public: isPublic,
      sites,
    } = options;

    if (sites) {
      (this.stacks.sites ??= []).push(sites);
    }

    if (isPublic) {
      this.stacks.public = (this.stacks.public ?? 0) + 1;
    }

    if (prefix) {
      this.stacks.prefix.push(prefix);
    }

    if (name) {
      this.stacks.name.push(name);
    }

    if (middleware) {
      this.stacks.middleware.push(...middleware);
    }

    try {
      callback();
    } finally {
      // Always pop/splice this group's stacks, even if the callback throws,
      // so a throwing group never leaks state onto the process-global singleton.
      if (prefix) {
        this.stacks.prefix.pop();
      }

      if (name) {
        this.stacks.name.pop();
      }

      if (middleware) {
        this.stacks.middleware.splice(
          this.stacks.middleware.length - middleware.length,
          middleware.length,
        );
      }
      if (isPublic) {
        this.stacks.public = (this.stacks.public ?? 1) - 1;
      }

      if (sites) {
        this.stacks.sites?.pop();
      }
    }

    return this;
  }

  /**
   * Add prefix to all routes in the given callback
   */
  public prefix(prefix: string, callback: () => void) {
    return this.group({ prefix }, callback);
  }

  /**
   * Add API version prefix to all routes in the given callback
   * Automatically formats the version as /v{version}
   * @example
   * router.version("1", () => {
   *   router.get("/users", getUsersV1); // /v1/users
   * });
   *
   * router.version("2", () => {
   *   router.get("/users", getUsersV2); // /v2/users
   * });
   */
  public version(version: string | number, callback: () => void) {
    return this.prefix(`/v${version}`, callback);
  }

  /**
   * Wrap route additions with a source file path
   * Used for tracking which routes come from which file (for HMR)
   * @param sourceFile Relative path to the source file (e.g., "src/app/users/routes.ts")
   * @param callback Function that adds routes (will have sourceFile injected)
   */
  public async withSourceFile<T = any>(
    sourceFile: string,
    callback: () => T | Promise<T>,
  ): Promise<T | undefined> {
    // Set source file in stacks
    this.stacks.sourceFile = sourceFile;

    try {
      // Execute callback (routes added here will have sourceFile injected)
      return await callback();
    } catch (error) {
      // Log loudly, then RETHROW. Swallowing here silently dropped a whole
      // route file (duplicate name, invalid action, import error) so the
      // surface 404'd with no boot error. The caller decides what a throw
      // means: at boot it aborts the boot, during HMR the dev server's
      // batch-reload handler catches it, prints it, and keeps serving.
      log.error({
        module: "router",
        action: "registerRoutes",
        message: `Failed to register routes from "${sourceFile}"`,
        context: { sourceFile, error },
      });

      throw error;
    } finally {
      // Always clear source file from stacks so a throwing file never leaks
      // its sourceFile onto the process-global singleton.
      delete this.stacks.sourceFile;
    }
  }

  /**
   * Remove all routes that belong to a specific source file
   * Used when reloading routes files via HMR
   * @param sourceFile Relative path to the source file
   */
  public removeRoutesBySourceFile(sourceFile: string): void {
    if (this.routeReplacementTransaction) {
      this.routeReplacementTransaction.routes = this.routeReplacementTransaction.routes.filter(
        (route) => route.sourceFile !== sourceFile,
      );
      this.routeReplacementTransaction.removedSourceFiles.add(sourceFile);
      return;
    }

    this.routes = this.routes.filter((route) => route.sourceFile !== sourceFile);

    // Keep the signature diagnostics in step, so a reload that fixes a handler
    // stops reporting the version it replaced.
    forgetPositionalHandlerSuspects(sourceFile);

    this.routesVersion++;
  }

  /**
   * Atomically replace every route owned by the given exact source-file keys.
   *
   * The installer mutates an isolated draft. Public reads keep seeing the old
   * live table across awaits, and a failed installer discards every draft
   * mutation. A successful installer swaps the whole draft in one synchronous
   * commit and invalidates the dev route registry exactly once.
   */
  public async replaceRoutesBySourceFiles<T>(
    sourceFiles: Iterable<string>,
    install: () => T | Promise<T>,
  ): Promise<T> {
    if (this.routeReplacementTransaction) {
      throw new Error("Cannot nest route replacement transactions");
    }

    const removedSourceFiles = new Set(sourceFiles);

    this.routeReplacementTransaction = {
      routes: this.routes.filter((route) => !removedSourceFiles.has(route.sourceFile)),
      removedSourceFiles,
      addedRoutes: [],
    };

    try {
      const result = await install();
      const transaction = this.routeReplacementTransaction!;

      this.routes = transaction.routes;
      this.routeReplacementTransaction = undefined;

      // Diagnostic state follows the same commit boundary as the route table.
      // Added routes were deliberately not inspected while still speculative.
      for (const sourceFile of transaction.removedSourceFiles) {
        forgetPositionalHandlerSuspects(sourceFile);
      }

      const committedRoutes = new Set(transaction.routes);

      for (const route of transaction.addedRoutes) {
        if (committedRoutes.has(route)) {
          inspectHandlerSignature(route.handler, route);
        }
      }

      if (this.warnUnguardedRoutes) {
        reportUnguardedMutatingRoutes(
          transaction.addedRoutes.filter((route) => committedRoutes.has(route)),
        );
      }

      this.routesVersion++;

      return result;
    } catch (error) {
      this.routeReplacementTransaction = undefined;
      throw error;
    }
  }

  /**
   * Remember the routes registered right now, as the state to come back to.
   *
   * A worker-scoped test runtime calls this once the application has booted
   * (and again after the app modules loaded), so {@link restoreBootSnapshot} can
   * remove the routes a test file registered by hand without touching the ones
   * the application declares.
   */
  public captureBootSnapshot(): void {
    this.bootSnapshot = [...this.routes];
  }

  /**
   * Put the route table back to {@link captureBootSnapshot}'s state.
   *
   * @returns `false` when no snapshot was captured, so nothing changed
   */
  public restoreBootSnapshot(): boolean {
    if (!this.bootSnapshot) return false;

    const kept = new Set(this.bootSnapshot);

    if (this.routes.length === kept.size && this.routes.every((route) => kept.has(route))) {
      return true;
    }

    for (const sourceFile of new Set(this.routes.map((route) => route.sourceFile))) {
      if (sourceFile) forgetPositionalHandlerSuspects(sourceFile);
    }

    this.routes = [...this.bootSnapshot];
    this.routesVersion++;

    return true;
  }

  /**
   * Manage validation system for the given resource
   */
  private manageValidation(resource: RouteResource, method: "create" | "update" | "patch") {
    const handler = bindResourceHandler(resource, method);

    const methodValidation = resource?.validation?.[method];

    if (method === "patch") {
      handler.validation = methodValidation;

      if (handler.validation?.validate) {
        handler.validation.validate = handler.validation.validate.bind(resource);
      }

      if (resource.validation?.patch) {
        handler.validation = merge(resource.validation.patch, handler.validation);
      }

      return handler;
    }

    if (!resource.validation || (!methodValidation && !resource.validation.all)) return handler;

    if (resource.validation.all) {
      const validationMethods = {
        all: resource?.validation?.all?.validate,
        [method]: methodValidation?.validate,
      };

      const validation: RequestHandlerValidation = {};

      if (resource.validation.all.schema || methodValidation?.schema) {
        if (!methodValidation?.schema && resource.validation.all.schema) {
          // Case 2: Only all.schema exists - clone it for this method
          validation.schema = resource.validation.all.schema;
        } else if (methodValidation?.schema && resource.validation.all.schema) {
          // Case 3: Both exist - merge them (all is base, method overrides)
          validation.schema = resource.validation.all.schema.merge(methodValidation.schema);
        } else if (methodValidation?.schema && !resource.validation.all.schema) {
          // Case 1: Only method schema exists - use it directly
          validation.schema = methodValidation.schema;
        }
        // Case 4: Neither exists - handled by outer if being false
      }

      if (validationMethods.all || validationMethods[method]) {
        validation.validate = async ({ request, response }: HttpContext) => {
          if (validationMethods.all) {
            const output = await validationMethods.all.call(resource, { request, response });

            if (output) return output;
          }

          if (validationMethods[method]) {
            return await validationMethods[method]?.call(resource, { request, response });
          }

          return;
        };
      }

      if (!isEmpty(validation)) {
        handler.validation = validation;
      }
    } else {
      handler.validation = resource.validation[method];

      if (handler.validation?.validate) {
        handler.validation.validate = handler.validation.validate.bind(resource);
      }
    }

    return handler;
  }

  /**
   * Get all routes list
   */
  public list() {
    return this.routes;
  }

  /**
   * Return fresh browser-safe snapshots of named, non-page routes.
   *
   * Names are the registered names, including method suffixes. `all` stays
   * intact as route metadata; consumers decide whether their use supports it.
   * A route that opted out with `clientVisible: false` carries that flag so
   * browser-facing consumers can leave it out. `sites` is present only on a
   * route that declared some, and `guarded: true` only on a route with an auth
   * guard in its middleware chain (group middleware included).
   */
  public getNamedApiRoutes(options: NamedApiRoutesOptions = {}): readonly NamedApiRoute[] {
    return Object.freeze(
      this.routes
        .filter((route) => !route.isPage && typeof route.name === "string" && route.name.length > 0)
        .map((route) => {
          // `clientVisible: false` is the only key this flag ever adds, and it is
          // present only then: the common snapshot keeps its exact shape.
          const snapshot = {
            name: route.name!,
            path: route.path,
            method: route.method,
            ...(route.clientVisible === false ? { clientVisible: false as const } : {}),
            ...(route.sites === undefined ? {} : { sites: Object.freeze([...route.sites]) }),
            ...(isRequiredGuardRoute(route) ? { guarded: true as const } : {}),
          };
          const schema = route.handler?.responseSchema;
          const response = schema ? options.resolveResponse?.(schema, route) : undefined;

          // A route without a declared schema keeps exactly the three-key record.
          if (!response || Object.keys(response).length === 0) return Object.freeze(snapshot);

          return Object.freeze({ ...snapshot, response: Object.freeze({ ...response }) });
        }),
    );
  }

  /**
   * Number of routes currently registered on the singleton.
   *
   * Used as a readiness signal: a successful boot that ends up with zero
   * routes almost always means a route module failed to register silently
   * (see `withSourceFile`), so callers can surface that instead of letting
   * the whole surface 404.
   */
  public routeCount(): number {
    return this.routes.length;
  }

  /**
   * Register routes to the server
   */
  public scan(server: FastifyInstance) {
    // Every route is registered by the time we scan, so this is the first
    // moment the whole list can be reported at once — and it is still before a
    // single request is served.
    reportPositionalHandlerSuspects();

    this.eventListeners.beforeScan?.forEach((callback) => callback(this, server));

    // Fastify automatically exposes HEAD for every GET route. When an app
    // declares its own HEAD route at the same path, suppress only that GET
    // route's implicit registration so the explicit handler owns HEAD,
    // regardless of declaration order.
    const explicitHeadPaths = new Set(
      this.routes
        .filter((route) => route.method.toLowerCase() === "head")
        .map((route) => route.path),
    );

    this.routes.forEach((route) => {
      const requestMethod = route.method.toLowerCase();
      const requestMethodFunction = server[requestMethod].bind(server);

      const serializerSchemas = this.compiledResponseSchemas(route);

      const options = {
        ...route.serverOptions,
        ...(route.rawBody === true && {
          preParsing: [
            ...(([] as unknown[]).concat(route.serverOptions?.preParsing ?? []) as never[]),
            rawBodyPreParsing,
          ],
        }),
        ...(serializerSchemas && {
          schema: { ...route.serverOptions?.schema, response: serializerSchemas },
        }),
        ...(requestMethod === "get" &&
          explicitHeadPaths.has(route.path) && { exposeHeadRoute: false }),
        config: {
          ...route.serverOptions?.config,
          // `undefined` keeps the global policy; `false` exempts the route.
          rateLimit: resolveRouteRateLimit(route),
          // read by the multipart hooks (`http/multipart.ts`)
          ...(route.uploads !== undefined && { uploads: route.uploads }),
        },
      };

      // Built once per route, not once per request.
      const handle = this.routeHandler(route);

      requestMethodFunction(
        route.path,
        options,
        async (baseRequest: FastifyRequest, reply: FastifyReply) => {
          const { output, response } = await handle(baseRequest, reply);

          return answeredReturn(reply, output || response.baseResponse);
        },
      );
    });

    this.registerStaticDirectories(server);

    this.eventListeners.afterScanning?.forEach((callback) => callback(this, server));
  }

  /**
   * Answer a request the way the app answers an unknown URL: through the app
   * route that would match it if the caller were not there (for `GET` and
   * `HEAD`), or the catch-all route (`/*`) a `@warlock.js/web` site registers,
   * with that route's rate limit, hooks and handler. Resolves `false` when no
   * app route matches, so the caller falls back to Fastify's own 404.
   *
   * It lets an encapsulated plugin (the devtools production monitor) refuse a
   * request without being told apart from an unknown URL: the same global or
   * per-route rate limit applies (headers, and the 429 once the bucket is
   * empty), and an error the route throws is handed to Fastify's error
   * handling (`reply.send(error)`), exactly as the route itself would. A
   * plugin with its own `setErrorHandler` rethrows the errors of these
   * requests so the app's handler answers them.
   */
  public async answerUnknownUrl(
    fastifyRequest: FastifyRequest,
    fastifyReply: FastifyReply,
  ): Promise<boolean> {
    const match = this.unknownUrlRoute(fastifyRequest.method.toUpperCase(), fastifyRequest.url);

    if (match === null) {
      return false;
    }

    const { route, params } = match;

    // The params the matched route would see, not the caller's.
    fastifyRequest.params = params;

    try {
      await this.unknownUrlRateLimit(fastifyRequest.server)(route, fastifyRequest, fastifyReply);

      if (fastifyReply.sent) return true;

      for (const phase of FORWARDED_ROUTE_PHASES) {
        if ((await runRouteHooks(route, phase, fastifyRequest, fastifyReply)) === fastifyReply) {
          return true;
        }
      }

      const { output, response } = await this.routeHandler(route)(fastifyRequest, fastifyReply);
      const value = output || response.baseResponse;

      if (value !== fastifyReply && !fastifyReply.sent) {
        await fastifyReply.send(value);
      }
    } catch (error) {
      if (fastifyReply.sent || fastifyReply.raw.headersSent) throw error;

      // What Fastify does with an error a route hook or handler throws.
      fastifyReply.send(error);
    }

    return true;
  }

  /** Routes {@link answerUnknownUrl} matches against, rebuilt when the route table changes. */
  private unknownUrlRegistry?: { version: number; registry: RouteRegistry };

  /** One rate limiter per Fastify instance, for {@link answerUnknownUrl}. */
  private unknownUrlLimiters = new WeakMap<object, ReturnType<typeof createDevRateLimiter>>();

  /**
   * The app route an unknown URL would reach. `GET`/`HEAD` take the best match
   * of the whole route table (a `/:locale/*` route answers before `/*`); other
   * methods only the catch-all: the body is not parsed at that point, so no
   * other app handler runs for them.
   */
  private unknownUrlRoute(
    method: string,
    url: string,
  ): { route: Route; params: Record<string, string> } | null {
    if (this.unknownUrlRegistry?.version !== this.routesVersion) {
      const registry = new RouteRegistry();

      registry.register(this.routes);
      this.unknownUrlRegistry = { version: this.routesVersion, registry };
    }

    const match = this.unknownUrlRegistry.registry.find(method, url);

    if (match === null) return null;

    if (method === "GET" || method === "HEAD") return match;

    return match.route.path === "/*" || match.route.path === "*" ? match : null;
  }

  private unknownUrlRateLimit(server: FastifyInstance | FastifyRequest["server"]) {
    let limiter = this.unknownUrlLimiters.get(server);

    if (!limiter) {
      limiter = createDevRateLimiter(
        server as FastifyInstance,
        config.get("http.rateLimit.global") !== false,
      );
      this.unknownUrlLimiters.set(server, limiter);
    }

    return limiter;
  }

  /**
   * Scan routes for the development server
   * Uses wildcard routing with find-my-way for HMR support
   */
  public scanDevServer(server: FastifyInstance) {
    // Same boot-time report as production `scan`. Routes reloaded later by HMR
    // are still recorded, but only surface on the next scan or via
    // `warlock doctor`.
    reportPositionalHandlerSuspects();

    // Development only: list mutating routes nobody guarded. Routes added by a
    // later HMR reload are reported when their replacement commits.
    this.warnUnguardedRoutes =
      configAccessor.key<boolean>("http.warnUnguardedRoutes", true) !== false;
    if (this.warnUnguardedRoutes) {
      reportUnguardedMutatingRoutes(this.routes);
    }

    this.eventListeners.beforeScan?.forEach((callback) => callback(this, server));

    let routeRegistry: RouteRegistry | undefined;
    let registryVersion = -1;
    const warnedServerOptions = new Set<string>();

    // One line per route and key the dev server cannot honour, logged once
    // each, at boot and again for routes a hot reload adds.
    const warnUnsupportedServerOptions = () => {
      for (const { key, message } of describeUnsupportedServerOptions(this.routes, {
        compileResponseSchemas: configAccessor.key("http.compileResponseSchemas") === true,
      })) {
        if (warnedServerOptions.has(key)) continue;

        warnedServerOptions.add(key);
        log.warn("router", "dev-dispatch", message);
      }
    };

    const applyDevRateLimit = createDevRateLimiter(
      server,
      config.get("http.rateLimit.global") !== false,
    );

    // Rebuilt when the route table changes rather than per request. Building it
    // inside the handler re-registered every route on every hit — and `all`
    // routes expand into seven registrations each. Keyed on `routesVersion`
    // rather than on the route count, so an HMR reload that swaps a route
    // without changing the count still invalidates.
    const resolveRouteRegistry = () => {
      if (routeRegistry && registryVersion === this.routesVersion) {
        return routeRegistry;
      }

      routeRegistry = new RouteRegistry();

      routeRegistry.register(this.routes);

      registryVersion = this.routesVersion;

      warnUnsupportedServerOptions();

      return routeRegistry;
    };

    warnUnsupportedServerOptions();

    // The wildcard cannot be re-registered on a hot reload, so Fastify's own
    // limit is a ceiling and this hook holds each request to its matched
    // route's `serverOptions.bodyLimit` (or the global limit), and runs the
    // route's `preParsing` hooks. See `createDevBodyLimitHook`.
    const holdToRouteBodyLimit = createDevBodyLimitHook(
      (request) => (request as DevDispatchRequest).matchedDevRoute?.route,
      (request) => request.server.initialConfig.bodyLimit ?? 1024 * 1024,
    );

    server.addHook(
      "preParsing",
      async (request: FastifyRequest, reply: FastifyReply, payload: Readable) =>
        // A plugin's own route keeps its registered limit.
        request.routeOptions.url === "*"
          ? holdToRouteBodyLimit(request, reply, payload)
          : undefined,
    );

    // Matching happens here, in Fastify's own onRequest phase, so a route's
    // `serverOptions.onRequest` still runs BEFORE body parsing. Production
    // `scan()` gets that from per-route registration; the wildcard dispatcher
    // has no per-route slot, so without this the hook silently never runs.
    server.addHook(
      "onRequest",
      async (fastifyRequest: FastifyRequest, fastifyReply: FastifyReply) => {
        // Only requests Fastify routed to the dev wildcard belong to the app's
        // router. A plugin's own route (devtools' `/__warlock/api/requests/:id`)
        // must keep its params even when an app catch-all matches the URL too.
        if (fastifyRequest.routeOptions.url !== "*") {
          return undefined;
        }

        const match = resolveRouteRegistry().find(fastifyRequest.method, fastifyRequest.url);

        if (!match) {
          return undefined;
        }

        (fastifyRequest as DevDispatchRequest).matchedDevRoute = match;

        fastifyRequest.params = match.params;

        // Same slot production gives it: the limiter runs first in onRequest,
        // ahead of the route's own hooks.
        await applyDevRateLimit(match.route, fastifyRequest, fastifyReply);

        if (fastifyReply.sent) {
          return fastifyReply;
        }

        return runRouteHooks(match.route, "onRequest", fastifyRequest, fastifyReply);
      },
    );

    for (const phase of FORWARDED_ROUTE_PHASES.filter((name) => name !== "onRequest")) {
      server.addHook(phase, async (fastifyRequest: FastifyRequest, fastifyReply: FastifyReply) => {
        const match = (fastifyRequest as DevDispatchRequest).matchedDevRoute;

        if (!match) {
          return undefined;
        }

        return runRouteHooks(match.route, phase, fastifyRequest, fastifyReply);
      });
    }

    // Shared handler for wildcard routing
    const wildcardHandler = async (fastifyRequest: FastifyRequest, fastifyReply: FastifyReply) => {
      const match = (fastifyRequest as DevDispatchRequest).matchedDevRoute;

      // No match found - return 404
      if (!match) {
        return fastifyReply
          .code(404)
          .send(buildNotFoundBody(fastifyRequest.method, fastifyRequest.url));
      }

      try {
        // Call the matched route handler
        const { output, response } = await this.routeHandler(match.route)(
          fastifyRequest,
          fastifyReply,
        );

        return answeredReturn(fastifyReply, output || response.baseResponse);
      } catch (error) {
        log.error("router", "dev-dispatch", error as Error, {
          method: fastifyRequest.method,
          url: buildRequestLogSnapshot({
            id: fastifyRequest.id,
            method: fastifyRequest.method,
            url: fastifyRequest.url,
            route: match.route,
          }).url,
        });

        throw error;
      }
    };

    // Every verb production can register. Fastify's implicit HEAD for the GET
    // wildcard is switched off so the HEAD wildcard owns it (the registry falls
    // back to the GET route, exactly as production's implicit HEAD does).
    // `@fastify/cors` registers its own OPTIONS "*" catch-all whenever
    // preflight is on. Use the plugin's options as well as hasRoute so this
    // dispatcher works both after HTTP plugin boot and before queued plugins.
    const corsOwnsPreflight = buildCorsOptions().preflight !== false;

    for (const method of DEV_DISPATCH_METHODS) {
      if (
        method === "OPTIONS" &&
        (corsOwnsPreflight || server.hasRoute({ method: "OPTIONS", url: "*" }))
      ) {
        continue;
      }

      server.route({
        method,
        url: "*",
        ...(method === "GET" && { exposeHeadRoute: false }),
        // The dispatcher limits each matched route itself (see
        // `createDevRateLimiter`), so the plugin must not limit the wildcard:
        // that would count exempt routes and unmatched URLs too.
        config: { rateLimit: false },
        bodyLimit: DEV_BODY_LIMIT_CEILING,
        handler: wildcardHandler,
      });
    }

    this.registerStaticDirectories(server);

    this.eventListeners.afterScanning?.forEach((callback) => callback(this, server));
  }

  /**
   * Get the route path for the given route name
   */
  public getRoute(name: string, params: Record<string, any> = {}) {
    const route = this.routeNamed(this.routes, name);

    if (!route) {
      throw new WarlockError("WL3003", `Route name "${name}" not found`);
    }

    const used = new Set<string>();

    const path = route.path.replace(/:([A-Za-z0-9_]+)(\?)?/g, (_match, key: string, optional) => {
      const value = params[key];

      if (value === undefined || value === null) {
        if (optional) return "";

        throw new WarlockError("WL3004", `Route "${name}" is missing the "${key}" param`);
      }

      used.add(key);

      return encodeURIComponent(String(value));
    });

    const query = Object.keys(params)
      .filter((key) => !used.has(key) && params[key] !== undefined && params[key] !== null)
      .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(String(params[key]))}`)
      .join("&");

    return query ? `${path}?${query}` : path;
  }

  /**
   * Answer a core-level refusal through the route marked `handlesRefusals`.
   * Resolves `false` (leaving the response untouched) for non-document
   * requests or when no such route exists.
   */
  private async dispatchRefusal(
    fastifyRequest: FastifyRequest,
    fastifyReply: FastifyReply,
    status: number,
  ): Promise<boolean> {
    const method = fastifyRequest.method.toUpperCase();

    if (method !== "GET" && method !== "HEAD") return false;

    if (!requestAcceptsHtml(fastifyRequest.headers.accept)) return false;

    const route = this.refusalRoute();

    if (route === undefined) return false;

    (fastifyRequest as unknown as Record<symbol, unknown>)[REFUSAL_STATUS] = status;

    // `reply.sent` stays false while an async `onSend` hook is pending, so a
    // throw after the page was handed to `send()` would look unsent. Note the
    // call, and ask the socket too.
    const send = fastifyReply.send;
    let sendCalled = false;

    fastifyReply.send = function (this: FastifyReply, ...args: Parameters<FastifyReply["send"]>) {
      sendCalled = true;

      return send.apply(this, args);
    } as FastifyReply["send"];

    try {
      await this.routeHandler(route)(fastifyRequest, fastifyReply);
    } catch (error) {
      if (!sendCalled && !fastifyReply.sent && !fastifyReply.raw.headersSent) {
        delete (fastifyRequest as unknown as Record<symbol, unknown>)[REFUSAL_STATUS];

        return false;
      }

      log.error("router", "refusal-dispatch", error as Error);
    } finally {
      fastifyReply.send = send;
    }

    return true;
  }

  /**
   * Serializer schemas for a route's declared `responseSchema` when the app
   * (or the route) asked for them. A route whose own `serverOptions.schema`
   * already declares `response` keeps it.
   */
  private compiledResponseSchemas(route: Route) {
    const enabled =
      route.compileResponseSchema ?? configAccessor.key("http.compileResponseSchemas") === true;

    if (!enabled || !route.handler?.responseSchema) return undefined;

    if (route.serverOptions?.schema?.response !== undefined) return undefined;

    return buildSerializerSchemas(route.handler.responseSchema);
  }

  private refusalRouteCache?: {
    version: number;
    routes: Route[];
    size: number;
    route: Route | undefined;
  };

  /**
   * The route marked `handlesRefusals`, found by a scan once per route-table
   * change instead of once per refusal.
   */
  private refusalRoute(): Route | undefined {
    const cache = this.refusalRouteCache;

    if (
      cache &&
      cache.version === this.routesVersion &&
      cache.routes === this.routes &&
      cache.size === this.routes.length
    ) {
      return cache.route;
    }

    const route = this.routes.find((candidate) => candidate.handlesRefusals === true);

    this.refusalRouteCache = {
      version: this.routesVersion,
      routes: this.routes,
      size: this.routes.length,
      route,
    };

    return route;
  }

  /** {@link handleRoute}'s handler for each route, built once per route. */
  private routeHandlers = new WeakMap<Route, ReturnType<Router["handleRoute"]>>();

  /** The request handler of `route`, built on first use and reused after. */
  private routeHandler(route: Route): ReturnType<Router["handleRoute"]> {
    let handler = this.routeHandlers.get(route);

    if (handler === undefined) {
      handler = this.handleRoute(route);
      this.routeHandlers.set(route, handler);
    }

    return handler;
  }

  /**
   * Handle the given route
   */
  private handleRoute(route: Route) {
    // The route's log label, built on the first request and reused: the route
    // is fixed once it serves traffic, so the string is the same every time.
    let routeLogAction: string | undefined;
    // The same for the request-log exclusion answer: the route's URL repeats.
    const isRequestLogExcluded = createRequestLogExclusionCheck();

    return async (fastifyRequest: FastifyRequest, fastifyResponse: FastifyReply) => {
      const request = new Request();
      const response = new Response();
      response.setResponse(fastifyResponse);
      request.response = response;

      response.request = request;

      // "route.match" tracing phase: the pattern is
      // already known here (`route.path`), so this brackets the cost of
      // stamping the request/route onto the `Request` instance rather than
      // route-registry matching itself, which happens upstream of this
      // function for both the production `scan()` path and the dev wildcard
      // dispatcher (both funnel into `handleRoute`).
      const tracingEnabled = isTracingEnabled();
      const routeMatchStartedAt = tracingEnabled ? performance.now() : 0;

      request.setRequest(fastifyRequest).setRoute(route);

      // The persistent request log: one cached boolean check when it is off.
      // When on, the record is built and written after the response is sent.
      if (isRequestLogEnabled()) trackRequestLog(request, fastifyResponse);

      if (tracingEnabled) {
        dispatchPhase(buildTracingContext(request), {
          name: "route.match",
          durationMs: performance.now() - routeMatchStartedAt,
          attrs: { route: route.path },
        });
      }

      /*
        Both ends of the entry, not just the start — see
        `log-request-lifecycle.ts`. A start line on its own made a hung request
        and an instant one look identical, and the completion line is what makes
        a MISSING one legible as a hang.
      */
      routeLogAction ??= describeRouteForLog(route.method, route.path);

      const result = await logRequestLifecycle(
        isRequestLogExcluded(fastifyRequest.url ?? "")
          ? excludedRequestLifecycleLogPorts
          : requestLifecycleLogPorts,
        {
          module: "route",
          action: routeLogAction,
          requestId: request.id,
          // A bounded snapshot, built once with the route's logging policy
          // applied — never the Request/Response instances, whose native
          // request, reply and URL graphs would reach every log channel.
          // Built only when a log channel will keep one of the entries.
          context: () => ({ request: request.toLogSnapshot() }),
          request,
          // Read after the run: the status is decided during the request.
          statusCode: () => fastifyResponse.statusCode,
        },
        () => request.execute(),
      );

      // A handler may return a plain object (`ReturnedResponse`). Route it
      // through `Response.send` so status, events and hooks apply, exactly as
      // middleware outputs already do.
      let output = result;

      if (
        output !== undefined &&
        output !== null &&
        !(output instanceof Response) &&
        (output as unknown) !== fastifyResponse
      ) {
        output = await response.send(output);
      }

      return {
        output,
        response,
        request,
      };
    };
  }
}

export const router = Router.getInstance();

container.set("router", router);

/**
 * Answers `request` like any unknown URL of the app (see
 * {@link Router.answerUnknownUrl}); `false` when the app has no catch-all route.
 */
export function answerUnknownUrl(request: FastifyRequest, reply: FastifyReply): Promise<boolean> {
  return router.answerUnknownUrl(request, reply);
}
