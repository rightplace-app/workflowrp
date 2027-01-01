/**
 * Would the runner take this script?
 *
 * The reader (`read.ts`) is kind: it shows a line also when only one version of the language knows it.
 * The program that runs a workflow is strict. One line it cannot read, and not a single step of the
 * script runs. So before an edit is given back, the new script is read here once more the way the
 * runner reads it (robinpath-rs/spec/01-lexer.md and 02-parser.md), letter by letter and without mercy.
 *
 * Only single statements are looked at. Which `endif` closes which `if` is the work of the reader.
 */

/** A statement the runner cannot read. */
export interface Stop {
  /** The first letter of the statement. */
  from: number;
  /** Where the runner gives up. */
  at: number;
  /** One plain sentence. */
  why: string;
}

/* ------------------------------------------------------------------ pieces */

/** `kind`: "number", "text", "name", "word", "mark", "note", "line", "end", a sign, or the word of the language itself. */
interface Piece { kind: string; from: number; to: number; /** Where the runner believes it ends. What touches this is a part of it. */ reach: number }

const WORDS = new Set(
  ("if then else elseif endif def enddef set default as import do enddo while endwhile for endfor in return break continue and or not on endon emit together " +
    "endtogether with endwith repeat var const iftrue iffalse into from to by step key think endthink remember endremember unremember endunremember ask endask " +
    "approve endapprove catch endcatch trigger null").split(" "),
);
/** These can not be the name of a field: `{default: 1}` and `$a . catch`. */
const NO_FIELD = new Set("default import trigger catch think endthink remember endremember unremember endunremember ask endask approve endapprove endcatch".split(" "));

