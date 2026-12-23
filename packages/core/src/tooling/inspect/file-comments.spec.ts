import { parseSync } from "oxc-parser";
import { describe, expect, it } from "vitest";
import { readFileHeader } from "./file-comments";

function headerOf(source: string) {
  const parsed = parseSync("file.ts", source);

  return readFileHeader(source, parsed.comments, parsed.program.body[0]?.start ?? source.length);
}

describe("readFileHeader", () => {
  it("keeps the whole description beside its first sentence", () => {
    const header = headerOf(`/**
 * Writes the session cookies after a login.
 *
 * No response sends \`Clear-Site-Data\`.
 *
 * @feature auth
 */
export const write = () => {};
`);

    expect(header).toEqual({
      about: "Writes the session cookies after a login.",
      text: "Writes the session cookies after a login. No response sends `Clear-Site-Data`.",
      tags: { feature: ["auth"] },
    });
  });

  it("has no text when the description is one sentence", () => {
    expect(headerOf("/** Builds the thing. */\nexport const a = 1;\n")).toEqual({
      about: "Builds the thing.",
      tags: {},
    });
  });

  it("takes the text of a summary tag when there is no description", () => {
    const header = headerOf(
      "/**\n * @fileoverview The overview. And more.\n */\nexport const a = 1;\n",
    );

    expect(header.about).toBe("The overview.");
    expect(header.text).toBe("The overview. And more.");
  });

  it("cuts a long description at a word, at 1000 characters at most", () => {
    const header = headerOf(`/** Start. ${"word ".repeat(600)}*/\nexport const a = 1;\n`);

    expect(header.text?.length).toBeLessThanOrEqual(1000);
    expect(header.text?.endsWith("word")).toBe(true);
  });
});
