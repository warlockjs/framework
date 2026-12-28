/** Switches the visitor's language and returns the new direction. */
import { type Request, type RequestHandler } from "@warlock.js/core";
import { localeSchema, type LocaleSchema } from "../schema/locale.schema";

/** POST /api/locale — persists the visitor's locale preference in a cookie. */
export const localeController: RequestHandler<Request<LocaleSchema>> = async ({
  request,
  response,
}) => {
  const { locale } = request.validated();

  response.cookie("locale", locale, { raw: true, path: "/" });

  return response.success({ locale });
};

localeController.validation = { schema: localeSchema };

localeController.responseSchema = {
  200: { body: { locale: "string" } },
  422: { body: { error: { code: "string", message: "string" }, requestId: "string" } },
  500: { body: { error: { code: "string", message: "string" }, requestId: "string" } },
};
