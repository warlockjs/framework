---
title: "List active sessions"
description: Build a manage-your-sessions endpoint backed by getActiveSessions, with per-session revoke.
sidebar:
  order: 2
  label: "List active sessions"
---

A two-endpoint pattern for the "manage your sessions" screen:

- `GET /account/sessions` — list every active session for the current user.
- `DELETE /account/sessions/:id` — revoke one specific session.

## List

```ts title="src/app/users/controllers/list-sessions.controller.ts"
import { authService } from "@warlock.js/auth";
import type { RequestHandler } from "@warlock.js/core";

export const listSessionsController: RequestHandler = async ({ request, response }) => {
  const sessions = await authService.getActiveSessions(request.locals.user!);

  return response.success({
    sessions: sessions.map((session) => ({
      id: session.id,
      deviceInfo: session.get("device_info"),
      createdAt: session.get("created_at"),
      expiresAt: session.get("expires_at"),
      lastUsedAt: session.get("last_used_at"),
    })),
  });
};
```

`getActiveSessions` returns the non-revoked, non-expired `RefreshToken` instances for the user, newest first. `device_info` is whatever you passed to `createTokenPair(user, deviceInfo)` at login — typically `{ userAgent, ip, deviceId }`.

The instance-method form is `request.locals.user!.activeSessions()`.

## Revoke one

```ts title="src/app/users/controllers/revoke-session.controller.ts"
import { authService } from "@warlock.js/auth";
import type { RequestHandler } from "@warlock.js/core";

export const revokeSessionController: RequestHandler = async ({ request, response }) => {
  const sessions = await authService.getActiveSessions(request.locals.user!);
  const session = sessions.find((item) => String(item.id) === String(request.input("id")));

  if (!session) {
    return response.notFound({ error: "Session not found" });
  }

  await session.revoke();

  return response.success({ message: "Session revoked" });
};
```

Two things worth calling out:

- **Look the session up among the user's own.** `getActiveSessions` returns only this user's sessions, so a guessed ID cannot revoke anyone else's.
- **`.revoke()` is soft.** The row stays in the table with `revoked_at` stamped — the audit trail survives. The next refresh attempt with that token hits the revoke branch and returns `null`.

## Wire the routes

```ts title="src/app/users/routes.ts"
import { authMiddleware } from "@warlock.js/auth";
import { router } from "@warlock.js/core";
import { listSessionsController } from "./controllers/list-sessions.controller";
import { revokeSessionController } from "./controllers/revoke-session.controller";

router.group({ prefix: "/account/sessions", middleware: [authMiddleware([])] }, () => {
  router.get("/", listSessionsController);
  router.delete("/:id", revokeSessionController);
});
```

## Related

- [Manage tokens](../guides/manage-tokens.md) — `getActiveSessions` + the rest of the revocation surface.
- [Logout everywhere](./logout-everywhere.md) — revoke all sessions at once.
