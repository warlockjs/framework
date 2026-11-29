import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function template(file: string): string {
  return readFileSync(
    fileURLToPath(new URL(`../templates/warlock/${file}`, import.meta.url)),
    "utf8",
  );
}

describe("starter page cache config", () => {
  it("names the deployment from PAGE_CACHE_NAMESPACE, defaulting to the app name and environment", () => {
    const config = template("src/config/pageCache.ts");

    expect(config).toContain(
      'env("PAGE_CACHE_NAMESPACE") || `${env("APP_NAME", "store")}-${env("NODE_ENV", "development")}`',
    );
    expect(config).toMatch(/^export default pageCacheConfigurations;$/m);
  });

  it("documents PAGE_CACHE_NAMESPACE, empty, in the example env file", () => {
    expect(template(".env.example")).toMatch(/^PAGE_CACHE_NAMESPACE=$/m);
  });
});
