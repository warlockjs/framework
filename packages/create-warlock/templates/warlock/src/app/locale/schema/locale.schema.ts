/** Validates the payload that switches the language. */
import { v, type Infer } from "@warlock.js/seal";
import { localeCodes } from "@shared/locales";

export const localeSchema = v.object({
  locale: v.string().in([...localeCodes]),
});

export type LocaleSchema = Infer.Output<typeof localeSchema>;
