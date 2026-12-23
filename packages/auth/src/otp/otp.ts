import type { ChildModel } from "@warlock.js/cascade";
import { log } from "@warlock.js/logger";
import type { Request } from "@warlock.js/core";
import { createHmac, randomBytes, randomInt } from "node:crypto";
import type { OtpMessage, OtpSender } from "../contracts/providers";
import type { DeviceInfo, LoginResult } from "../contracts/types";
import { InvalidOneTimeTokenError } from "../errors/invalid-one-time-token.error";
import type { Auth } from "../models/auth.model";
import { authConfig } from "../services/auth-config";
import { authEvents } from "../services/auth-events";
import { authService } from "../services/auth.service";
import { runInBackground } from "../services/background-work";
import { oneTimeTokenModel } from "../services/one-time-tokens";
import { loadOptionalPeer } from "../services/optional-peer";
import { safeEqual } from "../utils/safe-equal";

/** The slice of `@warlock.js/notifications` OTP delivery uses (an optional peer). */
type NotifyModule = {
  notify: {
    channel: (name: string) => { send: (to: string, payload: unknown) => Promise<unknown> };
  };
};

const CODE_PATTERN = /^\d{6}$/;

/** Which account attribute an identifier is matched against. */
export type OtpIdentifierOptions = {
  /**
   * User attribute holding the identifier, when it is not the configured one.
   * Set it in code (`"email"`), never from request input.
   * @default auth.otp.phoneField
   */
  identifierField?: string;
};

/** One error for every rejection: unknown account, no code, wrong, expired, used, over the cap. */
function invalidCode(): InvalidOneTimeTokenError {
  return new InvalidOneTimeTokenError("Invalid or expired code.");
}

/**
 * Keyed hash of a code. A plain SHA-256 of a 6-digit code is reversed by
 * trying all million values, so the MAC key (derived from the access-token
 * secret) is what keeps a leaked table useless. `salt` makes each stored
 * value unique.
 */
function macCode(user: Auth, identifier: string, salt: string, code: string): string {
  const key = createHmac("sha256", authConfig.accessToken.secret())
    .update("@warlock.js/auth:otp")
    .digest();

  return createHmac("sha256", key)
    .update(`${salt}:${user.userType}:${user.id}:${identifier}:${code}`)
    .digest("base64url");
}

/** Stored form: `<salt>.<mac>` — 16 + 1 + 43 chars, inside the 64-char `token_hash` column. */
function storedCodeHash(user: Auth, identifier: string, code: string): string {
  const salt = randomBytes(12).toString("base64url");

  return `${salt}.${macCode(user, identifier, salt, code)}`;
}

function codeMatches(user: Auth, identifier: string, stored: string, code: string): boolean {
  const [salt, mac] = stored.split(".");

  return !!salt && !!mac && safeEqual(mac, macCode(user, identifier, salt, code));
}

