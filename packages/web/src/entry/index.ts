import { localeRouting, pages, strictMode } from "virtual:warlock/pages";
import { startHydration } from "./start-hydration";

// Keep the app's generated registry in the entry and pass it to the shared runtime.
startHydration(pages, localeRouting, strictMode);
