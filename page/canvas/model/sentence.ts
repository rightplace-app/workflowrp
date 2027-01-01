/**
 * Puts a step into words. This is the one place that does: for the card, the panel, the step list, the
 * menus and for screen readers.
 *
 * A sentence is a row of atoms: words, and pills for the values. The sentences of the modules are
 * templates in `words.ts`; what is said here is how a value looks, how a condition reads, and what the
 * language's own steps say. Two rules hold everywhere:
 * - Nothing of the script is hidden. A value the sentence has no place for gets a row of its own.
 * - What is not understood is shown as it is written. A wrong sentence is worse than none.
 */
import { entryOf, gapsOf, valueAt } from "./catalog.ts";
import type { Catalog, CatalogStep } from "./catalog.ts";
import { childrenOf } from "./edit-condition.ts";
import { asText } from "./edit-text.ts";
import { plainLines } from "./edit-values.ts";
import { readValue } from "./expr.ts";
import { isGap } from "./gap.ts";
import { callersOf, inputsOf, numbersOf } from "./names.ts";
import { asksIn, countSteps, isAsks, placeOfStep, stepsOf, textOf, walk } from "./read.ts";
import type { Expr, NameRef, Part, Script, Slot, Step, Way } from "./types.ts";
import { isBuiltIn, parseTemplate, STEP_WORDS } from "./words.ts";

export interface Atom {
  /** b verb (bold) · w word · n name pill · v pill of a fixed value · g gap: still empty */
  t: "b" | "w" | "n" | "v" | "g";
  /** What is shown. Never cut here. A word that begins with "," or ":" stands directly behind the one before. */
  s: string;
  /**
   * Which value it is, as `Slot.key`; none for what only belongs to the words.
   * Besides: `<way>:cond` the condition of a way of "If", `name` the name that "Set" sets or a loop calls its item,
   * `key` the place in a loop, `error` the name for what went wrong, `<way>:name:<number>` another name a way gets, `result`, `<way>:result` for a lane, `title`.
   */
  key?: string;
  /** Which value inside of it, as `childrenOf` numbers them. Not there for the whole value. */
  path?: number[];
  /** The text as it stands in the script, when `s` is another one. */
  code?: string;
}

export interface Row {
  /** In lower case; "" when it belongs to the row above. */
  label: string;
  atom: Atom;
  /** The row is a link: the part it leads to, and the step in it. */
  to?: string;
  step?: string;
}

export interface Sentence {
  atoms: Atom[];
  /** The name the result gets. Not for "Set": there it is a part of the sentence. */
  result: Atom | null;
  /** The name of a Lucide icon. */
  icon: string;
  /** Long text below the sentence: what the model is asked, a long calculation, a piece of script. */
  body?: string;
  /** "+4 lines", "+2 more": what is not shown here. */
  more?: string;
  /** Values that do not suit a sentence, one below the other. */
  rows?: Row[];
  /** The words at the end of a loop: "Next $order". */
  foot?: Atom[];
  /** It calls a function of this workflow. */
  own?: true;
}

export interface PartSentence extends Sentence {
  rows: Row[];
  /** What the part is for. `section`: it is the heading with this id, which then is not drawn a second time. */
  note: { text: string; section: string | null } | null;
}

export interface Ctx {
  script: Script;
  catalog: Catalog;
  /** The name of the workflow, for the start card of main. */
  title?: string;
}

/* ----------------------------------------------------------------- pieces */

const b = (s: string): Atom => ({ t: "b", s });
const w = (s: string): Atom => ({ t: "w", s });

const nameAtom = ({ name, path }: Pick<NameRef, "name" | "path">, key?: string): Atom => ({ t: "n", s: name + path, ...(key === undefined ? {} : { key }) });

const oneLine = (text: string): string => text.replace(/[ \t]*\\?\r?\n\s*/g, " ");
const small = (label: string): string => (/^[A-Z][A-Z]/.test(label) ? label : label.charAt(0).toLowerCase() + label.slice(1));
const nSteps = (count: number): string => (count === 1 ? "1 step" : `${count} steps`);

/** Atoms as a line of text: one blank between them, none before a comma, a colon or inside of brackets. */
export function say(atoms: readonly Atom[]): string {
  let line = "";
  let open = true;
  for (const { t, s } of atoms) {
    line += (open || (t === "w" && /^[,:)]/.test(s)) ? "" : " ") + s;
    open = t === "w" && s === "(";
  }
  return line;
}

/** A sentence with all that stands below it, as one line: for the step list and for screen readers. */
export function tell({ atoms, body, rows }: Pick<Sentence, "atoms" | "body" | "rows">): string {
  const line = say(atoms);
  const more = (rows ?? []).map(({ label, atom }) => (label ? `${label} ${atom.s}` : atom.s));
  if (body) more.unshift(oneLine(body));
  if (more.length === 0) return line;
  return `${line}${body && atoms.at(-1)?.s === "to" ? " " : ": "}${more.join(", ")}`;
}

/* ------------------------------------------------------------------ values */

