/**
 * Metrics of a variable font at a width other than its default instance.
 *
 * Only the `wdth` axis is read, and only from the tables a font ships for
 * exactly this purpose: `fvar` (the axis range), `avar` (the axis remapping),
 * `HVAR` (advance-width deltas) and `MVAR` (ascent, descent and line-gap
 * deltas). Outlines (`gvar`) are never read, so a font without `HVAR` cannot be
 * measured at another width; the caller then asks for a static instance at that
 * width (`metricsPath`).
 *
 * Tables follow the OpenType specification's layouts:
 * https://learn.microsoft.com/en-us/typography/opentype/spec/otvarcommonformats
 */

/** The width the font's own default instance has, in the `wdth` axis's units (percent). */
export type WidthAxis = { index: number; count: number; min: number; default: number; max: number };

/** The deltas a width adds to the default instance's metrics. */
export type WidthVariation = {
  /** The width actually measured, after holding the request inside the axis range. */
  stretch: number;
  /** Advance-width delta for a glyph, in font units. */
  advanceDelta(glyph: number): number;
  ascent: number;
  descent: number;
  lineGap: number;
};

const fixed = (table: Buffer, offset: number) => table.readInt32BE(offset) / 65536;
const f2dot14 = (table: Buffer, offset: number) => table.readInt16BE(offset) / 16384;

function within(table: Buffer, offset: number, length: number): void {
  if (offset < 0 || length < 0 || offset + length > table.length)
    throw new Error("Truncated font variation table");
}

/** The `wdth` axis from `fvar`, or `undefined` for a static font or one without that axis. */
export function readWidthAxis(tables: ReadonlyMap<string, Buffer>): WidthAxis | undefined {
  const fvar = tables.get("fvar");

  if (!fvar || fvar.length < 16) return undefined;

  const axesOffset = fvar.readUInt16BE(4);
  const count = fvar.readUInt16BE(8);
  const size = fvar.readUInt16BE(10);

  for (let index = 0; index < count; index++) {
    const record = axesOffset + index * size;

    within(fvar, record, 16);

    if (fvar.toString("ascii", record, record + 4) !== "wdth") continue;

    return {
      index,
      count,
      min: fixed(fvar, record + 4),
      default: fixed(fvar, record + 8),
      max: fixed(fvar, record + 12),
    };
  }

  return undefined;
}

/** Maps a user value to the axis's normalized -1..1 coordinate, through `avar` when the font has one. */
export function normalizeWidth(axis: WidthAxis, value: number, avar: Buffer | undefined): number {
  const clamped = Math.min(Math.max(value, axis.min), axis.max);
  let normalized = 0;

  if (clamped < axis.default) normalized = (clamped - axis.default) / (axis.default - axis.min);
  else if (clamped > axis.default)
    normalized = (clamped - axis.default) / (axis.max - axis.default);

  if (!avar || avar.length < 8) return normalized;

  const axisCount = avar.readUInt16BE(6);
  let cursor = 8;

  for (let index = 0; index < axisCount; index++) {
    within(avar, cursor, 2);
    const pairs = avar.readUInt16BE(cursor);
    cursor += 2;
    within(avar, cursor, pairs * 4);

    if (index !== axis.index) {
      cursor += pairs * 4;
      continue;
    }

    const map: [number, number][] = [];

    for (let pair = 0; pair < pairs; pair++)
      map.push([f2dot14(avar, cursor + pair * 4), f2dot14(avar, cursor + pair * 4 + 2)]);

    return piecewise(map, normalized);
  }

  return normalized;
}

function piecewise(map: readonly [number, number][], value: number): number {
  const first = map[0];
  const last = map[map.length - 1];

  if (!first || !last) return value;
  if (value <= first[0]) return value - first[0] + first[1];
  if (value >= last[0]) return value - last[0] + last[1];

  for (let index = 1; index < map.length; index++) {
    const [from, to] = map[index]!;
    const [previousFrom, previousTo] = map[index - 1]!;

    if (value > from) continue;
    if (from === previousFrom) return to;

    return previousTo + ((to - previousTo) * (value - previousFrom)) / (from - previousFrom);
  }

  return value;
}

/** One `DeltaSetIndexMap` lookup: the outer and inner index of an item. */
function indexOf(map: Buffer, offset: number, item: number): [number, number] {
  within(map, offset, 4);
  const format = map.readUInt8(offset);
  const entryFormat = map.readUInt8(offset + 1);
  const count = format === 0 ? map.readUInt16BE(offset + 2) : map.readUInt32BE(offset + 2);
  const header = format === 0 ? 4 : 6;
  const entrySize = ((entryFormat >> 4) & 3) + 1;
  const innerBits = (entryFormat & 15) + 1;

  if (count === 0) throw new Error("Empty font variation index map");

  const position = offset + header + Math.min(item, count - 1) * entrySize;

  within(map, position, entrySize);

  let entry = 0;

  for (let byte = 0; byte < entrySize; byte++) entry = entry * 256 + map.readUInt8(position + byte);

  return [Math.floor(entry / 2 ** innerBits), entry % 2 ** innerBits];
}