const PIECE = /[ \t\r]+|\\[ \t\r]*\n|(#[^\n]*)|(\n)|(-?\d+(?:\.\d+)?)|("[^"\\]*(?:\\[\s\S][^"\\]*)*(?:"|\\?$)|'[^'\\]*(?:\\[\s\S][^'\\]*)*(?:'|\\?$)|`[^`\\]*(?:\\[\s\S][^`\\]*)*(?:`|\\?$))|(\$\(|==|!=|<=|>=|&&|\|\||[-+*/%=<>()[\]{},.:])|(@\w[\w.-]*\/[A-Za-z_][\w-]*)|(@\w*)|([A-Za-z_]\w*)/y;
const END_THINK = /^[ \t\r]*endthink[ \t\r]*$/gim;
const KINDS = ["", "note", "line", "number", "text", "", "word", "mark", ""];

/** `unseen`: from this piece on the runner sees nothing, for a `think` without `endthink` stands above it. */
function piecesOf(text: string, stops: Stop[]): { pieces: Piece[]; unseen: number } {
  const pieces: Piece[] = [];
  let unseen = Infinity;
  let at = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  /** `think` was read: from the next line on there are words for a model, up to `endthink`. */
  let armed = false;
  /** `remember` was read: its lines end at this word. The runner reads them as steps, quote marks and all. */
  let last = "";
  let wall = -1;
  const add = (kind: string, from: number, reach = at) => pieces.push({ kind, from, to: at, reach });
  while (at < text.length) {
    const from = at;
    const code = text[at];
    if (code === "-" && text.startsWith("---", at)) {
      at = fenceEnd(text, at);
      add("note", from);
      continue;
    }
    if (code === "$" && text[at + 1] !== "(") {
      at = nameEnd(text, at + 1);
      add("name", from);
      continue;
    }
    PIECE.lastIndex = at;
    const found = PIECE.exec(text);
    if (!found) {
      const sign = String.fromCodePoint(text.codePointAt(at)!);
      stops.push({ from: text.lastIndexOf("\n", at) + 1, at, why: `The language does not know the sign "${sign}" here.` });
      at += sign.length;
      continue;
    }
    at = PIECE.lastIndex;
    const index = found.findIndex((one, place) => place > 0 && one !== undefined);
    if (index < 0) continue; // blanks, or a line that goes on in the next one
    const own = found[index];
    if (index === 5) add(own === "&&" ? "and" : own === "||" ? "or" : own, from);
    else if (index === 4 && from < wall && at > wall) {
      // "it's": that mark opens a text which ends at the next one, wherever that is, in another step perhaps.
      // Told once, at the mark. The lines below are still read as steps, so moving them changes nothing here.
      at = wall;
      add("open", from);
    } else if (index === 4) add("text", from, at - hidden(own));
    else if (index === 8) {
      const word = own.toLowerCase();
      add(word === "true" || word === "false" ? "flag" : word === "define" ? "def" : WORDS.has(word) ? word : "word", from);
      if (word === "think") armed = true;
      if ((word === "remember" || word === "unremember") && from > wall) last = `end${word}`;
    } else {
      add(KINDS[index], from);
      if (index === 2 && last !== "") {
        const end = new RegExp(`^[ \\t\\r]*${last}\\b`, "gim");
        end.lastIndex = at;
        wall = end.exec(text)?.index ?? -1;
        last = "";
      }
      if (index === 2 && armed) {
        armed = false;
        END_THINK.lastIndex = at;
        const end = END_THINK.exec(text);
        // Without an end that is told once. The lines below are still read as steps, so what is wrong there is told, too.
        if (end) at = end.index;
        else unseen = Math.min(unseen, pieces.length);
      }
    }
  }
  add("end", at);
  return { pieces, unseen };
}

/** How many letters of a text only say something about the letter behind them. The runner measures the text without them. */
function hidden(text: string): number {
  let count = 0;
  for (let at = text.indexOf("\\"); at >= 0; at = text.indexOf("\\", at + 2)) if (text[0] !== "`" || !"$()".includes(text[at + 1])) count++;
  return count;
}

/** `$order.items[0]`: a bracket belongs to the name when nothing in it has to be worked out. */
function nameEnd(text: string, at: number): number {
  for (;;) {
    while (at < text.length && /[\w.]/.test(text[at])) at++;
    if (text[at] !== "[") return at;
    let open = 1;
    let to = at + 1;
    for (; to < text.length && open > 0; to++) {
      if (text[to] === "[") open++;
      else if (text[to] === "]") open--;
      else if ("+-*/% ".includes(text[to])) return at;
    }
    if (open > 0 || to === at + 2) return at;
    at = to;
  }
}

/** A `---` line, or a whole block of them. */
function fenceEnd(text: string, at: number): number {
  const lineEnd = (from: number) => (text.indexOf("\n", from) + 1 || text.length + 1) - 1;
  let end = lineEnd(at);
  const head = text.slice(at, end).trim();
  const closing = head === "---" ? "---" : /^---cell\s+[A-Za-z_]\w*.*---$/.test(head) ? "---end---" : "";
  if (closing === "") return end;
  while (end < text.length) {
    const start = end + 1;
    end = lineEnd(start);
    if (text.slice(start, end).trim() === closing) break;
  }
  return end;
}

/* -------------------------------------------------------------- statements */

const LEVELS: Record<string, number> = { or: 1, and: 2, "==": 3, "!=": 3, "<": 4, "<=": 4, ">": 4, ">=": 4, "+": 5, "-": 5, "*": 6, "/": 6, "%": 6 };
/** What ends the values of a step that has no brackets. Anything else has to be one more value. */
const AFTER_CALL = new Set(["line", "end", ")", "]", "}", ",", ":", ...Object.keys(LEVELS)]);
const LINE_END = new Set(["line", "end"]);
const VALUE_END = new Set(["line", "end", "note"]);
/** A statement that begins like this is a value. */
const VALUES = new Set(["number", "text", "flag", "null", "name", "(", "[", "{", "$("]);
const DEEPEST = 190;

/** Every statement of the script that the runner cannot read. Empty: it would start. */
export function stopsOf(text: string): Stop[] {
  const stops: Stop[] = [];
  const { pieces, unseen } = piecesOf(text, stops);
  let at = 0;
  let deep = 0;
  const kind = (ahead = 0): string => pieces[Math.min(at + ahead, pieces.length - 1)].kind;
  const said = (): string => (LINE_END.has(kind()) ? "the end of the line" : kind() === "note" ? "a comment" : `"${text.slice(pieces[at].from, pieces[at].to).slice(0, 40).replace(/\s+/g, " ")}"`);
  const stop = (why = `The language can not read ${said()} here.`): never => {
    throw { at: pieces[at].from, why } satisfies Omit<Stop, "from">;
  };
  const take = (...kinds: string[]): boolean => kinds.includes(kind()) && (at++, true);
  const need = (wanted: string, why?: string) => void (take(wanted) || stop(why));
  const skipLines = () => {
    while (kind() === "line") at++;
  };
  /** Whether the next piece belongs to the one before it. */
  const touches = (): boolean => at > 0 && pieces[at].from <= pieces[at - 1].reach;

  const value = (loosest = 1): void => {
    if (++deep > DEEPEST) stop("There are too many brackets in brackets here.");
    while (take("not", "-")); // both hold tighter than any sign between two values
    plain();
    for (;;) {
      if (kind() === ".") {
        at++;
        field();
      } else if (kind() === "[" && touches()) {
        at++;
        value();
        need("]", ONE_LINE);
      } else break;
    }
    for (let level = LEVELS[kind()]; level >= loosest; level = LEVELS[kind()]) {
      at++;
      value(level + 1);
    }
    deep--;
  };
  const field = () => (kind() === "word" || kind() === "flag" || (WORDS.has(kind()) && !NO_FIELD.has(kind())) ? void at++ : stop());
  const plain = () => {
    if (take("number", "text", "flag", "null", "name")) return;
    if (kind() === "[") list();
    else if (kind() === "{") object();
    else if (take("(")) {
      value();
      need(")", LINE_END.has(kind()) ? ONE_LINE : undefined);
    } else if (kind() === "word") call();
    else if (take("$(")) {
      for (let open = 1; open > 0 && kind() !== "end"; at++) open += kind() === "(" || kind() === "$(" ? 1 : kind() === ")" ? -1 : 0;
    } else stop();
  };
  const list = () => {
    at++;
    skipLines();
    while (kind() !== "]" && kind() !== "end") {
      value();
      skipLines();
      if (!take(",")) break;
      skipLines();
    }
    need("]", kind() === "note" ? NO_NOTE : undefined);
  };
  const object = () => {
    at++;
    skipLines();
    while (kind() !== "}" && kind() !== "end") {
      if (take("[")) {
        value();
        need("]");
      } else if (NO_FIELD.has(kind())) stop(`${said()} is a word of the language. As the name of a field it needs quotes around it.`);
      else if (!take("text", "number")) kind() === "note" ? stop(NO_NOTE) : field();
      need(":");
      skipLines();
      value();
      skipLines();
      if (!take(",")) break;
      skipLines();
    }
    need("}", kind() === "note" ? NO_NOTE : undefined);
  };
  /** A step inside of a value: `math.add(1, 2)`, `math.add 1 2`. */
  const call = () => {
    at++;
    if (take(".")) field();
    if (kind() === "(" && touches()) {
      at++;
      while (kind() !== ")" && kind() !== "end") {
        if (LINE_END.has(kind())) stop(ONE_LINE);
        value();
        take(",");
      }
      need(")");
      return;
    }
    while (!AFTER_CALL.has(kind())) {
      if (++deep > DEEPEST) stop("There are too many brackets in brackets here.");
      if (!VALUES.has(kind()) && kind() !== "word") stop(`Without brackets around it a step inside a value takes in everything behind it, and ${said()} can not be one of its values.`);
      if (kind() === "$(") stop("A \"$( … )\" can only be a value of this step when its values stand in brackets.");
      plain();
      deep--;
    }
  };

  const target = () => {
    const { from, to } = pieces[at];
    need("name");
    if (/[.[]/.test(text.slice(from, to))) return;
    for (;;) {
      if (take(".")) need("word");
      else if (take("[")) {
        take("number", "text");
        need("]");
      } else return;
    }
  };
  /** `event`: the name of an event, a text or one word. */
  const event = () => void (take("word", "text") || stop());
  const values = () => {
    while (!VALUE_END.has(kind())) value();
  };
  const argument = () => {
    if (["word", "key", "name"].includes(kind()) && kind(1) === "=") at += 2;
    value();
  };
  const raw = (from: number, word: string) => {
    let last = at;
    let think = false;
    while (pieces[last].kind !== `end${word}` && pieces[last].kind !== "end") think = pieces[last++].kind === "think" || think;
    let open = -1;
    if (word !== "think") for (let place = at; place < last && open < 0; place++) if (pieces[place].kind === "open") open = place;
    if (open >= 0) {
      const mark = pieces[open].from;
      stops.push({ from: pieces[from].from, at: mark, why: `The language takes the ${text[mark]} here for the beginning of a text and never finds "end${word}". Put the whole line in quotes.` });
    }
    const lost = pieces[last].kind === "end" || (from < unseen && last >= unseen);
    const hides = lost && think && word !== "think" && new RegExp(`\\bend${word}\\b`, "i").test(text.slice(pieces[at].from));
    if (hides) stops.push({ from: pieces[from].from, at: pieces[from].from, why: `Behind the word "think" the language takes everything for words to a model, so it never finds "end${word}". Another word has to stand there.` });
    else if (lost) {
      at = from; // that is where it is told; what is below is read as steps
      stop(`"${word}" needs its last word: "end${word}" has to stand on a line of its own below it.`);
    }
    at = last;
  };

  const command = () => {
    at++;
    if (take(".")) field();
    if (take("(")) {
      skipLines();
      while (kind() !== ")" && kind() !== "end") {
        argument();
        take(",");
        skipLines();
      }
      need(")", kind() === "note" ? NO_NOTE : undefined);
    } else while (!VALUE_END.has(kind()) && kind() !== "into" && kind() !== "with") argument();
    if (take("into")) target();
    if (!take("with")) return;
    while (take("name"));
    if (take("into")) target();
  };

  const statement = (): void => {
    const first = at;
    const word = kind();
    if (word === "name" && kind(1) === "=") {
      at += 2;
      value();
    } else if (word === "word" || word === "repeat" || word === "key") command();
    else if (VALUES.has(word)) value();
    else at++; // a word below decides what follows it; any other piece is stepped over
    switch (word) {
      case "if": case "elseif":
        value();
        take("then");
        break;
      case "while":
        value();
        break;
      case "for":
        need("name");
        if (take("from")) {
          value();
          need("to");
          value();
          if (take("by", "step")) value();
        } else {
          need("in");
          value();
        }
        if (take("key")) need("name");
        break;
      case "do":
        if (take("catch")) need("name");
        else {
          while (take("name"));
          if (take("into")) target();
        }
        break;
      case "def":
        need("word");
        while (take("name"));
        break;
      case "catch":
        need("name");
        break;
      case "return":
        if (!VALUE_END.has(kind())) value();
        break;
      case "import":
        need("text");
        if (take("as")) need("word");
        break;
      case "on":
        event();
        break;
      case "emit": case "trigger":
        event();
        values();
        break;
      case "set": case "default": {
        need("name");
        while (kind() === "[") {
          const open = at++;
          const list = `Behind the name "${text.slice(pieces[open - 1].from, pieces[open - 1].to)}" a "[" says which place in it is meant. For a list, "as" has to stand before it.`;
          if (kind() === "]" || LINE_END.has(kind())) stop(list);
          value();
          need("]", list);
          if (VALUE_END.has(kind())) stop(list);
        }
        if (!take("to", "as")) take("=");
        value();
        if (!VALUE_END.has(kind())) value();
        break;
      }
      case "var": case "const":
        need("name");
        if (word === "const" || !VALUE_END.has(kind())) value();
        break;
      case "ask":
        need("text");
        while (!LINE_END.has(kind())) {
          if (take("into")) need("name");
          else if (take("from")) need("text");
          else if (take("as")) need("word");
          else if (kind() === "word" && text.slice(pieces[at].from, pieces[at].to).toLowerCase() === "like") at++, value();
          else stop();
        }
        break;
      case "approve":
        need("text");
        take("text");
        if (kind() === "word" && text.slice(pieces[at].from, pieces[at].to).toLowerCase() === "choose") at++, need("text"), need("into"), need("name");
        break;
      case "think":
        settings();
        raw(first, word);
        break;
      case "remember": case "unremember":
        take("text");
        raw(first, word);
        break;
    }
  };
  /** What may stand behind `think`. */
  const settings = () => {
    let model = false;
    while (!LINE_END.has(kind())) {
      const word = text.slice(pieces[at].from, pieces[at].to).toLowerCase();
      if (take("into")) need("name");
      else if (take("as")) need("word");
      else if (kind() === "word" && ["observe", "memory", "fallback"].includes(word)) {
        at++;
        need(word === "observe" ? "name" : "text");
      } else if (kind() === "word" && word === "stream") at++;
      else if (kind() === "word" && word === "guard") while (!LINE_END.has(kind())) at++;
      else if (!model && take("word", "text")) model = true;
      else return;
    }
  };
  /** The words behind an "@": a value that is none of these ends the line there, and the rest would run as a step. */
  const mark = () => {
    at++;
    while (!LINE_END.has(kind())) {
      if (take("note", "text", "number", "flag", "null", "name", "word")) continue;
      if (kind() === "{") object();
      else stop(`Behind an "@" the language can not read ${said()}. Put quotes around it.`);
    }
  };

  while (kind() !== "end") {
    const { from } = pieces[at];
    deep = 0;
    try {
      if (kind() === "mark") mark();
      else statement();
    } catch (error) {
      const { at: place, why } = error as Stop;
      if (typeof place !== "number") throw error;
      stops.push({ from, at: place, why });
      while (!LINE_END.has(kind())) at++;
    }
  }
  return stops;
}

const ONE_LINE = "A value in round brackets has to stand on one line.";
const NO_NOTE = "A comment can not stand inside of a value.";
