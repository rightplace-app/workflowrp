// Reads a RobinPath script into its syntax tree and writes a changed tree back
// into the script. Nothing here runs a script.
//
// `@robinpath/core` 0.40.0 can write a whole tree back too, but its tree leaves
// things out: one change to any node turned `$x = [1, 2]` into `$x = []` and
// `$x = $a + 1` into `$x = _expr`, and dropped blank lines. So `print`
// 1. keeps the text of every step that did not change;
// 2. in a step that did, puts the new word in the place of the old one;
// 3. where that is not enough, has the package write the step, but only when it
//    can write the step as it was without losing anything; else it refuses.
import { RobinPath } from "@robinpath/core";

type Tree = { [key: string]: unknown };
interface Rows { first: number; last: number }
const language = new RobinPath();

export async function parse(script: string): Promise<unknown[]> {
  const lines = script.split("\n");
  return ((await language.getAST(script)) as unknown[]).map((node) => readable(node, lines));
}

export async function print(script: string, tree: unknown[]): Promise<string> {
  const lines = script.split("\n");
  const old = (await parse(script)) as Tree[];
  const next = completed(tree as Tree[], old);
  const inPlace = attempt(() => new Writer(lines, old, true).whole(next));
  if (inPlace === script) return script;
  if (inPlace !== null && meaning(await parse(inPlace).catch(() => null)) === meaning(next)) return inPlace;
  const written = new Writer(lines, old, false).whole(next);
  const found = parts(await parse(written));
  for (const [part, count] of parts(next)) if ((found.get(part) ?? 0) < count) throw lost(part);
  return written;
}

function attempt<T>(work: () => T): T | null {
  try {
    return work();
  } catch {
    return null;
  }
}

const lost = (what = "") => new Error(`This change cannot be written into the script without losing ${what ? `“${what.slice(0, 60)}”` : "a part of the step"}. Change it in Code instead.`);

const isTree = (value: unknown): value is Tree => typeof value === "object" && value !== null && !Array.isArray(value);
const each = (value: unknown, change: (tree: Tree) => unknown): unknown =>
  Array.isArray(value) ? value.map((item) => change(item as Tree)) : isTree(value) ? change(value) : value;

/**
 * The tree as the node editor can use it. `$x = [1, 2]` becomes a plain value,
 * which it can show and change; the package has it as a call of `_array`.
 * A calculation, which the package leaves out of its tree, becomes a command
 * with its text for a name: it is shown and written as it stands.
 */
function readable(node: unknown, lines: string[]): unknown {
  if (!isTree(node)) return node;
  if (node.type === "var") return { ...node, name: fullName(node), path: [] }; // the forms show and keep only the name
  if (node.type === "assignment" && isTree(node.command) && PSEUDO.includes(String(node.command.name))) {
    const { command, ...rest } = node as { command: Tree } & Tree;
    const plain = plainValue((command.args as unknown[] | undefined)?.[0]);
    if (plain) return { ...rest, literalValue: plain.value, literalValueType: Array.isArray(plain.value) ? "array" : "object" };
    return { ...rest, command: { ...command, name: textAt(command.codePos, rest.codePos, lines), args: [] } };
  }
  return Object.fromEntries(Object.entries(node).map(([key, value]) => [key, each(value, (item) => readable(item, lines))]));
}
const PSEUDO = ["_array", "_object", "_expr"];

/** The end of the assignment, not of the calculation: the package counts that one too short. */
function textAt(from: unknown, to: unknown, lines: string[]): string {
  const { startRow, startCol } = from as Record<string, number>;
  const { endRow, endCol } = to as Record<string, number>;
  if (startRow === endRow) return lines[startRow].slice(startCol, endCol + 1).trimEnd();
  return [lines[startRow].slice(startCol), ...lines.slice(startRow + 1, endRow), lines[endRow].slice(0, endCol + 1)].join("\n");
}

