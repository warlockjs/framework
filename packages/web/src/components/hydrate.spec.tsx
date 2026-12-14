import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { build } from "esbuild";
import { renderToString } from "react-dom/server";
import { expect, it } from "vitest";
import { SelectiveHydrationDocument } from "./__fixtures__/selective-hydration";

it("renders the section's content into the initial HTML", () => {
  const html = renderToString(<SelectiveHydrationDocument />);
  expect(html).toContain('id="visible"');
  expect(html).toContain('id="idle"');
  expect(html).toContain('id="keyboard"');
  expect(html).not.toContain('data-hydrated="true"');
});

it.skipIf(!existsSync(chromium.executablePath()))(
  "keeps SSR content, schedules hydration, and handles the first interaction in Chromium",
  async () => {
    const packageRoot = fileURLToPath(new URL("../../", import.meta.url));
    const result = await build({
      bundle: true,
      write: false,
      format: "iife",
      jsx: "automatic",
      define: { "process.env.NODE_ENV": '"production"' },
      stdin: {
        resolveDir: packageRoot,
        loader: "tsx",
        contents: `
          import { StrictMode } from "react";
          import { hydrateRoot } from "react-dom/client";
          import { SelectiveHydrationDocument } from "./src/components/__fixtures__/selective-hydration";

          const idle = new Map();
          let id = 0;
          window.requestIdleCallback = (callback) => (idle.set(++id, callback), id);
          window.cancelIdleCallback = (key) => idle.delete(key);
          window.addEventListener("test-idle", () => {
            for (const [key, callback] of idle) {
              idle.delete(key);
              callback();
            }
          });

          hydrateRoot(document, <StrictMode><SelectiveHydrationDocument /></StrictMode>, {
            onRecoverableError: (error) => console.error(error),
          });
        `,
      },
    });

    const browser = await chromium.launch({ executablePath: chromium.executablePath() });
    try {
      const page = await browser.newPage();
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
      });

      await page.setContent(renderToString(<SelectiveHydrationDocument />));
      await page.evaluate(result.outputFiles[0]!.text);
      await page.locator("#outside[data-hydrated]").waitFor();
      await page.locator("#visible:not([data-hydrated])").waitFor();
      await page.locator("#idle:not([data-hydrated])").waitFor();

      // A synthesized click does not supply pointer or focus priming events.
      await page.locator("#click").evaluate((button: HTMLButtonElement) => button.click());
      await page.locator("#click", { hasText: "click 1" }).waitFor();
      await page.locator("#nested:not([data-hydrated])").waitFor();
      await page.locator("#nested").evaluate((button: HTMLButtonElement) => button.click());
      await page.locator("#nested", { hasText: "nested 1" }).waitFor();
      await page.locator("#keyboard").focus();
      await page.keyboard.press("Enter");
      await page.locator("#keyboard", { hasText: "keyboard 1" }).waitFor();
      await page.locator("#visible").scrollIntoViewIfNeeded();
      await page.locator("#visible[data-hydrated]").waitFor();

      // A parent update must leave the server node present and then apply new props.
      await page
        .locator("#updates")
        .evaluate((button) => button.setAttribute("data-server-node", "true"));
      await page.locator("#update").click();
      await page.locator("#updates[data-server-node]", { hasText: "updated 0" }).waitFor();
      await page.locator("#add").click();
      await page.locator("#mounted[data-hydrated]").waitFor();
      await page.locator("#idle:not([data-hydrated])").waitFor();
      await page.evaluate(() => window.dispatchEvent(new Event("test-idle")));
      await page.locator("#idle[data-hydrated]").waitFor();
      expect(errors).toEqual([]);
    } finally {
      await browser.close();
    }
  },
  15_000,
);
