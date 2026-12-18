import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { fallbackMetrics, fallbackOverrides } from "./fallback";
import { parseStretch, prepareFonts } from "./prepare-fonts";
import { readFontMetrics } from "./read-metrics";
import { normalizeWidth, readWidthAxis } from "./variation-metrics";
import type { WebFont } from "./types";

const staticFont = readFileSync(new URL("./fixtures/web-font-fixture.ttf", import.meta.url));

function tablesOf(ttf: Buffer): Map<string, Buffer> {
  const tables = new Map<string, Buffer>();

  for (let i = 0; i < ttf.readUInt16BE(4); i++) {
    const record = 12 + i * 16;
    const offset = ttf.readUInt32BE(record + 8);

    tables.set(
      ttf.toString("ascii", record, record + 4),
      Buffer.from(ttf.subarray(offset, offset + ttf.readUInt32BE(record + 12))),
    );
  }

  return tables;
}

function sfnt(tables: Map<string, Buffer>): Buffer {
  const entries = [...tables].sort(([a], [b]) => (a < b ? -1 : 1));
  const header = Buffer.alloc(12 + entries.length * 16);
  let offset = header.length;
  const bodies: Buffer[] = [];

  header.writeUInt32BE(0x00010000, 0);
  header.writeUInt16BE(entries.length, 4);
  entries.forEach(([tag, table], index) => {
    const record = 12 + index * 16;
    const padded = Buffer.concat([table, Buffer.alloc((4 - (table.length % 4)) % 4)]);

    header.write(tag, record, "ascii");
    header.writeUInt32BE(offset, record + 8);
    header.writeUInt32BE(table.length, record + 12);
    bodies.push(padded);
    offset += padded.length;
  });

  return Buffer.concat([header, ...bodies]);
}

const u16 = (...values: number[]) => {
  const buffer = Buffer.alloc(values.length * 2);

  values.forEach((value, index) => buffer.writeInt16BE(value, index * 2));

  return buffer;
};
const u32 = (value: number) => {
  const buffer = Buffer.alloc(4);

  buffer.writeUInt32BE(value);

  return buffer;
};
const f2dot14 = (value: number) => Math.round(value * 16384);

/** An ItemVariationStore with one data set over the regions (peak at +1) and, optionally, (peak at -1). */
function store(regions: readonly (readonly [number, number, number])[], rows: number[][]): Buffer {
  const regionList = Buffer.concat([
    u16(1, regions.length),
    ...regions.map(([start, peak, end]) => u16(f2dot14(start), f2dot14(peak), f2dot14(end))),
  ]);
  const data = Buffer.concat([
    u16(rows.length, regions.length, regions.length),
    u16(...regions.map((_, index) => index)),
    ...rows.map((row) => u16(...row)),
  ]);
  const header = Buffer.concat([u16(1), u32(12), u16(1), u32(12 + regionList.length)]);

  return Buffer.concat([header, regionList, data]);
}

/**
 * The OFL fixture, turned into a variable font by adding the tables a real one
 * ships: `fvar` (one axis, 75..100..125), `HVAR` (advances grow 25% at 125 and
 * shrink 25% at 75), and optionally `MVAR` (the ascender gains 100 units at 125).
 */
function variableFont(
  options: { tag?: string; hvar?: boolean; mvar?: boolean; avar?: Buffer } = {},
): Buffer {
  const tables = tablesOf(staticFont);
  const maxp = tables.get("maxp")!;
  const hhea = tables.get("hhea")!;
  const hmtx = tables.get("hmtx")!;
  const glyphs = maxp.readUInt16BE(4);
  const metricCount = hhea.readUInt16BE(34);
  const advance = (glyph: number) => hmtx.readUInt16BE(Math.min(glyph, metricCount - 1) * 4);
  const fvar = Buffer.alloc(16 + 20);

  fvar.writeUInt16BE(1, 0);
  fvar.writeUInt16BE(16, 4);
  fvar.writeUInt16BE(2, 6);
  fvar.writeUInt16BE(1, 8);
  fvar.writeUInt16BE(20, 10);
  fvar.write(options.tag ?? "wdth", 16, "ascii");
  fvar.writeInt32BE(75 * 65536, 20);
  fvar.writeInt32BE(100 * 65536, 24);
  fvar.writeInt32BE(125 * 65536, 28);
  tables.set("fvar", fvar);

  if (options.hvar !== false) {
    const rows = Array.from({ length: glyphs }, (_, glyph) => {
      const delta = Math.round(advance(glyph) * 0.25);

      return [delta, -delta];
    });

    tables.set(
      "HVAR",
      Buffer.concat([
        u16(1, 0),
        u32(20),
        u32(0),
        u32(0),
        u32(0),
        store(
          [
            [0, 1, 1],
            [-1, -1, 0],
          ],
          rows,
        ),
      ]),
    );
  }

  if (options.mvar) {
    tables.set(
      "MVAR",
      Buffer.concat([
        u16(1, 0, 0, 8, 1, 20),
        Buffer.from("hasc", "ascii"),
        u16(0, 0),
        store([[0, 1, 1]], [[100]]),
      ]),
    );
  }

  if (options.avar) tables.set("avar", options.avar);

  return sfnt(tables);
}

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

