/**
 * The words of the steps: one sentence for each step of the modules, a plain name for each of its
 * values, and the small writing in which a sentence is kept.
 *
 * How a sentence is written:
 *
 * | Written | Means |
 * |---|---|
 * | `*Add*` | The verb, or the few words that stand for it (`*For each*`): always first, once, and the only part in bold |
 * | `{0}` | The first value of a call, that is the slot `arg:0`; `{1}` the second, … |
 * | `{list}` | The value with this key: `list`, `cond`, `value`, … |
 * | `[ to {1} places]` | Only said when a value in it is written |
 * | `{all}` | Every value of a call: "a", "a and b", "a, b and c" |
 * | `{each}` | Every value of a call, side by side |
 * | `days/day` | "days", and "day" when the value just before it is 1 |
 * | `one form\|another form` | The first form that names just as many values as are written; else the last |
 *
 * The order of the values is the order of the sentence, not of the script: `file.write $path $text`
 * is "Write $text to the file $path". Another language needs other sentences, not other code.
 */
import type { CatalogValue } from "./catalog.ts";

/* --------------------------------------------------------------- sentences */

export type Piece =
  | { kind: "verb"; text: string }
  /** `one`: the same words for the case that the value just before them is 1. A text that begins with a comma or a colon stands directly after the piece before it. */
  | { kind: "word"; text: string; one?: string }
  /** The place of a value; `key` as in `Slot.key`. */
  | { kind: "slot"; key: string };

interface Part { optional: boolean; pieces: (Piece | { kind: "list"; joined: boolean })[] }
interface Form { parts: Part[]; /** How many values of a call it names; -1 when it takes any number. */ takes: number }

const CALL = /^arg:\d+$/;
const known = new Map<string, Form[]>();

/**
 * A sentence as pieces, in the order in which they are read.
 *
 * `written` holds the keys of the values that are there. What is optional and not written is left
 * out. A value that must be there always has its slot, so that its gap can be shown. Without `written`
 * the sentence says all it can. A value the sentence has no place for is not among the pieces: who
 * shows a step has to add it, or something of the script would be hidden.
 */
export function parseTemplate(sentence: string, written?: readonly string[]): Piece[] {
  let forms = known.get(sentence);
  if (!forms) known.set(sentence, (forms = sentence.split("|").map(readForm)));
  const calls = written ? written.filter((key) => CALL.test(key)).sort((a, b) => Number(a.slice(4)) - Number(b.slice(4))) : ["arg:0", "arg:1"];
  const form = forms.find((f) => f.takes === calls.length) ?? forms[forms.length - 1]!;

  const out: Piece[] = [];
  for (const part of form.parts) {
    if (part.optional && written && !part.pieces.some((p) => (p.kind === "list" ? calls.length > 0 : p.kind === "slot" && written.includes(p.key)))) continue;
    for (const piece of part.pieces) {
      if (piece.kind === "list") out.push(...listed(calls, piece.joined));
      else out.push(piece);
    }
  }
  return out;
}

/** The pieces as one line of text. `show` gives the text of a value, or of its gap. */
export function say(pieces: readonly Piece[], show: (key: string) => string): string {
  let line = "", before = "";
  for (const piece of pieces) {
    const text = piece.kind === "slot" ? show(piece.key) : piece.kind === "word" && piece.one !== undefined && before === "1" ? piece.one : piece.text;
    line += (line === "" || (piece.kind === "word" && /^[,:]/.test(text)) ? "" : " ") + text;
    before = piece.kind === "slot" ? text : "";
  }
  return line;
}

/** Several values one after the other. With none there is one gap, so that a person sees where to write. */
function listed(keys: readonly string[], joined: boolean): Piece[] {
  const slots: Piece[] = (keys.length ? keys : ["arg:0"]).map((key) => ({ kind: "slot", key }));
  if (!joined) return slots;
  return slots.flatMap((slot, i): Piece[] => (i === 0 ? [slot] : [{ kind: "word", text: i === slots.length - 1 ? "and" : "," }, slot]));
}

function readForm(text: string): Form {
  const parts: Part[] = [];
  // Cut at the brackets: every second part stood inside of them.
  text.split(/[[\]]/).forEach((inner, i) => { if (inner.trim()) parts.push({ optional: i % 2 === 1, pieces: readPieces(inner) }); });
  const all = parts.flatMap((part) => part.pieces);
  const takes = all.some((p) => p.kind === "list") ? -1 : all.filter((p) => p.kind === "slot" && CALL.test(p.key)).length;
  return { parts, takes };
}

function readPieces(text: string): Part["pieces"] {
  const out: Part["pieces"] = [];
  for (const [, verb, key, words] of text.matchAll(/\*([^*]+)\*|\{([^}]+)\}|([^*{]+)/g)) {
    if (verb) out.push({ kind: "verb", text: verb });
    else if (key) out.push(key === "all" || key === "each" ? { kind: "list", joined: key === "all" } : { kind: "slot", key: /^\d+$/.test(key) ? `arg:${key}` : key });
    else if (words?.trim()) out.push(readWords(words.trim()));
  }
  return out;
}

