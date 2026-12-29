/**
 * The one line that makes a script readable again, when nothing else can be meant: a block that is open,
 * and whose lines say by how far they are indented where it ends. Then `endif` belongs behind the last
 * of them. Anything less certain is left to the person.
 */
import { lineAt, readScript, textOf, walk } from "./read.ts";
import type { Script } from "./types.ts";

export interface MissingEnd {
  /** The block that is open, as it is written: "if". */
  word: string;
  /** What is missing: "endif". */
  end: string;
  /** The line it begins in, and the line behind which the end belongs. */
  line: number;
  after: number;
  /** The next line that is not empty. It does not belong to the block any more; `null` at the end of the script. */
  next: number | null;
  /** Why it is open: "Line 40 closes the loop round it, but no “endif” comes before that." */
  why: string;
  /** The script with the line in it. */
  text: string;
}

/** These stand as far out as the head of their block, and still belong to it. */
const MIDDLE = /^(else|elseif|catch)\b/i;
const CLOSES: Record<string, string> = { endfor: "loop", endwhile: "loop", enddef: "function", endon: "event" };

const indentOf = (line: string): string => /^[ \t]*/.exec(line)![0];

export function missingEnd(script: Script): MissingEnd | null {
  const [problem, more] = script.problems.filter(({ locks }) => locks);
  if (!problem?.end || more) return null;
  const { end, line, span } = problem;
  const lines = script.text.split("\n");
  const own = indentOf(lines[line - 1]);
  let after: number | null = null;
  let next: number | null = null;
  // The head of the block can go over several lines itself.
  for (let at = lineAt(script, span.to); at < lines.length; at++) {
    if (lines[at].trim() === "") continue;
    const indent = indentOf(lines[at]);
    const isInside = (indent.length > own.length && indent.startsWith(own)) || (indent === own && after !== null && MIDDLE.test(lines[at].trim()));
    if (!isInside) {
      next = at + 1;
      break;
    }
    after = at + 1;
  }
  // Nothing stands further in than the head: only the person knows what belongs to the block.
  if (after === null) return null;

  const behind = lines.slice(0, after).join("\n").replace(/\r$/, "").length;
  const text = `${script.text.slice(0, behind)}${script.eol}${own}${end}${script.text.slice(behind)}`;
  if (!isClosedBy(readScript(text), span.from, after + 1, end)) return null;
  return { word: textOf(script, span).split(/\s/)[0], end, line, after, next, why: whyOf(lines, end, next), text };
}

/** The proof: all of it can be read, and the block that was open ends with the new line. */
function isClosedBy(script: Script, from: number, line: number, end: string): boolean {
  if (script.problems.some(({ locks }) => locks)) return false;
  for (const part of script.parts) {
    if (part.head?.from === from) return script.text.slice(0, part.lines.to).trimEnd().endsWith(end) && lineAt(script, script.text.slice(0, part.lines.to).trimEnd().length - 1) === line;
    let isIt: boolean | null = null;
    walk(part, (step) => void (step.text.from === from && step.ways.length > 0 && (isIt = step.end !== null && lineAt(script, step.end.from) === line)));
    if (isIt !== null) return isIt;
  }
  return false;
}

function whyOf(lines: readonly string[], end: string, next: number | null): string {
  if (next === null) return `The script ends, and no “${end}” comes before that.`;
  const [word] = lines[next - 1].trim().toLowerCase().split(/\s/);
  if (!/^end[a-z]+$/.test(word)) return `Line ${next} stands outside of it, and no “${end}” comes before that.`;
  return `Line ${next} closes the ${CLOSES[word] ?? "block"} round it, but no “${end}” comes before that.`;
}
