import { parse } from "devalue";
import { createElement, type ComponentType } from "react";
import { hydrateRoot } from "react-dom/client";

export function renderIsland(node: HTMLElement, component: ComponentType<any>): void {
  hydrateRoot(node, createElement(component, parse(node.dataset.props!)));
}