function plainValue(node: unknown): { value: unknown } | null {
  if (!isTree(node)) return null;
  if (node.type === "number" || (node.type === "literal" && typeof node.value !== "string")) return { value: node.value };
  if (node.type === "string" || node.type === "literal") return String(node.value).startsWith("\0") ? null : { value: node.value };
  if (node.type === "arrayLiteral") {
    const items = (node.elements as unknown[]).map(plainValue);
    return items.includes(null) ? null : { value: items.map((item) => item!.value) };
  }
  if (node.type === "objectLiteral") {
    const entries = (node.properties as Tree[]).map((property) => [property.key, plainValue(property.value)] as const);
    if (entries.some(([key, item]) => typeof key !== "string" || !item)) return null;
    return { value: Object.fromEntries(entries.map(([key, item]) => [key as string, item!.value])) };
  }
  return null;
}

/** Where a step keeps the steps inside it. */
function lists(node: Tree): { of: Tree; key: string }[] {
  const own = ["body", "thenBranch", "elseBranch", "blocks"].filter((key) => Array.isArray(node[key])).map((key) => ({ of: node, key }));
  const others = Array.isArray(node.elseifBranches) ? (node.elseifBranches as Tree[]).filter((branch) => Array.isArray(branch.body)).map((of) => ({ of, key: "body" })) : [];
  return [...own, ...others];
}
const steps = ({ of, key }: { of: Tree; key: string }) => of[key] as Tree[];

const POSITION = ["codePos", "lastValue", "nodeKey", "trailingBlankLines", "lineNumber"];
/** What a node says: without where it stands, the editor's own marks and what is empty, and in one order. */
const meaning = (node: unknown) => JSON.stringify(plainTree(node));

function plainTree(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(plainTree);
  if (!isTree(node)) return node;
  // The package keeps `$a.b[0]` as a name and a path, the editor's forms as one name.
  if (node.type === "var") return { type: "var", name: fullName(node) };
  const entries = Object.entries(node).filter(([key, value]) => {
    if (POSITION.includes(key) || key.startsWith("_") || value === undefined) return false;
    return key === "value" || key === "literalValue" || !(value === null || value === false || value === "" || (Array.isArray(value) && value.length === 0));
  });
  return Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, value]) => [key, key === "literalValue" ? value : plainTree(value)]));
}

const fullName = (node: Tree) => String(node.name) + ((node.path as Tree[] | undefined) ?? []).map((step) => (step.type === "index" ? `[${step.index}]` : `.${step.name}`)).join("");
/** The same without the steps inside it. */
const ownMeaning = (node: Tree) => meaning(emptied(node, () => []));

function emptied(node: Tree, fill: (list: Tree[], at: number) => Tree[]): Tree {
  const copy: Tree = { ...node, ...(Array.isArray(node.elseifBranches) && { elseifBranches: (node.elseifBranches as Tree[]).map((branch) => ({ ...branch })) }) };
  lists(copy).forEach((list, at) => (list.of[list.key] = fill(steps(list), at)));
  return copy;
}

const rowOf = (node: Tree) => (node.codePos as Record<string, number> | undefined)?.startRow ?? Infinity;
const place = (node: Tree): string => {
  const at = (node.codePos ?? (node.comments as Tree[] | undefined)?.[0]?.codePos) as Record<string, number> | undefined;
  return at ? `${node.type}:${at.startRow}:${at.startCol}` : "";
};
/**
 * The whole tree. In a block's own tab the editor hands over only the steps
 * inside the block, which would read as "everything else was removed".
 */
function completed(tree: Tree[], old: Tree[]): Tree[] {
  const places = new Set(tree.map(place));
  if (old.some((node) => places.has(place(node)))) {
    if (old.filter((node) => !places.has(place(node))).length > 1) throw lost(); // the editor removes one step at a time
    return tree;
  }
  let found = false;
  const put = (list: Tree[]): Tree[] => {
    if (list.some((node) => places.has(place(node)))) {
      found = true;
      return tree;
    }
    return list.map((node) => (lists(node).length > 0 ? emptied(node, put) : node));
  };
  const whole = put(old);
  if (!found && old.length > 1) throw lost();
  return found ? whole : tree;
}