function readWords(text: string): Piece {
  if (!text.includes("/")) return { kind: "word", text };
  const pick = (at: number) => text.split(/\s+/).map((word) => word.split("/")[at] ?? word).join(" ");
  return { kind: "word", text: pick(0), one: pick(1) };
}

/* ------------------------------------------------- words of the language */

/**
 * The steps the language has of its own, besides those with a form of their own such as `if`. A function
 * with one of these names can be written, but never runs: the language takes its own step.
 */
const BUILT_IN = new Set(
  ("add array clear clone const divide empty entries fallback forget get getMeta getType has isDefined isNull keys log merge meta multiply not obj print range repeat say " +
    "setMeta subtract toBoolean toNumber toString trigger type values var wait").split(" "),
);
export const isBuiltIn = (name: string): boolean => BUILT_IN.has(name);

/* ------------------------------------------------------ words for the steps */

/** Label, help, and what the description of the module does not say or says in another way. */
export type ValueWords = readonly [label: string, help: string, more?: Partial<Pick<CatalogValue, "type" | "offered" | "example">>];

export interface StepWords {
  name: string;
  sentence: string;
  help: string;
  /** In the order of the script. For a step that takes any number of values: the one word for each of them. */
  values: readonly ValueWords[];
  /** Other words people type when they look for it. */
  words: string;
  result?: string;
  /** What it gives back, where the kind of value alone does not say it. */
  returns?: string;
  /** For a step that takes any number of values: how many it needs, and the heading above them. */
  many?: { min: number; label: string };
  /** It does the same as this step, under a second name. */
  sameAs?: string;
}

/** The heading and the icon of each module, in the order of the add list. */
export const MODULES: Record<string, { group: string; icon: string }> = {
  math: { group: "Math", icon: "Sigma" },
  string: { group: "Text", icon: "Type" },
  array: { group: "Lists", icon: "List" },
  object: { group: "JSON and objects", icon: "Braces" },
  json: { group: "JSON and objects", icon: "Braces" },
  file: { group: "Files", icon: "File" },
  http: { group: "Web", icon: "Globe" },
  time: { group: "Time", icon: "Clock" },
  random: { group: "Random", icon: "Dices" },
  crypto: { group: "Codes and hashes", icon: "Lock" },
  env: { group: "Environment", icon: "KeyRound" },
  test: { group: "Checks", icon: "FlaskConical" },
};

const offered = { offered: true } as const;
const KEPT = "The list itself stays as it was.";
const FROM_0 = "Counted from 0: the first one is 0.";
const NOT_THERE = "A position is counted from 0. Gives -1 when it is not there.";

const TEXT: ValueWords = ["Text", "The text to work with"];
const LIST: ValueWords = ["List", "The list to work with"];
const OBJECT: ValueWords = ["Object", "The object to work with"];
const NUMBER: ValueWords = ["Number", "The number to work with"];
const POSITION: ValueWords = ["Position", FROM_0];
const END: ValueWords = ["End", "The first position that is not taken any more. Left empty: up to the end", offered];
const ANGLE: ValueWords = ["Angle", "In radians: half a turn is pi, about 3.14"];
const FILL: ValueWords = ["Fill with", "What fills the free places. Left empty: spaces", offered];
const LENGTH: ValueWords = ["Length", "How many characters the text has afterwards"];
const METHOD: ValueWords = ["Method", "How the code is worked out. Left empty: sha256"];
const LOOK_FOR: ValueWords = ["Look for", "Capital and small letters count as different"];
const FILE: ValueWords = ["File", "Where the file is, best with its whole path"];
const ADDRESS: ValueWords = ["Address", "The web address, with https:// at its start"];
const BODY: ValueWords = ["Body", "What is sent: an object, a list or a text", offered];
const HEADERS: ValueWords = ["Headers", "Lines about the request, such as {Authorization: \"…\"}"];
const SETTING: ValueWords = ["Name", "Letters, digits and _ only, such as HOME"];
const TESTED: ValueWords = ["Value", "The value that is looked at"];
const LIMIT: ValueWords = ["Limit", "The number to compare with"];
const MESSAGE: ValueWords = ["Message", "What is said when the test fails"];

const ANSWER = "An object with status, body and headers, or with error when it did not work";
const DONE = "Yes, or an object with error when it did not work";

