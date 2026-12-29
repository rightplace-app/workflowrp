/**
 * What the language says of a script, in words for somebody who does not know its inner names. "Expected
 * RPAREN, got EOF" means nothing to whoever forgot a bracket. The place is shown beside it, so it is not said.
 */

/** The signs and words of the language, by the names its reader has for them. The others are written as they are called: ENDIF is "endif". */
const SIGNS: Record<string, string> = {
  LPAREN: "(", RPAREN: ")", LBRACKET: "[", RBRACKET: "]", LBRACE: "{", RBRACE: "}", COMMA: ",", DOT: ".", COLON: ":", ASSIGN: "=",
  PLUS: "+", MINUS: "-", STAR: "*", SLASH: "/", PERCENT: "%", EQUALS: "==", NOT_EQUALS: "!=", LESS_THAN: "<", GREATER_THAN: ">",
  LESS_EQUAL: "<=", GREATER_EQUAL: ">=", DECORATOR: "@", COMMENT: "#", SUBEXPRESSION_OPEN: "$(",
};
/** What has no fixed letters. */
const THINGS: Record<string, string> = { NUMBER: "A number", STRING: "A text", BOOLEAN: "“true” or “false”", NULL: "“null”", IDENTIFIER: "A word", VARIABLE: "A name with “$”" };
const ENDS = new Set(["EOF", "NEWLINE"]);
const TOO_EARLY = "The line ends too early.";

const wanted = (kind: string): string =>
  kind === "VARIABLE" ? "A name that begins with “$” is missing here."
  : kind === "IDENTIFIER" ? "A name is missing here."
  : kind === "STRING" ? "A text in quotes is missing here."
  : `“${SIGNS[kind] ?? kind.toLowerCase()}” is missing here.`;

/** `a`, `b` or `c`, each in quotes. */
const oneOf = (names: string): string => names.split(", ").map((name) => `“${name}”`).join(", ").replace(/, (?=[^,]*$)/, " or ");

const RULES: [RegExp, (...found: string[]) => string][] = [
  [/^Expected event name\b/, () => "The name of the event is missing here."],
  [/^Expected (?:property|method) name\b/, () => "A name is missing after the dot."],
  [/^Expected ([A-Z_]+), got [A-Z_]+$/, wanted],
  [/^Unexpected token(?: in function argument)?: ([A-Z_]+)$/, (kind) => (ENDS.has(kind) ? TOO_EARLY : `${THINGS[kind] ?? `“${SIGNS[kind] ?? kind.toLowerCase()}”`} can not stand here.`)],
  [/^Unexpected character: (.)$/u, (letter) => `“${letter}” can not stand here.`],
  [/^Maximum nesting depth exceeded$/, () => "Too many brackets or blocks stand inside each other."],
  // It has only its own word for these two, and no line.
  [/^(?:break|continue)$/, () => "A step wants to leave a loop or go on with its next round, but stands in no loop."],
  [/^Unknown (?:command|function): (.+?)(?:\. Did you mean: (.+)\?)?$/, (name, other) => `There is no step or function with the name “${name}”.${other ? ` Did you mean ${oneOf(other)}?` : ""}`],
];

/** What has no plainer words is said as the language says it: "Division by zero". */
export function plain(message: string): string {
  const text = message.replace(/ at line \d+(, column \d+)?$/, "");
  for (const [rule, say] of RULES) {
    const found = rule.exec(text);
    if (found) return say(...found.slice(1));
  }
  return text;
}