function findByIdentifier<T extends Auth>(
  Model: ChildModel<T>,
  identifier: string,
  options: OtpIdentifierOptions,
): Promise<T | null> {
  const field = options.identifierField ?? authConfig.otp.phoneField();

  return Model.first({ [field]: identifier }) as Promise<T | null>;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Resolve how a code is sent: `auth.otp.send`, else the app's notifications
 * channel. Resolved BEFORE the user lookup, so a missing notifications package
 * fails identically for known and unknown phones.
 */
async function resolveDelivery(channel: string): Promise<OtpSender> {
  const custom = authConfig.otp.send();

  if (custom) return custom;

  const { notify } = await loadOptionalPeer<NotifyModule>(
    "@warlock.js/notifications",
    "notifications",
  );

  return (to, message, channelName) =>
    notify.channel(channelName).send(
      to,
      channelName === "mail"
        ? {
            ...message,
            subject: "Your verification code",
            text: message.body,
            html: `<p>${escapeHtml(message.body)}</p>`,
          }
        : message,
    );
}

/**
 * Send a 6-digit code to the account whose identifier field equals
 * `identifier`, through the notifications channel named by `options.channel` /
 * `auth.otp.channel` (default `"sms"`). The field is `options.identifierField`,
 * else `auth.otp.phoneField` (default `phone`). The `mail` channel receives a
 * subject, text and HTML; any other channel receives `{ body, code, expiresAt }`
 * and the app registers it (auth ships no SMS/WhatsApp driver).
 *
 * The code is stored only as a keyed hash in `one_time_tokens` (purpose
 * `otp`), expires after `auth.otp.expiresIn` (default 5m), and replaces any
 * earlier unused code. **Anti-enumeration:** an unknown identifier resolves the
 * same way and sends nothing, and the lookup, the code writes and the delivery
 * run in the background so the response time does not reveal a known account. A
 * failure is logged and emitted as `otp.deliveryFailed`; set
 * `auth.otp.awaitDelivery: true` to wait for all of it (and receive its error)
 * instead. Throttle the route with `otpRequestThrottleMiddleware()`.
 *
 * @example
 * await requestOtp(User, "person@example.com", { channel: "mail", identifierField: "email" });
 *
 * @throws AuthProviderSdkMissingError when `@warlock.js/notifications` is not
 *   installed and no `auth.otp.send` is configured.
 */
export async function requestOtp<T extends Auth>(
  Model: ChildModel<T>,
  identifier: string,
  options: OtpIdentifierOptions & { channel?: string } = {},
): Promise<void> {
  const channel = options.channel ?? authConfig.otp.channel();
  const deliver = await resolveDelivery(channel);

  if (typeof identifier !== "string" || identifier.length === 0) return;

  let user: T | null = null;

  const issueAndDeliver = async (): Promise<void> => {
    user = await findByIdentifier(Model, identifier, options);

    if (!user) return;

    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    const expiresAt = new Date(Date.now() + authConfig.otp.expiresInMs());
    const TokenModel = oneTimeTokenModel();

    await TokenModel.invalidateActiveFor(user, "otp");
    await TokenModel.issue(user, "otp", storedCodeHash(user, identifier, code), expiresAt);

    const message: OtpMessage = { body: authConfig.otp.message(code), code, expiresAt };

    await deliver(identifier, message, channel);
  };

  if (authConfig.otp.awaitDelivery()) {
    await issueAndDeliver();

    return;
  }

  // The lookup, the code writes and the delivery all run after the response,
  // so a known and an unknown account answer in the same time.
  runInBackground(() =>
    issueAndDeliver().catch((error: unknown) => {
      log.error("auth", "otp", error);

      if (user) authEvents.emit("otp.deliveryFailed", user, error);
    }),
  );
}

/**
 * Check a code and use it up WITHOUT signing anyone in: no tokens, no session,
 * no login events, and `auth.canAuthenticate` is not asked. Resolves to the
 * account. Use it to confirm an address or a sensitive action.
 *
 * `identifier` must be the value the code was sent to. Each check first counts
 * an attempt atomically; once `auth.otp.maxAttempts` (default 5) have been
 * counted the code is invalidated, so it is compared at most that many times
 * even under concurrent guesses. A correct code is consumed single-use.
 * Throttle the route with `otpVerifyThrottleMiddleware()`.
 *
 * @example
 * const user = await consumeOtp(User, email, code, { identifierField: "email" });
 *
 * @throws InvalidOneTimeTokenError (400, EC008) — the same for an unknown
 *   account, a wrong, expired, used or exhausted code.
 */
export async function consumeOtp<T extends Auth>(
  Model: ChildModel<T>,
  identifier: string,
  code: string,
  options: OtpIdentifierOptions = {},
): Promise<T> {
  if (typeof identifier !== "string" || identifier.length === 0) throw invalidCode();
  if (typeof code !== "string" || !CODE_PATTERN.test(code)) throw invalidCode();

  const user = await findByIdentifier(Model, identifier, options);

  if (!user) throw invalidCode();

  const row = await oneTimeTokenModel().findActiveFor(user, "otp");

  if (!row || row.isConsumed || row.isExpired) throw invalidCode();

  if (!(await row.recordAttempt(authConfig.otp.maxAttempts()))) {
    await row.consumeIfActive();

    throw invalidCode();
  }

  if (!codeMatches(user, identifier, String(row.get("token_hash") ?? ""), code)) {
    throw invalidCode();
  }

  if (!(await row.consumeIfActive())) throw invalidCode();

  return user;
}

/**
 * {@link consumeOtp}, then log the user in through `authService.completeLogin` —
 * the same outcome as password login.
 *
 * Pass the `request` so `auth.canAuthenticate` receives it.
 *
 * @throws InvalidOneTimeTokenError (400, EC008) — see {@link consumeOtp}.
 */
export async function verifyOtp<T extends Auth>(
  Model: ChildModel<T>,
  identifier: string,
  code: string,
  deviceInfo?: DeviceInfo,
  request?: Request,
  options: OtpIdentifierOptions = {},
): Promise<LoginResult<T>> {
  const user = await consumeOtp(Model, identifier, code, options);

  return authService.completeLogin(user, deviceInfo, { via: "otp", request });
}