const PART_OF_TEXT = "*Get* the part of {0} from position {1}[ to just before {2}]";
const REPLACE: StepWords = {
  name: "Replace in a text", sentence: "*Replace* every {1} with {2} in {0}", help: "Puts one text in the place of another, everywhere in a text.",
  values: [TEXT, LOOK_FOR, ["Put instead", "What stands there afterwards"]], words: "change swap substitute exchange", result: "text",
};
const FILL_START: StepWords = {
  name: "Fill up the start of a text", sentence: "*Fill* the start of {0}[ with {2}] up to {1} characters/character", help: "Makes a short text as long as you say: 5 becomes 005. A longer text stays as it is.",
  values: [TEXT, LENGTH, FILL], words: "pad padding zero zeros leading left align", result: "text",
};
const FILL_END: StepWords = {
  name: "Fill up the end of a text", sentence: "*Fill* the end of {0}[ with {2}] up to {1} characters/character", help: "Makes a short text as long as you say. A longer text stays as it is.",
  values: [TEXT, LENGTH, FILL], words: "pad padding trailing right align column", result: "text",
};
const CAPITALS: StepWords = {
  name: "Capital letters", sentence: "*Change* {0} to capital letters", help: "Turns a to z into A to Z. Letters such as é stay as they are.",
  values: [TEXT], words: "upper uppercase upcase caps big", result: "text",
};
const SMALL: StepWords = {
  name: "Small letters", sentence: "*Change* {0} to small letters", help: "Turns A to Z into a to z. Letters such as É stay as they are.",
  values: [TEXT], words: "lower lowercase downcase", result: "text",
};
const REMAINDER: StepWords = {
  name: "Remainder", sentence: "*Get* the remainder of {0} divided by {1}", help: "Tells what is left over when whole numbers are divided: 17 divided by 5 leaves 2.",
  values: [["Number", "The number that is divided"], ["Divide by", "Must not be 0"]], words: "mod modulo modulus rest left over divide %", result: "remainder",
};
const POWER: StepWords = {
  name: "Power", sentence: "*Raise* {0} to the power of {1}", help: "Multiplies a number by itself: 2 to the power of 3 is 2 times 2 times 2.",
  values: [["Number", "The number that is multiplied by itself"], ["Power", "How many times"]], words: "pow exponent square cube ^ **", result: "power",
};
const UNIQUE_ID: StepWords = {
  name: "Unique ID", sentence: "*Make* a unique ID", help: "Makes a text of 36 characters that no other ID has.",
  values: [], words: "uuid guid identifier random code key", result: "id",
};