function app(font: Buffer) {
  const root = mkdtempSync(path.join(os.tmpdir(), "web-fonts-stretch-"));

  directories.push(root);
  mkdirSync(path.join(root, "src/fonts"), { recursive: true });
  writeFileSync(path.join(root, "src/fonts/wide.ttf"), font);
  copyFileSync(
    new URL("./fixtures/web-font-fixture.woff2", import.meta.url),
    path.join(root, "src/fonts/static.woff2"),
  );

  return root;
}

const declare = (file: string, stretch?: string): WebFont => ({
  family: "Wide",
  variable: "--font-wide",
  fallback: "Arial",
  files: [{ path: file, ...(stretch === undefined ? {} : { stretch }) }],
});

/** The `size-adjust` of the generated fallback face, as the stylesheet spells it. */
const sizeAdjust = (css: string) => /size-adjust:([\d.]+%)/.exec(css)?.[1];

describe("font-stretch descriptor", () => {
  it("is absent when no stretch is declared", () => {
    const { css } = prepareFonts(app(variableFont()), [declare("src/fonts/wide.ttf")]);

    expect(css).not.toContain("font-stretch");
  });

  it.each([
    ["125%", "125%"],
    ["75% 125%", "75% 125%"],
    ["  87.5%  ", "87.5%"],
    ["75%   125%", "75% 125%"],
  ])("writes %j on the face and on its fallback", (stretch, descriptor) => {
    const { css } = prepareFonts(app(variableFont()), [declare("src/fonts/wide.ttf", stretch)]);

    expect(css.match(new RegExp(`font-stretch:${descriptor};`, "g"))).toHaveLength(2);
    expect(css).toContain(`font-weight:400;font-style:normal;font-stretch:${descriptor};`);
  });

  it.each([
    "",
    "125",
    "125 %",
    "wide",
    "expanded",
    "0%",
    "-5%",
    "1001%",
    "125% 75%",
    "75% 100% 125%",
    "75%-125%",
    "calc(100%)",
    "100%; } body { color: red",
  ])("rejects %j, naming the field and the file", (stretch) => {
    expect(() =>
      prepareFonts(app(variableFont()), [declare("src/fonts/wide.ttf", stretch)]),
    ).toThrow(`Invalid font stretch for src/fonts/wide.ttf: ${JSON.stringify(stretch)}`);
  });

  it("rejects a value that is not a string, such as one read from JSON", () => {
    expect(() => parseStretch(125, "wide.ttf")).toThrow("Invalid font stretch for wide.ttf: 125");
  });

  it("measures a single value as declared and a range at 100% held inside it", () => {
    expect(parseStretch("125%", "f").measured).toBe(125);
    expect(parseStretch("75% 125%", "f").measured).toBe(100);
    expect(parseStretch("110% 125%", "f").measured).toBe(110);
    expect(parseStretch("50% 90%", "f").measured).toBe(90);
  });

  it("keeps a static face's fallback metrics whatever width it declares", () => {
    const root = app(variableFont());
    const plain = prepareFonts(root, [declare("src/fonts/static.woff2")]).css;
    const wide = prepareFonts(root, [declare("src/fonts/static.woff2", "125%")]).css;

    expect(sizeAdjust(wide)).toBe(sizeAdjust(plain));
    expect(wide).toContain("font-stretch:125%");
  });

  it("carries the stylesheet text in the document next to its URL", () => {
    const result = prepareFonts(app(variableFont()), [declare("src/fonts/wide.ttf", "125%")]);

    expect(result.document.css).toBe(result.css);
    expect(result.assets.get(result.document.stylesheetUrl.slice(1))).toBe(result.css);
  });
});