const isPlain = (expr: Expr): boolean => ["name", "number", "flag", "empty", "minus"].includes(expr.type);

/** What is on one line, with the line breaks and tabs that nobody would see as signs. */
const signs = (raw: string): string => raw.replace(/\r?\n/g, "\\n").replace(/\t/g, "\\t");

const LAST = "the last value";

/** A calculation as it is written, but so that nobody reads it wrong: `$` in words, and brackets around what `not` takes. */
function written(text: string, expr: Expr): string {
  if (expr.type === "name" && expr.name === "$") return expr.path === "" ? LAST : `${expr.path.replace(/^\./, "")} of ${LAST}`;
  if (expr.type === "text") return shown(text, expr);
  let line = "";
  let at = expr.span.from;
  for (const child of childrenOf(expr)) {
    const said = written(text, child);
    line += text.slice(at, child.span.from) + (expr.type === "binary" && !isJoin(expr) && isLoose(child) ? `(${said})` : said);
    at = child.span.to;
  }
  return oneLine(line + text.slice(at, expr.span.to));
}

/** `not $a == 1` is `(not $a) == 1`: "not" takes only the value right behind it. And nobody sees where the values of a step without brackets end. */
const isLoose = (expr: Expr): boolean => isTest(expr) || (expr.type === "call" && !expr.brackets && expr.args.length > 0);

/** An object longer than this is not shown whole. */
const WHOLE = 30;

/** A value in few letters, in one line. `text` is what the places of `expr` are counted in. */
function shown(text: string, expr: Expr): string {
  switch (expr.type) {
    // Between backticks names are filled in, so it is another thing than a text in quotes.
    case "text": return expr.quote === "`" ? signs(text.slice(expr.span.from, expr.span.to)) : asText(expr.value);
    case "flag": return expr.value ? "yes" : "no";
    case "empty": return "nothing";
    case "list": {
      const { items } = expr;
      if (items.length === 0) return "an empty list";
      const all = items.length > 8 ? "" : `[${items.map((item) => shown(text, item)).join(", ")}]`;
      if (all !== "" && all.length <= 16) return all;
      if (items.length > 1 && items.slice(0, 2).every(isPlain)) return `[${shown(text, items[0])}, ${shown(text, items[1])}${items.length > 2 ? `, +${items.length - 2}` : ""}]`;
      return items.length === 1 ? "[1 item]" : `[${items.length} items]`;
    }
    case "object": {
      const { entries } = expr;
      if (entries.length === 0) return "an empty object";
      const all = entries.length > 8 ? "" : `{${entries.map(({ key, value }) => `${key}: ${shown(text, value)}`).join(", ")}}`;
      if (all !== "" && all.length <= WHOLE) return all;
      const fixed = ({ value }: { value: Expr }) => value.type === "text" || (value.type !== "name" && isPlain(value));
      const some: string[] = [];
      for (const entry of entries) {
        if (!fixed(entry)) break;
        const next = `${entry.key}: ${shown(text, entry.value)}`;
        if (some.length === 2 || (some.length === 1 && some[0].length + next.length + 2 > 24)) break;
        some.push(next);
      }
      if (some.length === 0) some.push(...entries.slice(0, 3).map((entry) => entry.key));
      return `{${some.join(", ")}${entries.length > some.length ? `, +${entries.length - some.length}` : ""}}`;
    }
    default: return written(text, expr);
  }
}

/** One value as a pill. */
export function valueAtom(text: string, expr: Expr, key?: string, path: readonly number[] = []): Atom {
  if (isGap(expr) && key !== undefined) return { ...gap("value", key), ...(path.length > 0 ? { path: [...path] } : {}) };
  const raw = text.slice(expr.span.from, expr.span.to);
  const s = shown(text, expr);
  return { t: expr.type === "name" ? "n" : "v", s, ...(key === undefined ? {} : { key }), ...(path.length > 0 ? { path: [...path] } : {}), ...(s === raw ? {} : { code: raw }) };
}

const gap = (label: string, key: string): Atom => ({ t: "g", s: small(label), key });
/** A place in the script where a value should be, and is not. */
const isEmpty = ({ expr, span }: Slot): boolean => expr.type === "code" && span.from === span.to;

/* -------------------------------------------------------------- conditions */

const COMPARED: Record<string, string> = { "==": "is", "!=": "is not", ">": "is more than", ">=": "is at least", "<": "is less than", "<=": "is at most" };

type Binary = Extract<Expr, { type: "binary" }>;
const isJoin = (expr: Expr): expr is Binary & { op: "and" | "or" } => expr.type === "binary" && (expr.op === "and" || expr.op === "or");
const isTest = (expr: Expr): boolean => expr.type === "not" || (expr.type === "binary" && (isJoin(expr) || expr.op in COMPARED));

/** What stands in the brackets, however many there are, and where that is. */
function unwrapped(expr: Expr, path: number[] = []): [Expr, number[]] {
  while (expr.type === "group") [expr, path] = [expr.inner, [...path, 0]];
  return [expr, path];
}