/** Every step of the modules, read against their descriptions and their source. The add list has them in this order. */
export const STEP_WORDS: Record<string, StepWords> = {
  /* Math */
  "math.add": {
    // Two values turned round: people write `math.add $total 5 into $total`, and mean "Add 5 to $total".
    name: "Add numbers", sentence: "*Add* {1} to {0}|*Add* {all}", help: "Adds numbers together.",
    values: [["Number", "A number, or a name that holds one"]], many: { min: 2, label: "Numbers" }, words: "sum plus total increase +", result: "sum",
  },
  "math.subtract": {
    name: "Subtract a number", sentence: "*Take* {1} from {0}", help: "Takes one number away from another.",
    values: [["From", "The number to begin with"], ["Take away", "The number that is taken from it"]], words: "minus less difference decrease reduce -", result: "difference",
  },
  "math.multiply": {
    name: "Multiply numbers", sentence: "*Multiply* {0} by {1}|*Multiply* {all}", help: "Multiplies numbers.",
    values: [["Number", "A number, or a name that holds one"]], many: { min: 2, label: "Numbers" }, words: "times product *", result: "product",
  },
  "math.divide": {
    name: "Divide a number", sentence: "*Divide* {0} by {1}", help: "Divides one number by another. Dividing by 0 is an error.",
    values: [["Number", "The number that is divided"], ["Divide by", "Must not be 0"]], words: "quotient ratio share over /", result: "quotient",
  },
  "math.mod": REMAINDER,
  "math.modulo": { ...REMAINDER, sameAs: "math.mod" },
  "math.pow": POWER,
  "math.power": { ...POWER, sameAs: "math.pow" },
  "math.sqrt": { name: "Square root", sentence: "*Get* the square root of {0}", help: "Gives the number that makes this one when multiplied by itself: 4 for 16.", values: [["Number", "0 or more"]], words: "sqrt", result: "root" },
  "math.abs": {
    name: "Remove the minus sign", sentence: "*Remove* the minus sign from {0}", help: "Turns -42 into 42. A number that is not below zero stays as it is.",
    values: [NUMBER], words: "abs absolute positive amount distance", result: "amount",
  },
  "math.round": {
    name: "Round a number", sentence: "*Round* {0}[ to {1} places/place]", help: "Rounds to the nearest whole number, or to as many places after the point as you say.",
    values: [NUMBER, ["Places", "How many digits stay after the point. Left empty: none", offered]], words: "decimals decimal precision digits whole integer nearest", result: "rounded",
  },
  "math.floor": { name: "Round down", sentence: "*Round* {0} down", help: "Gives the next whole number below: 3.7 becomes 3.", values: [NUMBER], words: "floor whole integer cut", result: "rounded" },
  "math.ceil": { name: "Round up", sentence: "*Round* {0} up", help: "Gives the next whole number above: 3.2 becomes 4.", values: [NUMBER], words: "ceil ceiling whole integer", result: "rounded" },
  "math.min": {
    name: "Smallest number", sentence: "*Find* the smallest of {all}", help: "Gives the smallest of several numbers, or of the numbers in one list.",
    values: [["Number or list", "Several numbers, or one list of numbers", { example: "[3, 1, 4]" }]], many: { min: 1, label: "Numbers, or one list" }, words: "min minimum least lowest smaller", result: "smallest",
  },
  "math.max": {
    name: "Largest number", sentence: "*Find* the largest of {all}", help: "Gives the largest of several numbers, or of the numbers in one list.",
    values: [["Number or list", "Several numbers, or one list of numbers", { example: "[3, 1, 4]" }]], many: { min: 1, label: "Numbers, or one list" }, words: "max maximum most highest biggest greatest larger", result: "largest",
  },
  "math.random": {
    name: "Random whole number", sentence: "*Pick* a random whole number[ from {0}][ to {1}]", help: "Picks a number by chance, for a game or a sample. For a secret code use the one under Random.",
    values: [["From", "The smallest number that can come. Left empty: 0", offered], ["To", "The largest number that can come. Left empty: 100", offered]], words: "chance dice integer", result: "number",
  },
  "math.sin": { name: "Sine", sentence: "*Get* the sine of {0}", help: "The sine of an angle.", values: [ANGLE], words: "sin angle trigonometry", result: "sine" },
  "math.cos": { name: "Cosine", sentence: "*Get* the cosine of {0}", help: "The cosine of an angle.", values: [ANGLE], words: "cos angle trigonometry", result: "cosine" },
  "math.tan": { name: "Tangent", sentence: "*Get* the tangent of {0}", help: "The tangent of an angle.", values: [ANGLE], words: "tan angle trigonometry", result: "tangent" },
  "math.pi": { name: "The number pi", sentence: "*The number pi*", help: "About 3.14159: how often the width of a circle goes round it.", values: [], words: "circle 3.14 constant", result: "pi" },
  "math.e": { name: "The number e", sentence: "*The number e*", help: "About 2.71828, the number behind steady growth.", values: [], words: "euler 2.718 constant growth", result: "e" },

  /* Text */
  "string.concat": {
    name: "Join texts", sentence: "*Join* {all}", help: "Puts texts together, from the first to the last.",
    values: [["Text", "A text, or a name that holds one"]], many: { min: 2, label: "Texts" }, words: "concat combine glue together +", result: "text",
  },
  "string.length": { name: "Count characters", sentence: "*Count* the characters in {0}", help: "Tells how long a text is. A letter such as é, or an emoji, counts as more than one.", values: [TEXT], words: "length size long letters", result: "length" },
  "string.upper": CAPITALS,
  "string.lower": SMALL,
  "string.trim": { name: "Trim a text", sentence: "*Remove* the spaces around {0}", help: "Takes away spaces and line breaks at the start and at the end.", values: [TEXT], words: "strip clean whitespace blank", result: "text" },
  "string.split": {
    name: "Split a text", sentence: "*Split* {0}[ at each {1}]", help: "Cuts a text into a list of pieces.",
    values: [TEXT, ["Cut at", "What stands between the pieces, such as a comma. Left empty: a space", offered]], words: "separate divide cut explode csv comma lines", result: "parts",
  },
  "string.join": {
    name: "Join a list of texts", sentence: "*Join* the texts in {0}[ with {1} between them]", help: "Makes one text of a list of texts.",
    values: [["List", "The texts to join"], ["In between", "What stands between two texts. Left empty: a space", offered]], words: "concat combine glue implode", result: "text",
  },
  "string.contains": { name: "Check if a text contains another", sentence: "*Check* whether {0} contains {1}", help: "Gives yes or no.", values: [TEXT, LOOK_FOR], words: "includes has find in", result: "found" },
  "string.indexOf": { name: "Find in a text", sentence: "*Find* the first position of {1} in {0}", help: NOT_THERE, values: [TEXT, LOOK_FOR], words: "index search where", result: "position", returns: "A position, or -1" },
  "string.lastIndexOf": { name: "Find the last one in a text", sentence: "*Find* the last position of {1} in {0}", help: NOT_THERE, values: [TEXT, LOOK_FOR], words: "index search where", result: "position", returns: "A position, or -1" },
  "string.substring": {
    name: "Part of a text", sentence: PART_OF_TEXT, help: "Gives the characters between two positions.",
    values: [TEXT, ["Start", FROM_0], END], words: "substring cut slice left first characters", result: "part",
  },
  "string.replace": REPLACE,
  "string.startsWith": { name: "Check how a text starts", sentence: "*Check* whether {0} starts with {1}", help: "Gives yes or no.", values: [TEXT, ["Starts with", LOOK_FOR[1]]], words: "begins prefix", result: "matches" },
  "string.endsWith": { name: "Check how a text ends", sentence: "*Check* whether {0} ends with {1}", help: "Gives yes or no.", values: [TEXT, ["Ends with", LOOK_FOR[1]]], words: "suffix extension", result: "matches" },
  "string.slice": {
    name: "Part of a text, also from its end", sentence: PART_OF_TEXT, help: "Gives the characters between two positions. A position below 0 is counted from the end.",
    values: [TEXT, ["Start", "Counted from 0. -3 means the last three characters"], END], words: "slice cut right last characters", result: "part",
  },
  "string.repeat": {
    name: "Repeat a text", sentence: "*Repeat* the text {0}[ {1} times/time]", help: "Writes the same text several times, one after the other.",
    values: [TEXT, ["Times", "How many times. Left empty: once", offered]], words: "again multiply", result: "text",
  },
  "string.reverse": { name: "Reverse a text", sentence: "*Reverse* the text {0}", help: "Writes a text from its last character to its first. A letter such as é, or an emoji, does not survive this.", values: [TEXT], words: "backwards turn around", result: "text" },
  "string.padLeft": FILL_START,
  "string.padStart": { ...FILL_START, sameAs: "string.padLeft" },
  "string.padRight": FILL_END,
  "string.padEnd": { ...FILL_END, sameAs: "string.padRight" },
  "string.charAt": { name: "One character of a text", sentence: "*Get* the character at position {1} of {0}", help: "Gives an empty text when the text is shorter.", values: [TEXT, POSITION], words: "char letter index", result: "character", returns: "One character" },
  "string.charCodeAt": {
    name: "Code of a character", sentence: "*Get* the code of the character at position {1} of {0}", help: "Gives the number that stands for a character: 65 for A. Gives 0 when the text is shorter.",
    values: [TEXT, POSITION], words: "char ascii letter number", result: "code",
  },
  "string.toUpperCase": { ...CAPITALS, sameAs: "string.upper" },
  "string.toLowerCase": { ...SMALL, sameAs: "string.lower" },
  "string.replaceAll": { ...REPLACE, sameAs: "string.replace" },

  /* Lists */
  "array.length": { name: "Count items", sentence: "*Count* the items in {0}", help: "Tells how many items a list has.", values: [LIST], words: "length size how many number", result: "count" },
  "array.get": { name: "Get an item of a list", sentence: "*Get* the item at position {1} of {0}", help: "Gives one item, or nothing when the list is shorter.", values: [LIST, POSITION], words: "index element pick read at", result: "item" },
  "array.set": {
    name: "Change an item of a list", sentence: "*Set* the item at position {1} of {0} to {2}", help: `Gives back the list with one item changed. ${KEPT}`,
    values: [LIST, POSITION, ["New value", "What stands there afterwards"]], words: "replace update element index put", result: "list",
  },
  "array.push": {
    name: "Add to a list", sentence: "*Add* {1} to the end of {0}", help: "The list gets one item more. A list with a name is changed itself, and the longer list is given back.",
    values: [["List", "The list that grows"], ["Value", "The new item"]], words: "push append insert put item", result: "list",
  },
  "array.first": { name: "First item of a list", sentence: "*Get* the first item of {0}", help: "Gives the first item, or nothing when the list is empty.", values: [LIST], words: "head start", result: "first" },
  "array.last": { name: "Last item of a list", sentence: "*Get* the last item of {0}", help: "Gives the last item, or nothing when the list is empty.", values: [LIST], words: "tail end", result: "last" },
  "array.pop": { name: "Last item of a list, not removed", sentence: "*Get* the last item of {0}", help: `Gives the last item. It is not taken out: ${KEPT.toLowerCase()}`, values: [LIST], words: "pop end", result: "item", sameAs: "array.last" },
  "array.shift": { name: "First item of a list, not removed", sentence: "*Get* the first item of {0}", help: `Gives the first item. It is not taken out: ${KEPT.toLowerCase()}`, values: [LIST], words: "shift start", result: "item", sameAs: "array.first" },
  "array.unshift": {
    name: "Add to the start of a list", sentence: "*Add* {1} to the start of {0}", help: `Gives back the list with one item more. ${KEPT}`,
    values: [LIST, ["Value", "The new first item"]], words: "unshift prepend insert put item front", result: "list",
  },
  "array.slice": {
    name: "Part of a list", sentence: "*Get* the items of {0} from position {1}[ to just before {2}]", help: `Gives the items between two positions. ${KEPT}`,
    values: [LIST, ["Start", "Counted from 0. -3 means the last three items"], END], words: "slice cut some few range", result: "items",
  },
  "array.concat": {
    name: "Join lists", sentence: "*Join* the lists {all}", help: "Makes one long list of several lists.",
    values: [["List", "A list, or a name that holds one"]], many: { min: 2, label: "Lists" }, words: "concat combine merge append together", result: "list",
  },
  "array.reverse": { name: "Reverse a list", sentence: "*Reverse* the order of {0}", help: `Gives back the list from its last item to its first. ${KEPT}`, values: [LIST], words: "backwards turn around", result: "list" },
  "array.sort": { name: "Sort a list", sentence: "*Sort* {0}", help: `Smallest first, or A to Z. Capital letters come before small ones. ${KEPT}`, values: [LIST], words: "order arrange ascending alphabet", result: "sorted" },
  "array.indexOf": { name: "Find in a list", sentence: "*Find* the first position of {1} in the list {0}", help: NOT_THERE, values: [LIST, ["Look for", "The number 5 and the text \"5\" are not the same"]], words: "index search where", result: "position", returns: "A position, or -1" },
  "array.contains": { name: "Check if a list contains something", sentence: "*Check* whether the list {0} contains {1}", help: "Gives yes or no.", values: [LIST, ["Look for", "The number 5 and the text \"5\" are not the same"]], words: "includes has find in", result: "found" },
  "array.unique": { name: "Remove doubles", sentence: "*Remove* the doubles from {0}", help: `Keeps the first of the items that are equal. ${KEPT}`, values: [LIST], words: "unique duplicates distinct same twice", result: "list" },
  "array.flatten": { name: "Unpack lists in a list", sentence: "*Unpack* the lists inside {0}", help: "Puts the items of all inner lists into one single list.", values: [["List", "A list with lists in it"]], words: "flatten flat nested", result: "list" },
  "array.range": {
    name: "List of numbers", sentence: "*Make* a list of the numbers[ from {0}][ to {1}][, by {2}]", help: "Makes a list such as 1, 2, 3, 4, 5. The last number is in it.",
    values: [["From", "The first number. Left empty: 0", offered], ["To", "The last number. Left empty: 10", offered], ["By", "How far it is from one number to the next. Left empty: 1"]], words: "range sequence count series", result: "numbers",
  },
  "array.keys": {
    name: "Keys of a list or an object", sentence: "*List* the keys of {0}", help: "Gives the names in an object, or the positions in a list.",
    values: [["List or object", "What to look into", { type: "any" }]], words: "names positions index", result: "keys",
  },
  "array.values": {
    name: "Values of a list or an object", sentence: "*List* the values of {0}", help: "Gives the values without their names, as a list.",
    values: [["List or object", "What to look into", { type: "any" }]], words: "items", result: "values",
  },
  "array.join": {
    name: "Join a list into a text", sentence: "*Join* the items of {0}[ with {1} between them]", help: "Makes one text of all items.",
    values: [LIST, ["In between", "What stands between two items. Left empty: a comma", offered]], words: "concat combine glue implode csv", result: "text",
  },
  "array.create": {
    name: "Make a list", sentence: "*Make* an empty list|*Make* a list of {all}", help: "Makes a list of the values you give it, or an empty one.",
    values: [["Item", "One item of the list", offered]], many: { min: 0, label: "Items" }, words: "create new array", result: "list",
  },

  /* Objects and JSON */
  "object.keyLength": { name: "Count the entries of an object", sentence: "*Count* the entries of the object {0}", help: "Tells how many entries an object has.", values: [OBJECT], words: "length size how many keys", result: "count" },
  "object.keys": { name: "Names in an object", sentence: "*List* the names in the object {0}", help: "Gives the names of all entries, without their values.", values: [OBJECT], words: "keys fields properties", result: "names" },
  "object.values": { name: "Values in an object", sentence: "*List* the values in the object {0}", help: "Gives the values of all entries, without their names.", values: [OBJECT], words: "fields properties", result: "values" },
  "object.entries": { name: "Entries of an object", sentence: "*List* the entries of the object {0}", help: "Gives a list of pairs. Each pair is a list of a name and its value.", values: [OBJECT], words: "pairs keys fields properties", result: "entries", returns: "A list of pairs" },
  "object.merge": {
    name: "Merge objects", sentence: "*Merge* the objects {all}", help: "Puts the entries of several objects into one. When a name is there twice, the later value stays.",
    values: [["Object", "An object, or a name that holds one"]], many: { min: 2, label: "Objects" }, words: "combine join together assign extend", result: "merged",
  },
  "object.clone": { name: "Copy a value", sentence: "*Copy* {0}", help: "Makes a full copy, with everything that is inside.", values: [["Value", "What is copied"]], words: "clone duplicate deep", result: "copy" },
  "json.parse": { name: "Read JSON", sentence: "*Read* {0} as JSON", help: "Turns JSON text into a value. A text that is not JSON is an error.", values: [["Text", "A text such as {\"id\": 1}"]], words: "parse decode convert object", result: "data" },
  "json.stringify": {
    name: "Write JSON", sentence: "*Write* {0} as JSON[, indented by {1} spaces/space]", help: "Turns a value into JSON text, to store or send it.",
    values: [["Value", "What is written"], ["Spaces", "Puts each entry on a line of its own, set in by this many spaces. Left empty: all on one line"]], words: "stringify encode convert serialize text", result: "text",
  },
  "json.isValid": { name: "Check JSON", sentence: "*Check* whether {0} is valid JSON", help: "Gives yes or no, and never fails.", values: [TEXT], words: "valid validate", result: "valid" },

  /* Files */
  "file.read": { name: "Read a file", sentence: "*Read* the file {0}", help: "Reads all of a text file.", values: [FILE], words: "open load get", result: "text", returns: "The text, or an object with error when it did not work" },
  "file.write": {
    name: "Write a file", sentence: "*Write* {1} to the file {0}", help: "Puts a text into a file. What was in the file is gone. The folder must be there.",
    values: [FILE, ["Text", "What the file holds afterwards"]], words: "save store overwrite create", result: "saved", returns: DONE,
  },
  "file.exists": { name: "Check if a file exists", sentence: "*Check* whether the file {0} exists", help: "Gives yes or no.", values: [FILE], words: "there is", result: "exists" },
  "file.delete": { name: "Delete a file", sentence: "*Delete* the file {0}", help: "Removes a file for good.", values: [FILE], words: "remove erase unlink", result: "deleted", returns: DONE },
  "file.append": {
    name: "Add to a file", sentence: "*Add* {1} to the end of the file {0}", help: "Writes a text after what is in the file already. A file that is not there is made.",
    values: [FILE, ["Text", "What is added"]], words: "append write save log", result: "saved", returns: DONE,
  },

  /* Web */
  "http.get": { name: "Fetch from a web address", sentence: "*Fetch* {0}[, using the headers {1}]", help: "Reads a page or data from the web, and waits up to 30 seconds for it.", values: [ADDRESS, HEADERS], words: "http get request download load api url page", result: "answer", returns: ANSWER },
  "http.post": {
    name: "Send to a web address", sentence: "*Send*[ {1}] to the web address {0}[, using the headers {2}]", help: "Sends data to a web address. An object or a list goes as JSON.",
    values: [ADDRESS, BODY, HEADERS], words: "http post request submit api url", result: "answer", returns: ANSWER,
  },
  "http.put": {
    name: "Replace at a web address", sentence: "*Replace* what is at the web address {0}[ with {1}][, using the headers {2}]", help: "Asks the server to put something new in the place of what is there.",
    values: [ADDRESS, BODY, HEADERS], words: "http put request update api url", result: "answer", returns: ANSWER,
  },
  "http.patch": {
    name: "Update at a web address", sentence: "*Update* what is at the web address {0}[ with {1}][, using the headers {2}]", help: "Asks the server to change only the parts that are sent.",
    values: [ADDRESS, BODY, HEADERS], words: "http patch request change api url", result: "answer", returns: ANSWER,
  },
  "http.delete": { name: "Delete at a web address", sentence: "*Delete* what is at the web address {0}[, using the headers {1}]", help: "Asks the server to remove what is there.", values: [ADDRESS, HEADERS], words: "http delete request remove api url", result: "answer", returns: ANSWER },
  "http.head": {
    name: "Check a web address", sentence: "*Check* the web address {0}[, using the headers {1}]", help: "Asks only for status and headers, without the content.",
    values: [ADDRESS, HEADERS], words: "http head request status ping reachable url", result: "answer", returns: ANSWER,
  },

  /* Time */
  "time.now": { name: "The time now", sentence: "*The time now*", help: "Gives date and time as a text, such as 2026-12-28T15:24:00+01:00.", values: [], words: "date today current clock", result: "now", returns: "A date" },
  "time.timestamp": { name: "The time now, as a number", sentence: "*The time now, as a number*", help: "Gives the milliseconds since the start of 1970. Good for measuring how long something takes.", values: [], words: "timestamp milliseconds unix clock", result: "timestamp" },
  "time.format": {
    name: "Write a date as text", sentence: "*Write* {0} as text", help: "Gives a text such as 2026-12-28T15:24:00+01:00.",
    values: [["Date", "A date as text, or milliseconds since 1970", { type: "date" }]], words: "format convert iso day", result: "date", returns: "A date",
  },
  "time.addDays": {
    name: "Add days to a date", sentence: "*Add* {1} days/day to {0}", help: "Moves a date forward. Use a number below zero to go back.",
    values: [["Date", "A date, or a text such as 2026-12-28", { type: "date" }], ["Days", "How many days"]], words: "plus later due deadline", result: "date", returns: "The new date",
  },
  "time.diffDays": {
    name: "Days between two dates", sentence: "*Days between* {0} and {1}", help: "Counts full days. Below zero when the second date is the earlier one.",
    values: [["First date", "A date, or a text such as 2026-12-28", { type: "date" }], ["Second date", "A date, or a text such as 2026-12-31", { type: "date" }]], words: "difference count age how long", result: "days",
  },
  // The language counts milliseconds. "Wait 5 seconds" over a 5 in the script would be wrong a thousand times over.
  "time.sleep": { name: "Wait", sentence: "*Wait* {0} milliseconds/millisecond", help: "Waits before the next step. 1000 milliseconds are one second.", values: [["Milliseconds", "1000 are one second"]], words: "sleep pause delay seconds" },

  /* Random */
  "random.int": {
    name: "Random whole number, hard to guess", sentence: "*Pick* a random whole number[ from {0}][ to {1}]", help: "Picks a number that nobody can work out in advance, so it is good for codes too.",
    values: [["From", "The smallest number that can come. Left empty: 0", offered], ["To", "The largest number that can come. Left empty: 1", offered]], words: "chance dice integer secure code", result: "number",
  },
  "random.float": { name: "Random number from 0 to 1", sentence: "*Pick* a random number from 0 to 1", help: "Picks a number with a fraction, such as 0.4271. Not for secret codes.", values: [], words: "chance float fraction decimal", result: "number" },
  "random.uuid": UNIQUE_ID,
  "random.choice": { name: "Random item of a list", sentence: "*Pick* a random item from {0}", help: "Picks one item by chance. An empty list is an error.", values: [LIST], words: "choice choose chance draw any", result: "item" },

  /* Codes and hashes */
  "crypto.hash": {
    name: "Hash of a text", sentence: "*Make* the hash of {0}[ with {1}]", help: "Turns a text into a code that cannot be turned back. The same text always gives the same code.",
    values: [TEXT, METHOD], words: "sha256 md5 checksum fingerprint digest", result: "hash",
  },
  "crypto.hmac": {
    name: "Sign a text", sentence: "*Sign* {0} with the key {1}[, using {2}]", help: "Makes a code that only someone with the same key can make. It proves who sent the text.",
    values: [TEXT, ["Secret key", "Use a name here. A key written out can be read by everyone who sees the workflow"], METHOD], words: "hmac signature webhook verify sha256", result: "signature",
  },
  "crypto.base64Encode": { name: "Write as Base64", sentence: "*Write* {0} as Base64", help: "Writes a text with plain letters, digits and signs, for places that take nothing else. It is not secret.", values: [TEXT], words: "encode convert", result: "encoded" },
  "crypto.base64Decode": { name: "Read Base64", sentence: "*Read* {0} as Base64", help: "Turns Base64 back into the text it stands for.", values: [["Text", "The Base64 to read"]], words: "decode convert", result: "text", returns: "The text, or one that begins with error: when it is not Base64" },
  "crypto.uuid": { ...UNIQUE_ID, sameAs: "random.uuid" },

  /* Environment */
  "env.get": {
    name: "Read an environment value", sentence: "*Read* the environment value {0}[, or use {1}]", help: "Reads a setting that is kept outside of the workflow.",
    values: [SETTING, ["Otherwise", "What to use when the setting is not there"]], words: "env variable setting config get", result: "setting",
  },
  "env.set": { name: "Set an environment value", sentence: "*Set* the environment value {0} to {1}", help: "Changes a setting for this run only.", values: [SETTING, ["Value", "The new value, as a text"]], words: "env variable setting config change", result: "changed" },
  "env.has": { name: "Check an environment value", sentence: "*Check* whether the environment value {0} exists", help: "Gives yes or no. An empty setting counts as there.", values: [SETTING], words: "env variable setting config has", result: "exists" },

  /* Checks */
  "test.assertEqual": { name: "Test that two values are the same", sentence: "*Test* that {0} is {1}[, or say {2}]", help: "Reports a failure when they differ. The numbers 5 and 5.0 are the same.", values: [TESTED, ["Should be", "The value that is right"], MESSAGE], words: "assert equal equals check expect" },
  "test.assertNotEqual": { name: "Test that two values differ", sentence: "*Test* that {0} is not {1}[, or say {2}]", help: "Reports a failure when they are the same.", values: [TESTED, ["Should not be", "The value that is wrong"], MESSAGE], words: "assert unequal different check expect not equal" },
  "test.assertTrue": { name: "Test that a value is yes", sentence: "*Test* that {0} is yes[, or say {1}]", help: "Only yes (true) passes. A text or a number does not.", values: [TESTED, MESSAGE], words: "assert true check expect" },
  "test.assertFalse": { name: "Test that a value is no", sentence: "*Test* that {0} is no[, or say {1}]", help: "Only no (false) passes. 0 or an empty text does not.", values: [TESTED, MESSAGE], words: "assert false check expect" },
  "test.assertNull": { name: "Test that there is no value", sentence: "*Test* that {0} has no value[, or say {1}]", help: "Only nothing at all (null) passes. 0 or an empty text does not.", values: [TESTED, MESSAGE], words: "assert null empty nothing missing check expect" },
  "test.assertNotNull": { name: "Test that there is a value", sentence: "*Test* that {0} has a value[, or say {1}]", help: "Everything but nothing at all (null) passes, also 0 and an empty text.", values: [TESTED, MESSAGE], words: "assert not null exists check expect" },
  "test.assertGreater": { name: "Test that a number is more", sentence: "*Test* that {0} is more than {1}[, or say {2}]", help: "Reports a failure when it is the same or less.", values: [TESTED, LIMIT, MESSAGE], words: "assert greater larger above check expect >" },
  "test.assertLess": { name: "Test that a number is less", sentence: "*Test* that {0} is less than {1}[, or say {2}]", help: "Reports a failure when it is the same or more.", values: [TESTED, LIMIT, MESSAGE], words: "assert smaller below check expect <" },
  "test.assertGreaterOrEqual": { name: "Test that a number is at least", sentence: "*Test* that {0} is at least {1}[, or say {2}]", help: "Reports a failure when it is less.", values: [TESTED, LIMIT, MESSAGE], words: "assert greater equal minimum check expect >=" },
  "test.assertLessOrEqual": { name: "Test that a number is at most", sentence: "*Test* that {0} is at most {1}[, or say {2}]", help: "Reports a failure when it is more.", values: [TESTED, LIMIT, MESSAGE], words: "assert less equal maximum check expect <=" },
  "test.assertContains": {
    name: "Test that something is inside", sentence: "*Test* that {0} contains {1}[, or say {2}]", help: "Looks for a text in a text, or for an item in a list.",
    values: [["Text or list", "Where to look"], ["Look for", "The text or the item that should be in it"], MESSAGE], words: "assert contains includes has check expect",
  },
  "test.assertType": { name: "Test the kind of a value", sentence: "*Test* that {0} is of the kind {1}[, or say {2}]", help: "Reports a failure when the value is of another kind.", values: [TESTED, ["Kind", "What the value should be"], MESSAGE], words: "assert type number text list object check expect" },
  "test.fail": { name: "Fail the test", sentence: "*Fail* the test[ and say {0}]", help: "Reports a failure in any case, for a place that should never be reached.", values: [["Message", MESSAGE[1], offered]], words: "assert error wrong stop" },
};