describe("fallback metrics at a declared width", () => {
  const baseline = readFontMetrics(variableFont());

  it("reads the default instance when no width is asked for, or the default width", () => {
    expect(baseline.xWidthAvg).toBe(913);
    expect(baseline.stretch).toBeUndefined();
    expect(readFontMetrics(variableFont(), { stretch: 100 })).toEqual(baseline);
  });

  it("measures advances through HVAR at 125 and at 75", () => {
    const wide = readFontMetrics(variableFont(), { stretch: 125 });
    const narrow = readFontMetrics(variableFont(), { stretch: 75 });

    expect(wide.stretch).toBe(125);
    expect(wide.xWidthAvg).toBeGreaterThan(913 * 1.24);
    expect(wide.xWidthAvg).toBeLessThan(913 * 1.26);
    expect(narrow.xWidthAvg).toBeGreaterThan(913 * 0.74);
    expect(narrow.xWidthAvg).toBeLessThan(913 * 0.76);
  });

  it("interpolates between the default and the extreme", () => {
    const half = readFontMetrics(variableFont(), { stretch: 112.5 });

    expect(half.xWidthAvg).toBeGreaterThan(913 * 1.12);
    expect(half.xWidthAvg).toBeLessThan(913 * 1.13);
  });

  it("holds a width outside the axis inside its range", () => {
    const beyond = readFontMetrics(variableFont(), { stretch: 200 });

    expect(beyond.stretch).toBe(125);
    expect(beyond.xWidthAvg).toBe(readFontMetrics(variableFont(), { stretch: 125 }).xWidthAvg);
  });

  it("adds the MVAR vertical deltas, only on the side they apply to", () => {
    expect(readFontMetrics(variableFont({ mvar: true }), { stretch: 125 }).ascent).toBe(
      baseline.ascent + 100,
    );
    expect(readFontMetrics(variableFont({ mvar: true }), { stretch: 75 }).ascent).toBe(
      baseline.ascent,
    );
  });

  it("leaves a font whose only axis is not wdth untouched", () => {
    expect(readFontMetrics(variableFont({ tag: "wght" }), { stretch: 125 })).toEqual(baseline);
  });

  it("refuses a wdth axis without HVAR instead of guessing, so a metricsPath can stand in", () => {
    expect(() => readFontMetrics(variableFont({ hvar: false }), { stretch: 125 })).toThrow(
      "wdth axis but no HVAR table",
    );
  });

  it("changes the generated fallback's size-adjust, matching the same math at that width", () => {
    const root = app(variableFont());
    const plain = prepareFonts(root, [declare("src/fonts/wide.ttf")]).css;
    const wide = prepareFonts(root, [declare("src/fonts/wide.ttf", "125%")]).css;
    const expected = fallbackOverrides(
      readFontMetrics(variableFont(), { stretch: 125 }),
      fallbackMetrics("Arial", { path: "src/fonts/wide.ttf" }),
    );

    expect(sizeAdjust(wide)).toBe(expected.sizeAdjust);
    expect(sizeAdjust(wide)).not.toBe(sizeAdjust(plain));
    expect(Number.parseFloat(sizeAdjust(wide)!)).toBeGreaterThan(
      Number.parseFloat(sizeAdjust(plain)!) * 1.2,
    );
  });

  it("measures a range at 100% held inside it", () => {
    const root = app(variableFont());
    const plain = sizeAdjust(prepareFonts(root, [declare("src/fonts/wide.ttf")]).css);

    expect(sizeAdjust(prepareFonts(root, [declare("src/fonts/wide.ttf", "75% 125%")]).css)).toBe(
      plain,
    );
    expect(
      sizeAdjust(prepareFonts(root, [declare("src/fonts/wide.ttf", "110% 125%")]).css),
    ).not.toBe(plain);
  });

  it("falls back to the metricsPath instance when the variable font cannot be measured", () => {
    const root = app(variableFont({ hvar: false }));

    copyFileSync(
      new URL("./fixtures/web-font-fixture.ttf", import.meta.url),
      path.join(root, "src/fonts/instance.ttf"),
    );

    expect(() => prepareFonts(root, [declare("src/fonts/wide.ttf", "125%")])).toThrow(
      "Cannot read metrics for src/fonts/wide.ttf",
    );
    expect(() =>
      prepareFonts(root, [
        {
          ...declare("src/fonts/wide.ttf", "125%"),
          files: [
            { path: "src/fonts/wide.ttf", stretch: "125%", metricsPath: "src/fonts/instance.ttf" },
          ],
        },
      ]),
    ).not.toThrow();
  });
});

describe("width axis", () => {
  it("reads the axis range from fvar and nothing from a static font", () => {
    expect(readWidthAxis(tablesOf(variableFont()))).toEqual({
      index: 0,
      count: 1,
      min: 75,
      default: 100,
      max: 125,
    });
    expect(readWidthAxis(tablesOf(staticFont))).toBeUndefined();
    expect(readWidthAxis(tablesOf(variableFont({ tag: "wght" })))).toBeUndefined();
  });

  it("normalizes a width to -1..1 around the default, held inside the axis range", () => {
    const axis = readWidthAxis(tablesOf(variableFont()))!;

    expect(normalizeWidth(axis, 100, undefined)).toBe(0);
    expect(normalizeWidth(axis, 125, undefined)).toBe(1);
    expect(normalizeWidth(axis, 75, undefined)).toBe(-1);
    expect(normalizeWidth(axis, 87.5, undefined)).toBe(-0.5);
    expect(normalizeWidth(axis, 500, undefined)).toBe(1);
  });

  it("remaps the coordinate through avar", () => {
    const pairs = [
      [-1, -1],
      [0, 0],
      [0.5, 0.8],
      [1, 1],
    ] as const;
    const avar = Buffer.concat([
      u16(1, 0, 0, 1, pairs.length),
      ...pairs.map(([from, to]) => u16(f2dot14(from), f2dot14(to))),
    ]);
    const axis = readWidthAxis(tablesOf(variableFont({ avar })))!;

    expect(normalizeWidth(axis, 112.5, avar)).toBeCloseTo(0.8, 3);
    expect(normalizeWidth(axis, 125, avar)).toBe(1);
    expect(readFontMetrics(variableFont({ avar }), { stretch: 112.5 }).xWidthAvg).toBeGreaterThan(
      readFontMetrics(variableFont(), { stretch: 112.5 }).xWidthAvg,
    );
  });
});
