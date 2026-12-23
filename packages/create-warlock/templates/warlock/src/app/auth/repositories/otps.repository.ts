/** Reads and writes one-time codes. */
import { RepositoryManager } from "@warlock.js/core";
import { OTP } from "../models/otp";
import type { OTPType } from "../utils/types";

class OtpsRepository extends RepositoryManager<OTP> {
  public source = OTP;

  // Codes are secrets and change on every attempt, so they are never cached.
  protected isCacheable = false;

  /** The unused code of a target, matching all three columns exactly. */
  public findUnused(target: string, type: OTPType): Promise<OTP | null> {
    return this.newQuery().where({ target, type, usedAt: null }).first();
  }

  /** Remove a target's unused codes in one statement, without loading them. */
  public deleteUnused(target: string, type: OTPType): Promise<number> {
    return OTP.delete({ target, type, usedAt: null });
  }

  /** Every code whose expiry has passed. */
  public listExpired(): Promise<OTP[]> {
    return this.newQuery().where("expiresAt", "<", new Date()).get();
  }
}

export const otpsRepository = new OtpsRepository();