/** A value that is written out, as far as a test needs it; `undefined` when it is known only when the workflow runs. */
function literalOf(whole: Expr): string | number | boolean | null | undefined {
  const [expr] = unwrapped(whole);
  if (isGap(expr)) return undefined;
  switch (expr.type) {
    case "text": return expr.quote === "`" && expr.value.includes("$") ? undefined : expr.value;
    case "number": case "flag": return expr.value;
    case "empty": return null;
    case "minus": {
      const value = literalOf(expr.value);
      return typeof value === "number" ? -value : undefined;
    }
    default: return undefined;
  }
}

/** Whether a condition always holds, or never; `null` when it depends on something. */
export function alwaysIs(whole: Expr): boolean | null {
  const [expr] = unwrapped(whole);
  if (expr.type === "list") return expr.items.length > 0;
  if (expr.type === "object") return true;
  if (expr.type === "not") {
    const inner = alwaysIs(expr.value);
    return inner === null ? null : !inner;
  }
  if (expr.type !== "binary") {
    const value = literalOf(expr);
    return value === undefined ? null : Boolean(value);
  }
  if (isJoin(expr)) {
    const sides = [alwaysIs(expr.left), alwaysIs(expr.right)];
    const strong = expr.op === "or";
    return sides.includes(strong) ? strong : sides.includes(null) ? null : !strong;
  }
  const [left, right] = [literalOf(expr.left), literalOf(expr.right)];
  // Between two kinds the language has rules of its own.
  if (left === undefined || right === undefined || typeof left !== typeof right) return null;
  if (expr.op === "==") return left === right;
  if (expr.op === "!=") return left !== right;
  if (typeof left !== "number" || typeof right !== "number") return null;
  return expr.op === "<" ? left < right : expr.op === "<=" ? left <= right : expr.op === ">" ? left > right : expr.op === ">=" ? left >= right : null;
}

/**
 * A condition in words. Brackets are atoms of their own, "(" and ")", so that what stands in them can be
 * drawn set in. They stand where a person wrote them around several tests, and wherever "and" and "or"
 * would meet without them. Brackets around a single test, or around all of it, say nothing and are left out.
 */
export function conditionAtoms(text: string, whole: Expr, key: string): Atom[] {
  const always = alwaysIs(whole);
  return [...testAtoms(text, whole, key, [], ""), ...(always === null ? [] : [w(always ? ", so always" : ", so never")])];
}

function testAtoms(text: string, whole: Expr, key: string, at: number[], around: "" | "and" | "or"): Atom[] {
  const [expr, path] = unwrapped(whole, at);
  if (isJoin(expr)) {
    const { op } = expr;
    const inner = [...testAtoms(text, expr.left, key, [...path, 0], op), w(op), ...testAtoms(text, expr.right, key, [...path, 1], op)];
    return around !== "" && (whole.type === "group" || around !== op) ? [w("("), ...inner, w(")")] : inner;
  }
  if (expr.type === "not") {
    const [inner, within] = unwrapped(expr.value, [...path, 0]);
    // `not $paid` says that it is not paid. It was once drawn as its opposite.
    return isTest(inner) || checkOf(text, inner, key, within) ? [w("not"), w("("), ...testAtoms(text, inner, key, within, ""), w(")")] : truth(text, inner, key, within, false, around === "");
  }
  if (expr.type === "binary" && expr.op in COMPARED) {
    const { op, left, right } = expr;
    if (op === "!=" && right.type === "empty") return [side(text, left, key, [...path, 0]), w("has a value")];
    return [side(text, left, key, [...path, 0]), w(COMPARED[op]), side(text, right, key, [...path, 1])];
  }
  return checkOf(text, expr, key, path) ?? truth(text, expr, key, path, true, around === "");
}

/** What is compared, as one pill. A test in it gets the brackets that show how far its "not" reaches. */
function side(text: string, expr: Expr, key: string, path: number[]): Atom {
  const atom = valueAtom(text, expr, key, path);
  const code = atom.code ?? atom.s;
  if (expr.type === "text" && expr.value === "") return { ...atom, s: "an empty text", code };
  return isLoose(expr) ? { ...atom, s: `(${atom.s})`, code } : atom;
}

/** `string.contains($a, "x")`: a step that only checks something says it in its own words, "$a contains "x"". */
function checkOf(text: string, expr: Expr, key: string, path: number[]): Atom[] | null {
  if (expr.type !== "call") return null;
  const template = /^\*Check\* whether (.+)$/.exec(STEP_WORDS[expr.name]?.sentence ?? "")?.[1];
  const keys = expr.args.map((_, index) => `arg:${index}`);
  if (!template || keys.length !== parseTemplate(template).filter((piece) => piece.kind === "slot").length) return null;
  const { atoms } = fill(template, keys, (one) => { const index = Number(one.slice(4)); return [side(text, expr.args[index], key, [...path, index])]; });
  return atoms.map((atom) => (atom.t === "b" ? w(atom.s) : atom));
}

const FIXED = new Set(["number", "text", "empty", "list", "object"]);