/** The scalar of one variation region at the given normalized coordinates. */
function regionScalar(regions: Buffer, offset: number, axisCount: number, coords: number[]) {
  let scalar = 1;

  for (let axis = 0; axis < axisCount; axis++) {
    const start = f2dot14(regions, offset + axis * 6);
    const peak = f2dot14(regions, offset + axis * 6 + 2);
    const end = f2dot14(regions, offset + axis * 6 + 4);
    const coord = coords[axis] ?? 0;

    if (peak === 0 || start > peak || peak > end || (start < 0 && end > 0)) continue;
    if (coord === peak) continue;
    if (coord <= start || coord >= end) return 0;

    scalar *= coord < peak ? (coord - start) / (peak - start) : (end - coord) / (end - peak);
  }

  return scalar;
}

/** The interpolated delta of one `ItemVariationStore` item at the given coordinates. */
function storeDelta(
  table: Buffer,
  store: number,
  outer: number,
  inner: number,
  coords: number[],
): number {
  within(table, store, 8);
  const regionList = store + table.readUInt32BE(store + 2);
  const dataCount = table.readUInt16BE(store + 6);

  if (outer >= dataCount) return 0;

  within(table, store + 8 + outer * 4, 4);
  const data = store + table.readUInt32BE(store + 8 + outer * 4);

  within(table, data, 6);
  const itemCount = table.readUInt16BE(data);
  const wordDeltaCount = table.readUInt16BE(data + 2);
  const regionCount = table.readUInt16BE(data + 4);
  const long = (wordDeltaCount & 0x8000) !== 0;
  const words = wordDeltaCount & 0x7fff;
  const wordSize = long ? 4 : 2;
  const byteSize = long ? 2 : 1;
  const rowSize = words * wordSize + Math.max(regionCount - words, 0) * byteSize;

  if (inner >= itemCount) return 0;

  const row = data + 6 + regionCount * 2 + inner * rowSize;

  within(table, row, rowSize);
  within(table, regionList, 4);
  const axisCount = table.readUInt16BE(regionList);
  const regionTotal = table.readUInt16BE(regionList + 2);
  let total = 0;
  let cursor = row;

  for (let index = 0; index < regionCount; index++) {
    const size = index < words ? wordSize : byteSize;
    const delta =
      size === 4
        ? table.readInt32BE(cursor)
        : size === 2
          ? table.readInt16BE(cursor)
          : table.readInt8(cursor);

    cursor += size;

    if (delta === 0) continue;

    const region = table.readUInt16BE(data + 6 + index * 2);

    if (region >= regionTotal) continue;

    total +=
      delta * regionScalar(table, regionList + 4 + region * axisCount * 6, axisCount, coords);
  }

  return total;
}

/**
 * Deltas for the face at `stretch` percent width. `undefined` when the font has
 * no `wdth` axis or the width is the default instance (the metrics read as they
 * are). Throws when the axis is there but `HVAR` is not: advances cannot be read
 * without outlines.
 */
export function readWidthVariation(
  tables: ReadonlyMap<string, Buffer>,
  stretch: number,
): WidthVariation | undefined {
  const axis = readWidthAxis(tables);

  if (!axis) return undefined;

  const measured = Math.min(Math.max(stretch, axis.min), axis.max);

  if (measured === axis.default) return undefined;

  const hvar = tables.get("HVAR");

  if (!hvar)
    throw new Error(
      `Font has a wdth axis but no HVAR table, so its advance widths at ${measured}% cannot be read`,
    );

  within(hvar, 0, 20);
  const coords = Array.from({ length: axis.count }, () => 0);

  coords[axis.index] = normalizeWidth(axis, measured, tables.get("avar"));

  const store = hvar.readUInt32BE(4);
  const advanceMap = hvar.readUInt32BE(8);
  const mvar = tables.get("MVAR");
  const vertical = { hasc: 0, hdsc: 0, hlgp: 0 };

  if (mvar && mvar.length >= 12) {
    const recordSize = mvar.readUInt16BE(6);
    const recordCount = mvar.readUInt16BE(8);
    const mvarStore = mvar.readUInt16BE(10);

    for (let index = 0; index < recordCount && mvarStore > 0; index++) {
      const record = 12 + index * recordSize;

      within(mvar, record, 8);
      const tag = mvar.toString("ascii", record, record + 4);

      if (tag in vertical)
        vertical[tag as keyof typeof vertical] = Math.round(
          storeDelta(
            mvar,
            mvarStore,
            mvar.readUInt16BE(record + 4),
            mvar.readUInt16BE(record + 6),
            coords,
          ),
        );
    }
  }

  return {
    stretch: measured,
    advanceDelta(glyph) {
      const [outer, inner] = advanceMap === 0 ? [0, glyph] : indexOf(hvar, advanceMap, glyph);

      return storeDelta(hvar, store, outer, inner, coords);
    },
    ascent: vertical.hasc,
    descent: vertical.hdsc,
    lineGap: vertical.hlgp,
  };
}