/** Blank, a comment, or a decorator: a line that goes with the step below it. */
const bare = (line: string) => /^\s*([#@].*)?$/.test(line);

/** Writes a changed tree over the text it came from. */
class Writer {
  /** The steps of the text, by where they stand. */
  private readonly before = new Map<string, Tree>();
  private readonly rows = new Map<Tree, Rows>();
  /** Steps that share a line with another one: only a word of that line can be changed. */
  private readonly crowded = new Set<Tree>();
  private readonly commentRows = new Set<number>();
  private readonly lines: string[];
  private readonly old: Tree[];
  private readonly inPlace: boolean;

  constructor(lines: string[], old: Tree[], inPlace: boolean) {
    this.lines = lines;
    this.old = old;
    this.inPlace = inPlace;
    this.learn(old);
  }

  whole(tree: Tree[]): string {
    return this.region(tree, this.old, 0, this.lines.length, 0).join("\n");
  }

  private learn(list: Tree[]): void {
    list.forEach((node, index) => {
      const rows = this.rowsOf(node);
      const next = list[index + 1] && this.rowsOf(list[index + 1]);
      if (next && next.first > rows.first) rows.last = Math.min(rows.last, next.first - 1); // the package counts some a line too long
      else if (next) this.crowded.add(node).add(list[index + 1]);
      this.before.set(place(node), node);
      this.rows.set(node, rows);
      if (node.type === "comment") for (let row = rows.first; row <= rows.last; row++) this.commentRows.add(row);
      lists(node).forEach((inner) => this.learn(steps(inner)));
    });
  }

  private rowsOf(node: Tree): Rows {
    const at = (node.codePos ?? (node.comments as Tree[])[0].codePos) as Record<string, number>;
    let first = at.startRow;
    const marks = ((node.decorators as Tree[] | undefined) ?? []).map(rowOf);
    for (let row = first - 1; row >= 0 && (bare(this.lines[row]) || marks.includes(row)); row--) if (marks.includes(row)) first = row;
    const last = node.type === "comment" ? Math.max(...(node.comments as Tree[]).map((note) => (note.codePos as Record<string, number>).endRow)) : at.endRow;
    return { first, last };
  }

  /** The first of the blank, comment and decorator lines that stand directly above a step and belong to no other. */
  private lead(node: Tree): number {
    let { first } = this.rows.get(node)!;
    while (first > 0 && bare(this.lines[first - 1]) && !this.commentRows.has(first - 1)) first--;
    return first;
  }

  /** The lines `from` up to `to`, which hold the steps `old`, with the steps `now` instead. */
  private region(now: Tree[], old: Tree[], from: number, to: number, indent: number): string[] {
    const out: string[] = [];
    let next = from;
    if (now.length === old.length && now.every((node, index) => place(node) === place(old[index]))) {
      now.forEach((node, index) => {
        if (meaning(node) === meaning(old[index])) return;
        const change = this.changed(node, old[index]);
        if ((!this.inPlace && this.crowded.has(old[index])) || change.first < next) throw lost();
        out.push(...this.lines.slice(next, change.first), ...change.text);
        next = this.rows.get(old[index])!.last + 1;
      });
      return [...out, ...this.lines.slice(next, to)];
    }
    const end = old.length > 0 ? this.rows.get(old[old.length - 1])!.last + 1 : from;
    const asWas = old.flatMap((node) => this.kept(node));
    if (asWas.join("\n") !== this.lines.slice(from, end).join("\n")) throw lost();
    return [...now.flatMap((node) => this.step(node, indent)), ...this.lines.slice(end, to)];
  }

  private kept(node: Tree): string[] {
    return this.lines.slice(this.lead(node), this.rows.get(node)!.last + 1);
  }

  /** A step at a new place, with the lines above it that go with it. */
  private step(node: Tree, indent: number): string[] {
    const old = this.before.get(place(node));
    if (!old) return this.printed(node, indent);
    if (meaning(node) === meaning(old)) return this.kept(old);
    if (this.crowded.has(old)) throw lost();
    const { first, text } = this.changed(node, old);
    return [...this.lines.slice(Math.min(this.lead(old), first), first), ...text];
  }

  /** The new text of a step that says something else now, and the first line it takes the place of. */
  private changed(node: Tree, old: Tree): { first: number; text: string[] } {
    const { first } = this.rows.get(old)!;
    const indent = Math.floor((this.lines[first].length - this.lines[first].trimStart().length) / 2);
    const patched = ownMeaning(node) === ownMeaning(old) ? this.patched(node, old, indent) : null;
    if (patched) return { first, text: patched };
    const lines = this.lines.slice(first, this.rows.get(old)!.last + 1);
    if (this.inPlace) {
      const text = replaced(lines.join("\n"), JSON.parse(meaning(old)), JSON.parse(meaning(node)));
      if (text === null) throw lost();
      return { first, text: text.split("\n") };
    }
    // The package gives a block the decorators of the calls before it too; those stay where they are.
    const decorators = (tree: Tree) => (tree.decorators as Tree[] | undefined)?.filter((mark) => !(rowOf(mark) < first));
    const comments = (tree: Tree, inline: boolean) => ((tree.comments as Tree[] | undefined) ?? []).filter((note) => Boolean(note.inline) === inline);
    const was = this.printed({ ...old, decorators: decorators(old), comments: comments(old, true) }, indent);
    if (plainly(was) !== plainly(lines)) throw lost();
    // Comments above the step stay as they are, so the package must not write them again.
    if (meaning(comments(node, false)) === meaning(comments(old, false))) {
      return { first, text: this.printed({ ...node, decorators: decorators(node), comments: comments(node, true) }, indent) };
    }
    return { first: Math.min(first, ...comments(old, false).map(rowOf)), text: this.printed({ ...node, decorators: decorators(node) }, indent) };
  }

  /** The step's own lines as they are, with only the steps inside it written again. */
  private patched(node: Tree, old: Tree, indent: number): string[] | null {
    const now = lists(node);
    const was = lists(old);
    if (now.length === 0 || now.length !== was.length || was.some((list) => steps(list).length === 0)) return null;
    const { first, last } = this.rows.get(old)!;
    const out: string[] = [];
    let next = first;
    const order = was
      .map((list, at) => ({ at, inside: steps(list), from: this.lead(steps(list)[0]), end: this.rows.get(steps(list)[steps(list).length - 1])!.last + 1 }))
      .sort((a, b) => a.from - b.from);
    for (const { at, inside, from, end } of order) {
      if (from <= rowOf(old) || end > last || from < next) return null; // on one line with something else
      out.push(...this.lines.slice(next, from), ...this.region(steps(now[at]), inside, from, end, indent + 1));
      next = end;
    }
    return [...out, ...this.lines.slice(next, last + 1)];
  }

  /** The step as the package writes it; the steps inside it are put in afterwards. */
  private printed(node: Tree, indent: number): string[] {
    const inside: Tree[] = [];
    const keep = (step: Tree): Tree => ({ type: "command", name: `keep_step_${inside.push(step) - 1}`, module: null, args: [] });
    const hollow = node.type === "together" ? node : emptied(node, (list) => list.map(keep));
    if (hasGap(hollow)) throw lost();
    const text = language.reconstructCodeFromASTNode(hollow, indent);
    if (!text) throw lost();
    return text.replace(/\n$/, "").split("\n").flatMap((line) => {
      const kept = /^(\s*)keep_step_(\d+)\s*$/.exec(line);
      return kept ? this.step(inside[Number(kept[2])], Math.floor(kept[1].length / 2)) : [line];
    });
  }
}

/** A step's text without what may differ between two ways of writing the same: spaces, commas, `then` and the quotes of a key. */
const plainly = (text: string[]) => text.join("\n").replace(/[\s,]/g, "").replace(/'/g, '"').replace(/then/g, "").replace(/"(\w+)":/g, "$1:");

/** The text of a step with the words that changed put in the place of the old ones; null when that is not clear. */
function replaced(text: string, was: unknown, now: unknown): string | null {
  const changes = new Map<string, [find: RegExp, put: string]>();
  const look = (a: unknown, b: unknown, key: string, type: unknown): boolean => {
    if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, at) => look(item, b[at], key, type));
    if (isTree(a) && isTree(b)) return Object.keys(a).join() === Object.keys(b).join() && Object.keys(a).every((name) => look(a[name], b[name], name, a.type));
    if (a === b) return true;
    const change = word(key, type, a, b);
    if (change) changes.set(change[0].source, change);
    return change !== null;
  };
  if (!look(was, now, "", undefined)) return null;
  let result = text;
  for (const [find, put] of changes.values()) {
    if ([...text.matchAll(find)].length !== 1) return null;
    result = result.replace(find, () => put);
  }
  return result;
}

const literally = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function word(key: string, type: unknown, a: unknown, b: unknown): [find: RegExp, put: string] | null {
  if (typeof a === "string" && typeof b === "string") {
    if (key === "targetName") return /^\w+$/.test(b) ? [new RegExp(`(?<=^\\s*(?:(?:set|var|const)\\s+)?)\\$${literally(a)}(?!\\w)`, "gm"), `$${b}`] : null;
    if (key === "varName" || (key === "name" && type === "var")) return /^\w[\w.[\]]*$/.test(b) ? [new RegExp(`\\$${literally(a)}(?![\\w[]|\\.\\w)`, "g"), `$${b}`] : null;
    if (key !== "value" && key !== "literalValue") return null;
    if (type === "literal") return a && b ? [new RegExp(literally(a), "g"), b] : null;
    return /["\\\n\0]/.test(a + b) ? null : [new RegExp(`"${literally(a)}"`, "g"), `"${b}"`];
  }
  if (typeof a === "number" && typeof b === "number" && (key === "value" || key === "literalValue")) return [new RegExp(`(?<![\\w.$])${literally(String(a))}(?![\\w.])`, "g"), String(b)];
  return null;
}

/** The package leaves a calculation inside a call or an object out of its tree, as `null`. */
function hasGap(node: unknown): boolean {
  if (Array.isArray(node)) return node.some((item) => item === null || hasGap(item));
  if (!isTree(node)) return false;
  if ("key" in node && node.value === null) return true;
  return Object.entries(node).some(([key, value]) => !POSITION.includes(key) && hasGap(value));
}

const SAID = ["value", "name", "module", "targetName", "literalValue", "varName", "key", "callee", "text"];

/** Everything a script says, and how often: the names, values and comments in its tree. */
function parts(tree: unknown, found = new Map<string, number>()): Map<string, number> {
  const add = (value: unknown): void => {
    if (typeof value === "object" && value !== null) {
      for (const [key, item] of Object.entries(value)) {
        if (!Array.isArray(value)) add(key);
        add(item);
      }
    } else if (value !== null && value !== undefined && value !== "" && !String(value).startsWith("_")) {
      const said = String(value).replace("\0TEMPLATE\0", "");
      found.set(said, (found.get(said) ?? 0) + 1);
    }
  };
  if (Array.isArray(tree)) for (const item of tree) parts(item, found);
  else if (isTree(tree) && tree.type === "var") add(fullName(tree));
  else if (isTree(tree)) {
    for (const [key, value] of Object.entries(tree)) {
      if (POSITION.includes(key) || key.startsWith("_")) continue;
      if (key === "literalValue" || (SAID.includes(key) && !isTree(value) && !Array.isArray(value))) add(value);
      else parts(value, found);
    }
  }
  return found;
}
