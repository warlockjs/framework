import { describe, expect, it, afterEach, afterAll } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prerenderPages, validatePrerender } from "./prerender";

const root = await mkdtemp(join(tmpdir(), "warlock-static-"));
const options = { origin: "https://site.test", paths: ["/", "/blog/first"] };
afterEach(async () => {
  await rm(join(root, "static"), { recursive: true, force: true });
});
afterAll(() => rm(root, { recursive: true, force: true }));

describe("production prerender", () => {
  it.each([
    "section",
    "/../../secret",
    "/posts?limit=1",
    "//external",
    "/posts/",
    "/%2e%2e",
    "/a\\b",
  ])("rejects ambiguous filename %s", (path) => {
    expect(() => validatePrerender({ ...options, paths: [path] })).toThrow("paths");
  });
  it("requires a plain origin, unique page names and boolean CSS opt-in", () => {
    expect(() => validatePrerender({ ...options, origin: "https://site.test/path" })).toThrow(
      "origin",
    );
    expect(() => validatePrerender({ ...options, paths: ["/", "/"] })).toThrow("unique");
    expect(() => validatePrerender({ ...options, criticalCss: 42 as never })).toThrow(
      "criticalCss",
    );
  });
  it("uses the built entry under the web role, checks the response and writes public files", async () => {
    await writeFile(
      join(root, "test.mjs"),
      `
      const build=globalThis[Symbol.for("warlock.web.prerender")];
      build.server={async inject({headers,url}){
        if(!build.https||headers.host!=="site.test"||process.env.WARLOCK_ROLES!=="web") throw Error("wrong context");
        const body="<html>"+url+"</html>";
        build.record={key:url,entry:{body,status:200},htmlOnly:true,tags:["site"],expiresAt:Date.now()+60000};
        return {body,statusCode:200,headers:{"cache-control":"public, max-age=60","content-type":"text/html"}};
      }};
    `,
    );
    await prerenderPages(root, root, "test.mjs", options);
    expect(await readFile(join(root, "static/index.html"), "utf8")).toContain("<html>/</html>");
    expect(await readFile(join(root, "static/blog/first/index.html"), "utf8")).toContain(
      "/blog/first",
    );
    expect(JSON.parse(await readFile(join(root, "prerender.json"), "utf8"))).toHaveLength(2);
  });
  it.each(["set-cookie", "private", "redirect", "ineligible"])(
    "fails closed for %s",
    async (reason) => {
      await writeFile(
        join(root, "test.mjs"),
        `
      const state=globalThis[Symbol.for("warlock.web.prerender")];
      state.server={async inject(){
        if("${reason}"!=="ineligible")state.record={entry:{body:"response"}};
        return {body:"response",statusCode:${reason === "redirect" ? 302 : 200},headers:${JSON.stringify({ "content-type": "text/html", "cache-control": reason === "private" ? "private" : "public, max-age=4", ...(reason === "set-cookie" ? { "set-cookie": "sample=1" } : {}) })}};
      }};
    `,
      );
      await expect(prerenderPages(root, root, "test.mjs", options)).rejects.toThrow(
        "Cannot prerender",
      );
      await expect(readFile(join(root, "static/index.html"))).rejects.toThrow();
    },
  );
});
