/** A value as one reads it: a text without its quotes, a name as a pill, a calculation with its names as pills. */
import type { ReactNode } from "react";
import { readValue } from "../../model/read.ts";
import { shownText } from "./kinds.ts";

/** What is quoted, and the names outside of it. In a text between backticks the names are filled in, too. */
const PIECES = /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)|(\$[A-Za-z_]\w*(?:\.\w+|\[\d+\])*)/g;
const FILLED = /(?<!\\)()(\$[A-Za-z_]\w*(?:\.\w+|\[\d+\])*)/g;

/** The letters are exactly those of the text: a press on one of them can be found again in the field. */
export function ValueText({ text, plain = false }: { text: string; plain?: boolean }) {
  const expr = plain ? null : readValue(text);
  const letters = plain ? text : shownText(text);
  if (plain || (expr?.type === "text" && expr.quote !== "`")) return <>{letters}</>;
  const pieces: ReactNode[] = [];
  let from = 0;
  for (const found of letters.matchAll(expr?.type === "text" ? FILLED : PIECES)) {
    if (!found[2]) continue;
    if (found.index > from) pieces.push(letters.slice(from, found.index));
    pieces.push(<Pill key={found.index} text={found[2]} />);
    from = found.index + found[2].length;
  }
  if (from < letters.length) pieces.push(letters.slice(from));
  return <>{pieces}</>;
}

export const Pill = ({ text }: { text: string }) => <span className="wf-value-pill wf-value-pill--name">{text}</span>;
