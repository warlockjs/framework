/**
 * GR4011 / GR4012: tests focused with `.only` or skipped with `.skip`.
 * `.skip` counts where it declares a test (`test.skip("title", fn)`) or a block
 * (`describe.skip`); Playwright's conditional `test.skip(condition, reason)`
 * inside a test is allowed. `.skipIf(...)` and `.todo` are not flagged;
 * comments and strings are ignored.
 */
import { scanSource } from "./scan";

/** One focused or skipped test call. */
export type FocusedHit = { line: number; type: "only" | "skip"; call: string };

const FOCUSED = /\b(describe|it|test|suite)((?:\.(?:concurrent|sequential))?)\.(only|skip)\b/g;

/** The top-level arguments of the call whose `(` is at `open`, in source with blanked strings. */
function argumentsAt(bare: string, open: number): string[] {
  const args: string[] = [];
  let depth = 0;
  let from = open + 1;

  for (let at = open; at < bare.length; at++) {
    const char = bare[at] ?? "";

    if ("([{".includes(char)) depth++;
    else if (")]}".includes(char)) {
      depth--;

      if (depth === 0) {
        args.push(bare.slice(from, at));
        break;
      }
    } else if (char === "," && depth === 1) {
      args.push(bare.slice(from, at));
      from = at + 1;
    }
  }

  return args.map((arg) => arg.trim()).filter((arg) => arg !== "");
}

/** Whether an argument is written as a function: an arrow at its own level, or `function`. */
function isFunction(arg: string): boolean {
  if (/^(?:async\s+)?function\b/.test(arg)) return true;

  let depth = 0;

  for (let at = 0; at < arg.length; at++) {
    const char = arg[at] ?? "";

    if ("([{".includes(char)) depth++;
    else if (")]}".includes(char)) depth--;
    else if (depth === 0 && char === "=" && arg[at + 1] === ">") return true;
  }

  return false;
}

/**
 * Whether the `.skip` ending at `end` declares a test or a block. A value
 * (`cond ? it.skip : it`) declares nothing.
 */
function declaresSkipped(bare: string, end: number, type: string): boolean {
  const next = /\S/g;
  next.lastIndex = end;
  const found = next.exec(bare);

  // `.each(…)`, `.for(…)` and type arguments lead to a declaration.
  if (found?.[0] === "." || found?.[0] === "<") return true;
  if (found?.[0] !== "(") return false;
  if (type === "describe" || type === "suite") return true;

  const [first, ...rest] = argumentsAt(bare, found.index);

  if (first === undefined || isFunction(first)) return false;
  if (/^["'`]/.test(first) && !/[!=]==?/.test(first)) return true;

  return rest.some(isFunction);
}

/** Find `.only` and `.skip` calls in a test file's text. */
export function findFocusedTests(text: string): FocusedHit[] {
  const { bare } = scanSource(text, "code");
  const hits: FocusedHit[] = [];

  for (const match of bare.matchAll(FOCUSED)) {
    const offset = match.index ?? 0;

    if (match[3] === "skip" && !declaresSkipped(bare, offset + match[0].length, match[1] ?? "")) {
      continue;
    }

    hits.push({
      line: bare.slice(0, offset).split("\n").length,
      type: match[3] === "only" ? "only" : "skip",
      call: match[0],
    });
  }

  return hits;
}
