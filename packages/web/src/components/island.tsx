import { stringify } from "devalue";
import { createContext, createElement, useContext, type ComponentType } from "react";
import { useDocumentContext } from "./document-context";

export type IslandProps<Props extends object> = {
  name: string;
  component: ComponentType<Props>;
  props: Props;
  when?: "load" | "visible" | "idle";
};
const insideIsland = createContext(false);

/** An isolated React root on a document with config.hydrate=false and config.islands=true. */
export function Island<Props extends object>({
  name,
  component,
  props,
  when = "load",
}: IslandProps<Props>) {
  const document = useDocumentContext("Island");
  const nested = useContext(insideIsland);
  if (!document.islandModuleUrl) throw new Error("Island requires a page with islands enabled.");
  if (nested) throw new Error("Island cannot be rendered inside another Island.");
  if (!/^[a-zA-Z][\w-]*$/.test(name))
    throw new Error(`Invalid island name ${JSON.stringify(name)}.`);

  return createElement(
    "div",
    { "data-warlock-island": name, "data-props": stringify(props), "data-when": when },
    createElement(insideIsland.Provider, { value: true }, createElement(component, props)),
  );
}
