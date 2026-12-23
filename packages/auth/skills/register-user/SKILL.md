---
name: register-user
description: 'Sign up a new user and issue the initial token pair — usersRepository.create({...password: await hashPassword(plain)}) then authService.createTokenPair(user). Triggers: `User.create`, `hashPassword`, `verifyPassword`, `authService.createTokenPair`, `toJsonColumns`, `strongPassword`, `authEvents`; "build a register endpoint", "POST /register controller", "sign up a new user", "hash password on signup", "email verification flow"; typical import `import { authService } from "@warlock.js/auth"; import { hashPassword } from "@warlock.js/core"`. Skip: login — the `handle-login-and-logout` topic; token internals — the `manage-tokens` topic; competing libs `bcrypt`, `bcryptjs`, `argon2`.'
---

# Register-and-issue-tokens flow

Two-step on the server: create the user (with hashed password), then issue tokens. Cascade handles the persistence; `authService` handles the tokens.

```ts title="src/app/users/models/user/user.model.ts"
import { Auth } from "@warlock.js/auth";
import { RegisterModel } from "@warlock.js/cascade";

@RegisterModel()
export class User extends Auth {
  public static table = "users";

  public get userType(): string {
    return "user";
  }
}
```

## The minimal shape

```ts title="src/app/users/repositories/users.repository.ts"
import { RepositoryManager } from "@warlock.js/core";
import { User } from "app/users/models/user/user.model";

class UsersRepository extends RepositoryManager<User> {
  public source = User;
}

export const usersRepository = new UsersRepository();
```

```ts title="src/app/users/services/register-user.service.ts"
import { authService, type DeviceInfo } from "@warlock.js/auth";
import { hashPassword } from "@warlock.js/core";
import { usersRepository } from "../repositories/users.repository";

type RegisterInput = { email: string; name: string; password: string };

export async function registerUserService(input: RegisterInput, device: DeviceInfo) {
  // 1. Check duplicates
  if (await usersRepository.findBy("email", input.email)) {
    return null;
  }

  // 2. Create the user with a hashed password
  const user = await usersRepository.create({
    ...input,
    password: await hashPassword(input.password),
  });

  // 3. Issue tokens
  const tokens = await authService.createTokenPair(user, device);

  return { user, tokens };
}
```

```ts title="src/app/users/controllers/register.controller.ts"
import type { RequestHandler } from "@warlock.js/core";
import { registerUserService } from "../services/register-user.service";

export const registerController: RequestHandler = async ({ request, response }) => {
  const { email, name, password } = request.all();

  const registered = await registerUserService(
    { email, name, password },
    { userAgent: request.header("user-agent"), ip: request.ip },
  );

  if (!registered) {
    return response.conflict({ error: "Email already registered" });
  }

  return response.successCreate(registered);
};
```

That's the whole flow. `usersRepository.create({...})` runs the schema validation (including `.email()`, `.min()`, etc. on each field), so you don't need a separate validation pass — see the `handle-seal-errors` topic of the `warlock-js-seal` skill for catching validation failures.

## Hash the password on the way in

Always pass `hashPassword(plain)` — never store the plain password. The `hashPassword` helper is `bcrypt`-based and async; the cost factor matches the framework default.

```ts
import { hashPassword, verifyPassword } from "@warlock.js/core";

const hash = await hashPassword("plaintext"); // store this
const ok = await verifyPassword("plaintext", hash); // compare on login
```

`authService.attemptLogin` already calls `verifyPassword` against the stored hash — you don't compare passwords manually.

## Schema enforcement

Define the password as `v.string().strongPassword(12)` (or similar) in your User schema so weak passwords are rejected at `create()` time:

```ts
const userSchema = v.object({
  email: v.string().email(),
  name: v.string().min(2).max(120),
  password: v.string().strongPassword(12), // 12+ chars, upper/lower/digit/symbol
  // status, role, etc.
});
```

But **don't return the password in the public output**:

```ts
@RegisterModel()
export class User extends Model<UserSchema> {
  public static table = "users";
  public static schema = userSchema;
  public static toJsonColumns = ["id", "email", "name", "created_at"]; // omit password
}
```

Without this, `JSON.stringify(user)` in your response leaks the hash.

## Email verification flow (extending registration)

Since 5.13 auth ships this. Declare `emailVerifiedAt: v.date().optional()` on the schema, then send the verification after creating the user:

```ts
import { authService, sendEmailVerification } from "@warlock.js/auth";

const user = await usersRepository.create({ ...data, password: await hashPassword(data.password) });

await sendEmailVerification(user); // hashed, single-use, 24h token via @warlock.js/notifications

const tokens = await authService.createTokenPair(user);
return response.successCreate({ user, tokens });
```

Gate routes that need a confirmed address with `requireVerifiedEmail()` after `authMiddleware`. See the `verify-email-and-reset-password` topic.

## Side effects via auth events

Hook post-registration logic:

```ts
import { authEvents } from "@warlock.js/auth";

authEvents.on("session.created", async (user, refreshToken, deviceInfo) => {
  if (user.get("created_at") > new Date(Date.now() - 5000)) {
    // freshly created in the last 5s — treat as registration
    await sendWelcomeEmail(user);
  }
});
```

Cleaner alternative: emit your own `user.registered` event from the service after `usersRepository.create`. Decouples auth-package events from your domain events.

## Things NOT to do

- Don't pass the plain password to `usersRepository.create()`. `await hashPassword(plain)` first.
- Don't return the user without `toJsonColumns` / `resource` shaping — the password hash will leak otherwise.
- Don't issue tokens before validating the user shape. `User.create` runs validation; let it throw on bad input before tokens get created.
- Don't run "send welcome email" inline in the controller. Push it to a queue or run it after-commit via the outbox pattern — see the `manage-transactions` topic of the `warlock-js-cascade` skill.

## See also

- The `handle-login-and-logout` topic — login flow (same `createTokenPair` step)
- The `manage-tokens` topic — token issuance internals
- The `define-model` topic of the `warlock-js-cascade` skill — `toJsonColumns` / `resource` for public output
