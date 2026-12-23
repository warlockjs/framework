---
title: "Sessions for pages"
description: pageSession, the refresh cookie, session lifetime, header-over-cookie precedence, login Origin check and multi-instance rules.
sidebar:
  order: 12
  label: "Sessions for pages"
---

`pageSession()` resolves a request's credential to a user for `@warlock.js/web` pages (`web.session`). `sessionMiddleware()` gives cookie API routes the same resolver.

```ts
import { pageSession, sessionMiddleware } from "@warlock.js/auth";

export default { session: pageSession({ project: (user: User) => userSessionResource(user) }) };

// cookie API route
router.get("/me", handler, { middleware: [sessionMiddleware({ optional: true })] });
```

## Options

| Option                                   | Default                                                                                              |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `project` (`pageSession` only, required) | none                                                                                                 |
| `cookie`                                 | `auth.cookie.name` (`access_token`)                                                                  |
| `refreshCookie`                          | `auth.cookie.refreshName` (`refresh_token`)                                                          |
| `sources`                                | `["cookie", "header"]`                                                                               |
| `renew`                                  | `true` (cookie source only)                                                                          |
| `userTypes`                              | `auth.defaultUserType`, else any type; see [Which user type is renewed](#which-user-type-is-renewed) |
| `maxAge`                                 | `auth.session.maxAge`, else `"30d"`                                                                  |
| `overlapMs`                              | renewal default (5 s, capped at 10 s)                                                                |

`sessionMiddleware` also takes `optional` (guests pass with no user instead of a 401) and puts the user on `request.locals.user`.

### Which user type is renewed

Renewal signs in one user type, so it has to know which one. It uses the first of these that is set:

1. `userTypes` on the call, when it names exactly one type. A list of several types, or `[]`, reads sessions but never renews them.
2. `auth.defaultUserType`.
3. The only entry of `auth.userType`. An app with one user type needs no setting. This entry only selects what to renew; it does not restrict which sessions are accepted.

With several entries in `auth.userType` and none chosen, sessions are not renewed and users are signed out when the access token expires (1 hour by default). The app logs one warning at boot that names the setting. Choose a type, or pass `renew: false` if this is intended:

```ts title="src/config/web.ts"
export default {
  session: pageSession({
    project: (user: User) => userSessionResource(user),
    userTypes: "user", // or set auth.defaultUserType
  }),
};
```

## Cookies and lifetime

Set both cookies with `authService.setSessionCookies(response, tokens)` and clear them with `authService.clearSessionCookies(response)`. They are `HttpOnly`, `SameSite=Lax`, `Path=/` and `Secure` outside development. The refresh cookie must be `Path=/` so it reaches every page.

`maxAge` caps the family's absolute age. Rotation never extends a family past it; an older family is revoked. Renewal is reactive (on an expired or missing access cookie), not proactive, and there is no remember-me switch.

## Many renewals at the same moment

A renewal, refresh or logout changes the session in one serializable transaction. PostgreSQL may refuse such a transaction because another one ran at the same moment, even for a different user. The change is then tried again after a short random wait, with no connection held while waiting.

```ts title="src/config/auth.ts"
refreshToken: {
  conflictRetry: {
    attempts: 8, // in total, the first one included; 1 turns retries off
    initialDelayMs: 10, // longest wait before the first retry
    maxDelayMs: 250, // longest wait before any retry
  },
},
```

These are the defaults. Each wait is random between 0 and a limit that starts at `initialDelayMs` and doubles up to `maxDelayMs`, so all waits together stay under 0.9 seconds. The values are read once per process, and an invalid one throws a `TypeError` that names the key. Keep the total wait well below the renewal overlap (5 seconds): a duplicate request that comes back later than that is read as a replay and signs the user out.

When every attempt conflicts, the request answers `503`. The session is unchanged and the cookies stay valid, so the same request can be sent again. MongoDB retries conflicts in its own driver; `conflictRetry` then covers only two changes to the same session.

## Header over cookie

A present `Authorization` header always wins and never falls back to the cookie, even when it is invalid. Renewal applies only to the cookie source.

CSRF: a cookie-authenticated unsafe request must pass the Origin/Referer check (`auth.csrf.allowedOrigins` adds origins). `sessionMiddleware` runs it whenever an access or refresh cookie is present, since renewal can mint cookies. Header-authenticated requests skip it.

## Login needs an Origin

```ts
const result = await authService.loginWithSessionCookies(request, response, User, credentials);
```

It checks Origin (or Referer) before looking at credentials, even when the request has no cookies (login CSRF). A missing or cross-site Origin throws `CsrfOriginMismatchError`. It returns `null` for bad credentials and sets both cookies on success.

## In a page action

The cookie helpers take a `response`: pass a controller's `Response` or a page action's `response`, so login and logout work as [page actions](/v/latest/web/essentials/15-page-actions/). The cookies go out with the action's reply.

```ts
// src/web/auth/login.setup.ts
export const config = {
  action: {
    validation: v.object({ email: v.string().email(), password: v.string() }),
  },
} satisfies PageConfig;

export async function action({ request, response }: PageActionContext<typeof config.action>) {
  const result = await authService.loginWithSessionCookies(
    request,
    response,
    User,
    request.validated(),
  );

  if (!result) return response.unauthorized({ message: "Invalid email or password." });

  return response.redirect(safeRedirectTarget(request.input("redirect")) ?? "/");
}

// src/web/account/index.setup.ts
export const actions = {
  logout: async ({ request, response, session }: PageActionContext) => {
    if (session?.model) {
      await authService.logout(
        session.model,
        request.cookie("access_token"),
        request.cookie("refresh_token"),
      );
    }

    authService.clearSessionCookies(response);

    return response.redirect("/login");
  },
};
```

`session.model` is your auth model once `SessionRegistry` declares it.

## Multi-instance

Nothing is held in process memory; renewal serialises in the database. Share:

- **The JWT secret**, identical on every instance.
- **The cache store** used by the login throttle: use a shared driver (for example Redis), or each instance counts alone. The throttle fails open.
- **Synchronised clocks (NTP)**: the renewal overlap check compares `Date.now()` with `revoked_at`; skew above about 5 s can read a concurrent renewal as a replay and sign the user out.

Logout is immediate everywhere because the access-token row is checked per request. Core `rateLimit` stays per-process.
