/**
 * What came out of a run, as text to read.
 *
 * It is taken from the line as the program wrote it, and not from the numbers JavaScript makes of it:
 * 9223372036854775807 would turn into 9223372036854776000, and 2.0 into 2.
 */

export interface Result {
  /** As the program calls it. `returned`: see `RETURNED`. */
  type: "null" | "bool" | "int" | "float" | "string" | "list" | "object" | "returned";
  text: string;
  /** Only the beginning is kept. */
  isCut: boolean;
}

/**
 * A `return` in the main steps ended the workflow: "End the workflow", as the editor calls it. The language
 * tells that as an error with the message "return" and no place, and does not say what was returned.
 */
export const RETURNED: Result = { type: "returned", text: "", isCut: false };

/** The language has no other way to write an empty object. A person never wrote it, and is shown `{}`. */
export const EMPTY_OBJECT = '{"__robinpath_empty_object__":true}';

export const RESULT_MAX = 20_000;
/** What fits in so many characters stands on one line. */
const SHORT = 60;

/** The first characters of a text. It is copied: a piece of a long text would keep all of it in memory. */
export function beginningOf(text: string, max: number): string {
  if (text.length <= max) return text;
  const isHalf = /[\uD800-\uDBFF]/.test(text[max - 1]);
  return JSON.parse(JSON.stringify(text.slice(0, isHalf ? max - 1 : max))) as string;
}

/** `line` is the whole line of the program, `value` what `JSON.parse` made of its `ok`. */
export function resultOf(line: string, value: unknown, type: string): Result {
  if (typeof value === "string") return { type: "string", text: beginningOf(value, RESULT_MAX), isCut: value.length > RESULT_MAX };
  const from = line.indexOf('"ok":');
  const to = line.lastIndexOf(',"type":');
  const written = from > 0 && to > from ? line.slice(from + 5, to) : JSON.stringify(value) ?? "null";
  const text = laidOut(written, RESULT_MAX + 1);
  return { type: type as Result["type"], text: beginningOf(text, RESULT_MAX), isCut: text.length > RESULT_MAX };
}

/** JSON with a line for each value, except for lists and objects that are short. Stops after `max` characters. */
function laidOut(json: string, max: number): string {
  // The first is `EMPTY_OBJECT`.
  const pieces = /\{"__robinpath_empty_object__":true\}|"[^"\\]*(?:\\.[^"\\]*)*"|[[\]{},:]|[^\s"[\]{},:]+/g;
  const out: string[] = [];
  let length = 0;
  let deep = 0;
  /** Where the short list or object ends that is being written on one line. */
  let shortTo = 0;
  const put = (text: string) => {
    out.push(text);
    length += text.length;
  };
  for (let found = pieces.exec(json); found && length < max; found = pieces.exec(json)) {
    const [piece] = found;
    const newLine = () => (found!.index < shortTo ? "" : `\n${"  ".repeat(deep)}`);
    if (piece === "[" || piece === "{") {
      if (found.index >= shortTo) shortTo = endOfShort(json, found.index);
      if (found.index >= shortTo) deep++;
      put(piece + newLine());
    } else if (piece === "]" || piece === "}") {
      if (found.index >= shortTo) deep--;
      put(newLine() + piece);
    } else if (piece === ",") put(found.index < shortTo ? ", " : `,${newLine()}`);
    else if (piece === ":") put(": ");
    else put(piece === EMPTY_OBJECT ? "{}" : piece);
  }
  return out.join("");
}

/** The place after the bracket that closes this one, when it is near; else 0. */
function endOfShort(json: string, from: number): number {
  let open = 0;
  let inText = false;
  for (let at = from; at < Math.min(json.length, from + SHORT); at++) {
    const letter = json[at];
    if (inText) {
      if (letter === "\\") at++;
      else if (letter === '"') inText = false;
    } else if (letter === '"') inText = true;
    else if (letter === "[" || letter === "{") open++;
    else if ((letter === "]" || letter === "}") && --open === 0) return at + 1;
  }
  return 0;
}