/** A single value as a test: `$late`, `not $late`. Everything counts as yes but no, 0, nothing, an empty text and an empty list. */
function truth(text: string, expr: Expr, key: string, path: number[], holds: boolean, alone: boolean): Atom[] {
  const atom = isLoose(expr) ? side(text, expr, key, path) : valueAtom(text, expr, key, path);
  if (expr.type === "code" || expr.type === "flag" || (alone && FIXED.has(expr.type))) return holds ? [atom] : [w("not"), atom];
  // A number counts as yes when it is not 0. "+" can also put two texts together.
  if (expr.type === "binary" && expr.op !== "+") return [atom, w(holds ? "is not" : "is"), { t: "v", s: "0" }];
  return [atom, w(holds ? "counts as yes" : "does not count as yes")];
}

const conditionOf = (text: string, slot: Slot, key: string): Atom[] => (isEmpty(slot) ? [gap("condition", key)] : conditionAtoms(text, slot.expr, key));

/* --------------------------------------------------------------- templates */

/**
 * A template with its values. Bold are the verb, the words directly behind it ("Read the file"), and words
 * that name the thing the step works on ("to the file", "as JSON"). `used`: the values that got a place.
 */
function fill(template: string, written: readonly string[], show: (key: string) => Atom[]): { atoms: Atom[]; used: Set<string> } {
  const atoms: Atom[] = [];
  const used = new Set<string>();
  let before = "";
  parseTemplate(template, written).forEach((piece, index) => {
    if (piece.kind === "slot") {
      const value = show(piece.key);
      atoms.push(...value);
      used.add(piece.key);
      before = value.at(-1)?.s ?? "";
      return;
    }
    if (piece.kind === "verb") atoms.push(b(piece.text));
    else {
      const text = piece.one !== undefined && before === "1" ? piece.one : piece.text;
      const strong = !/^[,:]/.test(text) && ((index === 1 && atoms.length === 1) || /\bthe\b|^as [A-Za-z]/.test(text));
      atoms.push(strong ? b(text) : w(text));
    }
    before = "";
  });
  return { atoms, used };
}

/* -------------------------------------------------------------- one step */

const said = new WeakMap<Step, { script: Script; catalog: Catalog; sentence: Sentence }>();

/** What a step says. For a block: what its head says; its ways have `waySentence`. */
export function sentence(step: Step, ctx: Ctx): Sentence {
  const known = said.get(step);
  if (known && known.script === ctx.script && known.catalog === ctx.catalog) return known.sentence;
  const made = sayStep(step, ctx);
  said.set(step, { script: ctx.script, catalog: ctx.catalog, sentence: made });
  return made;
}

/** The functions of a script by name. One with the name of a step of the language is never called: the language takes its own step. */
const functions = new WeakMap<Script, Map<string, Part>>();
export function functionOf(script: Script, name: string): Part | null {
  let known = functions.get(script);
  if (!known) functions.set(script, (known = new Map(script.parts.filter((part) => part.kind === "def" && !isBuiltIn(part.name)).map((part) => [part.name, part]))));
  return known.get(name) ?? null;
}

const isOwn = (step: Step, ctx: Ctx): boolean => step.kind === "call" && (functionOf(ctx.script, step.name) !== null || ctx.catalog.byId.has(`own:${step.name}`));

