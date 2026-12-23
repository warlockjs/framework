import { migrate, Model } from "@warlock.js/cascade";
import { v } from "@warlock.js/seal";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { authMigrations } from "../../../src/models";
import { authService } from "../../../src/services/auth.service";
import type { HardeningSuiteOptions } from "./hardening-suite";
import type { LocalDatabaseHarness } from "../helpers/local-database-harness";

/**
 * Concurrent renewals on a real Postgres. Renewal runs in a SERIALIZABLE
 * transaction, and PostgreSQL's predicate locks cover whole index pages, which
 * hold rows of unrelated users, so renewals of different users abort one
 * another and are retried.
 *
 * Called from the Postgres entry file, after the hardening suite: both use the
 * same tables of one database, so they must not run in parallel files.
 */

class ItestUser extends Model {
  public static table = "auth_itest_users";

  public static schema = v.object({ email: v.string().optional() });

  public get userType(): string {
    return "user";
  }
}

const ItestUserMigration = migrate(ItestUser, {
  name: "authItestUser",
  up() {
    this.createTableIfNotExists();
    this.primaryUuid();
    this.string("email", 255).nullable();
    this.timestamps();
  },
  down() {
    this.dropTableIfExists();
  },
});

const TABLES = [
  "access_tokens",
  "auth_token_families",
  "refresh_tokens",
  "one_time_tokens",
  "provider_accounts",
  "passkey_credentials",
  ItestUser.table,
];
const USERS = 20;
const ROUNDS = 3;
const DUPLICATES = 5;

export function defineRenewalConcurrencySuite(label: string, options: HardeningSuiteOptions): void {
  describe.skipIf(!options.available)(`${label} — concurrent session renewal`, () => {
    let harness: LocalDatabaseHarness;

    beforeAll(async () => {
      harness = await options.start();
      await harness.migrateFresh(TABLES, [...authMigrations, ItestUserMigration]);
    });

    afterAll(async () => {
      await harness?.stop();
    });

    beforeEach(async () => {
      await harness.truncate(TABLES);
      Object.assign(options.configValues, {
        "auth.userType.user": ItestUser,
        "auth.accessToken.secret": "integration-secret-of-at-least-32-bytes",
      });
    });

    async function signIn(email: string): Promise<string> {
      const user = await ItestUser.create({ email });
      const pair = await authService.createTokenPair(user as never);

      return pair.refreshToken!.token;
    }

    it(`renews ${USERS} different users at the same instant without a failure`, async () => {
      for (let round = 0; round < ROUNDS; round++) {
        const tokens: string[] = [];

        for (let index = 0; index < USERS; index++) {
          tokens.push(await signIn(`user-${round}-${index}@example.com`));
        }

        const pairs = await Promise.all(
          tokens.map((token) => authService.renewAutomaticSession(token, "user")),
        );

        expect(pairs.every((pair) => pair?.refreshToken)).toBe(true);
        expect(new Set(pairs.map((pair) => pair!.refreshToken!.token)).size).toBe(USERS);
      }

      const families = await harness.rows("auth_token_families");
      const refreshTokens = await harness.rows("refresh_tokens");

      // One committed rotation each: retried attempts left nothing behind.
      expect(families).toHaveLength(USERS * ROUNDS);
      expect(families.every((family) => family.revision === 1 && !family.revoked_at)).toBe(true);
      expect(refreshTokens).toHaveLength(USERS * ROUNDS * 2);
      expect(refreshTokens.filter((token) => !token.revoked_at)).toHaveLength(USERS * ROUNDS);
    });

    it("gives duplicate renewals of one session the same new pair", async () => {
      const token = await signIn("ada@example.com");

      const pairs = await Promise.all(
        Array.from({ length: DUPLICATES }, () => authService.renewAutomaticSession(token, "user")),
      );

      expect(new Set(pairs.map((pair) => pair?.refreshToken?.token)).size).toBe(1);
      expect(pairs[0]?.refreshToken?.token).toBeTruthy();
      expect(await harness.rows("refresh_tokens")).toHaveLength(2);
    });

    it("still treats a reused refresh token as a replay and revokes the family", async () => {
      const token = await signIn("ada@example.com");

      const pairs = await Promise.all(
        Array.from({ length: DUPLICATES }, () => authService.refreshTokens(token)),
      );

      expect(pairs.filter(Boolean)).toHaveLength(1);

      const [family] = await harness.rows("auth_token_families");
      const refreshTokens = await harness.rows("refresh_tokens");

      expect(family.revoked_at).toBeTruthy();
      expect(refreshTokens.every((row) => row.revoked_at)).toBe(true);
      expect(await harness.rows("access_tokens")).toHaveLength(0);
    });
  });
}
