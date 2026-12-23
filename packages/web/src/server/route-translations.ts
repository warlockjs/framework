import type { Keywords } from "@mongez/localization";
import { createHash } from "node:crypto";

import type { RouteLocaleManifest } from "../build/build-route-locale-manifest";
import { borrowKeywords } from "../translations/delivery";
import {
  deliverTranslations,
  type DeliveredTranslations,
  type TranslationDelivery,
} from "./translation-delivery";

/**
 * The immutable locale table selected for one server render. It is deliberately
 * independent of @mongez/localization's process-wide registry.
 */
export type RouteTranslations = {
  readonly locale: string;
  readonly keywords: Readonly<Keywords>;
  /** Selected copy identity used to keep cached responses current after JSON edits. */
  readonly revision: string;
  /**
   * What the hydration payload carries for this page: the pruned dictionary and
   * the shared-table reference. Absent when no delivery was configured, in which
   * case the payload carries {@link keywords} as it always did.
   */
  readonly delivered?: DeliveredTranslations;
};

export type RouteTranslationsResolver = (sourceFile: string, locale: string) => RouteTranslations;

function copyAndFreeze(value: unknown): unknown {
  if (typeof value !== "object" || value === null) return value;

  const copy: Record<string, unknown> = Object.create(null);
  for (const [key, child] of Object.entries(value)) copy[key] = copyAndFreeze(child);

  return Object.freeze(copy);
}

/**
 * Makes request-local translation snapshots from the static route-locale
 * manifest. No manifest means the existing, registry-backed localization mode
 * remains in force. Snapshots are cached by source and locale so one request
 * can hand the same immutable identity to its document and payload paths.
 */
export function createRouteTranslationsResolver(
  manifest: RouteLocaleManifest | undefined,
  delivery?: TranslationDelivery,
): RouteTranslationsResolver | undefined {
  if (manifest === undefined) return undefined;

  const snapshots = new Map<string, RouteTranslations>();

  return (sourceFile, locale) => {
    const page = manifest.pages[sourceFile];
    if (page === undefined) {
      throw new Error(
        `Route translations have no manifest entry for source ${JSON.stringify(sourceFile)}.`,
      );
    }

    const own = page.translationsByLocale[locale];
    if (own === undefined) {
      throw new Error(
        `Route translations for source ${JSON.stringify(sourceFile)} have no locale ${JSON.stringify(locale)}.`,
      );
    }

    const key = `${sourceFile}\u0000${locale}`;
    const existing = snapshots.get(key);
    if (existing !== undefined) return existing;

    const keywords =
      delivery === undefined
        ? own
        : borrowKeywords(own, {
            sources: manifest.sources,
            pageFile: sourceFile,
            locale,
            usage: delivery.usageFor(sourceFile),
            sharedGroups: delivery.sharedGroups,
          });

    const frozen = copyAndFreeze(keywords) as Readonly<Keywords>;
    const snapshot: RouteTranslations = Object.freeze({
      locale,
      keywords: frozen,
      revision: createHash("sha256").update(JSON.stringify(keywords)).digest("hex"),
      ...(delivery === undefined
        ? {}
        : { delivered: deliverTranslations(delivery, sourceFile, locale, frozen) }),
    });
    snapshots.set(key, snapshot);

    return snapshot;
  };
}