/** Under which plain word a value of a call stands. */
export function labelOf(step: Step, key: string, ctx: Ctx): string {
  if (key.startsWith("named:")) return key.slice(6).replace(/#\d+$/, "");
  const at = Number(key.slice(4));
  if (key.startsWith("arg:")) {
    const own = functionOf(ctx.script, step.name)?.params[at];
    if (step.kind === "call" && own) return own.name.slice(1);
    const entry = isOwn(step, ctx) ? null : entryOf(ctx.catalog, step);
    const label = entry && !entry.many ? valueAt(entry, key)?.label : undefined;
    return label === undefined ? `value ${at + 1}` : small(label);
  }
  // `default $x to $a $b` can have a second value as well as `set`.
  const entry = step.kind === "set" ? ctx.catalog.byId.get("set") : entryOf(ctx.catalog, step);
  return SETTINGS[key] ?? small(valueAt(entry ?? NO_ENTRY, key)?.label ?? key);
}

/** The settings of `think` that the catalog has no word for. */
const SETTINGS: Record<string, string> = { as: "answer as", observe: "its thinking", guard: "guard", tools: "tools", stream: "also" };
const NO_ENTRY = { values: [] } as unknown as CatalogStep;

function sayStep(step: Step, ctx: Ctx): Sentence {
  const { script, catalog } = ctx;
  const { text } = script;
  const entry = entryOf(catalog, step);
  const slots = new Map(step.slots.map((slot) => [slot.key, slot]));
  const loop = step.kind === "for" || step.kind === "count";
  const base = { icon: entry?.icon ?? "Box", result: step.kind !== "set" && step.result ? nameAtom(step.result, "result") : null };

  const show = (key: string): Atom[] => {
    const slot = slots.get(key);
    if (!slot) {
      if (key === "name" && step.result) return [nameAtom(step.result, "name")];
      if (loop && key === "item" && step.makes[0]) return [nameAtom(step.makes[0], "name")];
      if (loop && key === "key" && step.makes[1]) return [nameAtom(step.makes[1], "key")];
      return [gap((entry && valueAt(entry, key)?.label) ?? "value", key)];
    }
    if (key === "cond") return conditionOf(text, slot, key);
    if (isEmpty(slot)) return [gap((entry && valueAt(entry, key)?.label) ?? "value", key)];
    const raw = textOf(script, slot.span);
    if (key === "alias") return [{ t: "w", s: raw, key }];
    // `emit order`: the name of the event may stand without quotes.
    if (key === "event" && slot.expr.type === "code") return [{ t: "v", s: `"${raw}"`, key, code: raw }];
    if (slot.expr.type === "text" && entry && valueAt(entry, key)?.resource) return [{ t: "v", s: slot.expr.value === "" ? "no Resource" : ctx.catalog.resources?.nameOf(slot.expr.value) ?? "A Resource that is not here", key, code: raw }];
    return [valueAtom(text, slot.expr, key)];
  };
  const written = [...step.slots.filter((slot) => !isEmpty(slot)).map((slot) => slot.key), ...(step.result ? ["name"] : []), ...(loop ? ["item", "key"].slice(0, step.makes.length) : [])];
  const rowOf = (slot: Slot): Row => ({ label: labelOf(step, slot.key, ctx), atom: show(slot.key)[0] });
  /** A template, and a row for each value it has no place for. */
  const from = (template: string, without: readonly string[] = []): Pick<Sentence, "atoms" | "rows"> => {
    const { atoms, used } = fill(template, written.filter((key) => !without.includes(key)), show);
    const rows = step.slots.filter(({ key }) => !used.has(key) && !without.includes(key)).map(rowOf);
    return { atoms, ...(rows.length > 0 ? { rows } : {}) };
  };

  switch (step.kind) {
    case "code": {
      if (isAsks(step)) return { ...base, icon: "ListChecks", atoms: [b("Ask for values first")], body: asksIn(script, step).map(({ label, isRequired }) => (isRequired ? label : `${label} (optional)`)).join(", ") || textOf(script, step.text) };
      const lines = textOf(script, step.text).split(/\r?\n/);
      const more = lines.length - 1;
      return { ...base, icon: "FileCode", atoms: [b("Script")], body: lines[0].trimEnd(), ...(more > 0 ? { more: `+${more} ${more === 1 ? "line" : "lines"}` } : {}) };
    }
    case "value": return { ...base, icon: "Variable", atoms: [b("Take"), ...show("value")] };
    case "set": return { ...base, ...saySet(step, text, show, from, rowOf) };
    case "call": return sayCall(step, ctx, base, show, from, rowOf);
    case "if": {
      const cond = step.ways[0]?.cond;
      if (step.ways.some((way) => way.kind === "elseif")) return { ...base, atoms: [b("Choose the first that is true")] };
      if (cond) return { ...base, atoms: [b("If"), ...conditionOf(text, cond, "0:cond")] };
      return { ...base, atoms: [b("If"), { t: "n", s: LAST, code: "$" }, w(step.form === "iffalse" ? "does not count as yes" : "counts as yes")] };
    }
    case "group": case "try": {
      const title = slots.get("title");
      const atoms: Atom[] = [title ? { t: "b", s: title.expr.type === "text" ? title.expr.value : textOf(script, title.span), key: "title" } : b(step.kind === "try" ? "Try" : "Do group")];
      // `do $a`: what stands inside knows no other name.
      const only = step.ways[0]?.kind === "catch" ? [] : (step.ways[0]?.makes ?? []);
      if (only.length > 0) atoms.push(w(", with only"), ...listed(only, 0));
      // With one way only, no other place says where the error goes.
      const error = step.ways.length === 1 ? (step.makes[0] ?? (step.ways[0].kind === "catch" ? step.ways[0].makes[0] : undefined)) : undefined;
      if (step.kind === "try" && error) atoms.push(w(", if it fails,"), nameAtom(error, "error"));
      return { ...base, atoms };
    }
    case "for": case "count": return { ...base, ...(sayRange(step, text) ?? from(entry!.sentence)), foot: [w("Next"), nameAtom(step.makes[0])] };
    case "repeat": return { ...base, ...sayRepeat(step.ways[0], from(entry!.sentence)) };
    case "while": return { ...base, ...from(entry!.sentence), foot: [w("Check again")] };
    // The example is for the panel: on the card the prompt counts.
    case "ask": return { ...base, ...from(entry!.sentence, ["like"]) };
    case "return": return { ...base, ...(step.slots.length === 0 && endsWorkflow(step, script) ? { atoms: [b("End the workflow")] } : from(entry!.sentence)) };
    case "think": case "remember": case "forget": {
      const lines = slots.get("text");
      // The one-line forms have a text in quotes; that of `remember` is short and stays in the sentence.
      if (!lines || (step.kind !== "think" && lines.expr.type !== "code")) return { ...base, ...from(entry!.sentence) };
      const body = lines.expr.type === "text" ? lines.expr.value : plainLines(script, step);
      if (body.trim() === "") return { ...base, ...from(entry!.sentence, step.kind === "think" ? [] : ["text"]) };
      const { atoms, rows } = from(entry!.sentence.replace(/\[?: \{text\}\]?/, ""), ["text"]);
      return { ...base, atoms, body, ...(rows ? { rows } : {}) };
    }
    default: return { ...base, ...(entry ? from(entry.sentence) : { atoms: [b(step.name)], rows: step.slots.map(rowOf) }) };
  }
}

/** The key of a name that a way gets: the `$i` of `with $i`, the `$a` of `do $a`. */
export const nameKey = (way: number, index: number): string => `${way}:name:${index}`;

/** The names a way gets, side by side: "$a, $b". */
const listed = (names: readonly NameRef[], way: number): Atom[] => names.flatMap((name, index) => (index === 0 ? [nameAtom(name, nameKey(way, index))] : [w(","), nameAtom(name, nameKey(way, index))]));

/** `range 1 10 2` as the list of a loop: from, to and by, and where they stand in it. */
export function rangeOf(step: Step): { name: string; args: Expr[]; path: number[] } | null {
  const list = step.kind === "for" ? step.slots.find((slot) => slot.key === "list") : undefined;
  if (!list) return null;
  const [expr, path] = unwrapped(list.expr);
  if (expr.type !== "call" || (expr.name !== "range" && expr.name !== "array.range") || expr.args.length < 2 || expr.args.length > 3) return null;
  return { name: expr.name, args: expr.args, path };
}

function sayRange(step: Step, text: string): Pick<Sentence, "atoms"> | null {
  const range = rangeOf(step);
  if (!range) return null;
  const [from, to, by] = range.args.map((arg, index) => valueAtom(text, arg, "list", [...range.path, index]));
  const [item, place] = step.makes;
  return { atoms: [b("Count"), nameAtom(item, "name"), w("from"), from, w("to"), to, ...(by ? [w(", by"), by] : []), ...(place ? [w(", its place is"), nameAtom(place, "key")] : [])] };
}

function sayRepeat({ makes: [number, last] }: Way, { atoms, rows }: Pick<Sentence, "atoms" | "rows">): Pick<Sentence, "atoms" | "rows" | "foot"> {
  const names = [...(number ? [w(", the number of the round is"), nameAtom(number, nameKey(0, 0))] : []), ...(last ? [w(", the result of the round before is"), nameAtom(last, nameKey(0, 1))] : [])];
  return { atoms: [...atoms, ...names], ...(rows ? { rows } : {}), foot: number ? [w("Next"), nameAtom(number)] : [w("Next round")] };
}

/** A calculation longer than this does not fit beside "Set $due to" on a card. */
const LONG = 36;

const IF_EMPTY = "is nothing or an empty text";

function saySet(step: Step, text: string, show: (key: string) => Atom[], from: (template: string) => Pick<Sentence, "atoms" | "rows">, rowOf: (slot: Slot) => Row): Pick<Sentence, "atoms" | "rows" | "body"> {
  const value = step.slots.find((slot) => slot.key === "value");
  const second = step.slots.find((slot) => slot.key === "fallback");
  if (step.form === "default") {
    const { atoms, rows } = from("*Set* {name} to {value}[, or to {fallback}]");
    // Of `$shop.rate` the language looks only at `$shop`.
    const looked = step.result?.path ? [w(second ? ", if" : "if"), nameAtom({ name: step.result.name, path: "" }), w(IF_EMPTY)] : [w(`${second ? ", if" : "if"} it ${IF_EMPTY}`)];
    return { atoms: [...atoms, ...looked], ...(rows ? { rows } : {}) };
  }
  const keep = step.form === "const" ? [w("and keep it")] : [];
  if (!value) return { atoms: [b("Set"), ...show("name"), w("to"), { t: "v", s: "nothing", key: "value" }] };
  const { expr } = value;
  if (expr.type === "object" && expr.entries.length > 0 && step.slots.length === (second ? 2 : 1)) {
    const rows: Row[] = expr.entries.map((entry, index) => ({ label: entry.key, atom: valueAtom(text, entry.value, "value", [index]) }));
    if (second) rows.push(rowOf(second));
    return { atoms: [b("Set"), ...show("name"), ...(second ? [w("to")] : keep)], rows };
  }
  if (step.slots.length === 1) {
    const [inner] = unwrapped(expr);
    if (inner.type === "binary" && !isTest(inner) && value.span.to - value.span.from > LONG && keep.length === 0) return { atoms: [b("Set"), ...show("name"), w("to")], body: written(text, expr) };
  }
  const { atoms, rows } = from(`*Set* {name} to {value}[, or to {fallback} if that ${IF_EMPTY}]`);
  return { atoms: [...atoms, ...keep], ...(rows ? { rows } : {}) };
}

type Base = Pick<Sentence, "icon" | "result">;

function sayCall(step: Step, ctx: Ctx, base: Base, show: (key: string) => Atom[], from: (template: string) => Pick<Sentence, "atoms" | "rows">, rowOf: (slot: Slot) => Row): Sentence {
  const own = isOwn(step, ctx);
  const entry = own ? null : entryOf(ctx.catalog, step);
  const [way] = step.ways;
  const more: Atom[] = [];
  let foot: Atom[] | undefined;
  let words: Pick<Sentence, "atoms" | "rows">;

  if (!own && step.name === "repeat" && way) {
    ({ foot, ...words } = sayRepeat(way, from("*Repeat* {0} times/time")));
  } else {
    if (entry) {
      const { length } = step.slots;
      // `url="…"`: nobody can say here which place of the sentence it belongs to.
      const named = step.slots.some(({ key }) => key.startsWith("named:")) && (!entry.many || !step.slots.some(({ key }) => key === "arg:0"));
      const many = named || (!entry.many && (length > 3 || (length === 3 && step.slots.some(({ expr }) => expr.type === "object" && expr.entries.length > 0))));
      words = many ? { atoms: [b(entry.name)], rows: rowsWithGaps(step, entry, ctx, rowOf) } : from(entry.sentence);
    } else if (step.slots.length > 2) words = { atoms: [b(step.name)], rows: step.slots.map(rowOf) };
    else {
      const named = step.slots.filter((slot) => !slot.key.startsWith("arg:"));
      words = { atoms: [b(step.name), ...step.slots.filter((slot) => slot.key.startsWith("arg:")).flatMap((slot) => show(slot.key))], ...(named.length > 0 ? { rows: named.map(rowOf) } : {}) };
    }
    if (way && way.makes.length > 0) more.push(w(", with"), ...listed(way.makes, 0));
  }
  if (way?.result) more.push(w(", each time into"), nameAtom(way.result, "0:result"));
  const icon = own ? "SquareFunction" : step.name === "repeat" && way ? "Repeat" : base.icon;
  return { ...base, icon, ...words, atoms: [...words.atoms, ...more], ...(foot ? { foot } : {}), ...(own ? { own: true as const } : {}) };
}

/** All values of a call, and a gap for each it needs and does not have. One that is given by its name may be the one that is missing. */
function rowsWithGaps(step: Step, entry: CatalogStep, ctx: Ctx, rowOf: (slot: Slot) => Row): Row[] {
  const missing = step.slots.some(({ key }) => key.startsWith("named:")) ? [] : entry.values.filter((value) => value.required && !step.slots.some((slot) => slot.key === value.key));
  return [...step.slots.map(rowOf), ...missing.map(({ key, label }) => ({ label: labelOf(step, key, ctx), atom: gap(label, key) }))];
}

/** `return` ends the workflow only in main, and not in a block that it would only leave. */
function endsWorkflow(step: Step, script: Script): boolean {
  const place = placeOfStep(script, step.id);
  if (place?.part.kind !== "main") return false;
  for (let { up } = place; up; up = placeOfStep(script, up.id)?.up ?? null) if (["group", "try", "together", "call"].includes(up.kind)) return false;
  return true;
}

/* -------------------------------------------------------------- the ways */

/** What stands on the line of a way: "Then", "Otherwise", "If it fails, $e". Nothing when the block has one way only. */
export function waySentence(step: Step, way: Way, ctx: Ctx): Atom[] {
  const index = step.ways.findIndex((one) => one.id === way.id);
  const { text } = ctx.script;
  switch (way.kind) {
    case "then": return step.ways.length < 2 ? [] : way.cond && step.ways.some((one) => one.kind === "elseif") ? [w("If"), ...conditionOf(text, way.cond, `${index}:cond`)] : [w("Then")];
    case "elseif": return [w("Otherwise if"), ...(way.cond ? conditionOf(text, way.cond, `${index}:cond`) : [gap("condition", `${index}:cond`)])];
    case "else": return [w("Otherwise")];
    case "try": return step.ways.length > 1 ? [w("Try")] : [];
    case "catch": return step.ways.length < 2 ? [] : way.makes[0] ? [w("If it fails,"), nameAtom(way.makes[0], "error")] : [w("If it fails")];
    case "lane": {
      const title = way.marks.find((mark) => mark.name === "title")?.text;
      const atoms = [w(title || `Lane ${index + 1}`)];
      if (way.makes.length > 0) atoms.push(w(", with only"), ...listed(way.makes, index));
      if (way.result) atoms.push(w(", gives"), nameAtom(way.result, `${index}:result`));
      return atoms;
    }
    default: return [];
  }
}

/** The bold words of a step alone: "Read as JSON", "Count the items in". */
export const verbOf = (step: Step, ctx: Ctx): string => sentence(step, ctx).atoms.filter((atom) => atom.t === "b").map((atom) => atom.s).join(" ");

/** What a folded way holds: "3 steps: Set, Add, Log", or what its only step says. */
export function blockWords(way: Way, ctx: Ctx): string {
  const count = countSteps(way.list);
  if (count === 0) return "empty";
  if (count === 1) return `1 step: ${tell(sentence(stepsOf(way.list)[0], ctx))}`;
  const verbs = new Set<string>();
  walk(way.list, (step) => void verbs.add(verbOf(step, ctx)));
  return `${nSteps(count)}: ${[...verbs].join(", ")}`;
}

/** A folded block: what decides, and in words what each way holds. */
export function foldedSentence(step: Step, ctx: Ctx): { atoms: Atom[]; words: string } {
  const { ways } = step;
  const chain = ways.some((way) => way.kind === "elseif");
  if (ways.length < 2) return { atoms: sentence(step, ctx).atoms, words: ways[0] ? blockWords(ways[0], ctx) : "empty" };
  const others = ways.length - 1;
  const atoms = chain ? [b("If"), ...waySentence(step, ways[0], ctx).slice(1), w(","), w(`and ${others} other ${others === 1 ? "way" : "ways"}`)] : sentence(step, ctx).atoms;
  const words = ways.map((way, index) => {
    const count = countSteps(way.list);
    const lead = chain && index === 0 ? "" : `${say(waySentence(step, way, ctx)).replace(/^Otherwise if /, "")}: `;
    return lead + (count === 0 ? "empty" : nSteps(count));
  });
  return { atoms, words: words.join(". ") };
}

/* -------------------------------------------------- the start of a part */

/** More callers than this are only counted. */
const CALLERS = 3;

/** The first card of a part: its name, what it gets, what belongs to it, who calls it. */
export function partSentence(part: Part, ctx: Ctx): PartSentence {
  const { script } = ctx;
  const note = part.note?.text ? { text: part.note.text, section: null } : null;
  if (part.kind === "main") {
    // The comment at the very top says what the workflow is for.
    const [first] = part.list.items;
    const rows = script.parts.slice(1).map((one, index): Row => ({ label: index === 0 ? "has" : "", atom: w(one.kind === "on" ? `on ${one.name}` : one.name), to: one.id }));
    return { icon: "House", atoms: [b(ctx.title || "Start")], result: null, rows, note: first?.type === "section" ? { text: first.text, section: first.id } : null };
  }
  const rows = inputsOf(script, part).map((name, index): Row => ({ label: index === 0 ? "gets" : "", atom: { t: "n", s: name } }));
  const callers = callersOf(script, part);
  const lead = part.kind === "on" ? "sent by" : "called from";
  const numbers = numbersOf(script);
  callers.slice(0, CALLERS).forEach((id, index) => {
    const from = placeOfStep(script, id)!.part;
    rows.push({ label: index === 0 ? lead : "", atom: w(`${from.kind === "on" ? "on " : ""}${from.name}, step ${numbers.get(id)}`), to: from.id, step: id });
  });
  if (callers.length === 0) rows.push({ label: lead, atom: w("nothing yet") });
  const more = callers.length > CALLERS ? { more: `+${callers.length - CALLERS} more` } : {};
  if (part.kind === "def") return { icon: "SquareFunction", atoms: [{ t: "b", s: part.name, key: "name" }], result: null, rows, note, ...more };
  return { icon: "Zap", atoms: [b("When"), { t: "v", s: `"${part.name}"`, key: "name" }, b("happens")], result: null, rows, note, ...more };
}

/* ----------------------------------------------- a step not finished yet */

/** The key an atom has for a value of the catalog. */
export const atomKey = (entry: CatalogStep, key: string): string => (key === "item" ? "name" : key === "cond" && entry.id === "if" ? "0:cond" : key);

/**
 * The sentence of a step that is not in the script yet. `values`: what is written so far, as the script
 * would have it, by the key of the catalog or of the atom. What it needs and does not have is a gap.
 */
export function draftSentence(entry: CatalogStep, values: Readonly<Record<string, string>>, result: string | null = null): Sentence {
  const typed = (key: string): string => (values[key] ?? values[atomKey(entry, key)] ?? "").trim();
  const args = Object.keys(values).filter((key) => /^arg:\d+$/.test(key));
  const written = [...new Set([...entry.values.map((value) => value.key), ...args].filter((key) => typed(key) !== "").concat(gapsOf(entry)))];
  const show = (key: string): Atom[] => {
    const text = typed(key);
    const about = valueAt(entry, key);
    const own = atomKey(entry, key);
    if (text === "") return [gap(about?.label ?? "value", own)];
    if (about?.type === "name") return [key === "alias" ? { t: "w", s: text, key } : { t: "n", s: text, key: own }];
    const expr = entry.id === "think" && key === "text" ? null : readValue(text);
    if (!expr) return [{ t: "v", s: oneLine(text), key: own }];
    return about?.type === "condition" ? conditionAtoms(text, expr, own) : [valueAtom(text, expr, own)];
  };
  const said = fill(entry.sentence, written, show).atoms;
  // "Repeat [times] times" says it twice.
  const atoms = said.map((atom, index) => (atom.t === "g" && said[index + 1]?.s.split(" ")[0] === atom.s ? { ...atom, s: "number" } : atom));
  return { atoms, icon: entry.icon, result: result ? { t: "n", s: result, key: "result" } : null, ...(entry.module === "own" ? { own: true as const } : {}) };
}
