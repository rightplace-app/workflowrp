// A workflow was deleted elsewhere: all that is left of it is what the page has. The script alone is not
// all of it. What was typed and never got into a line stands behind it, where it does not run.
import type { EditorState } from "../canvas/state/types.ts";

/** The script with everything below it that was typed and is not in it, each on a line of its own. */
export function withTyped({ script, typing, unsaved, unfinished }: Pick<EditorState, "script" | "typing" | "unsaved" | "unfinished">): string {
  const left = [
    ...(typing ? [`Being typed: ${typing.text}`] : []),
    ...unsaved.map(({ text, statement }) => `Typed for "${statement}": ${text}`),
    ...unfinished.map(({ entry, values, result }) => `Not finished: ${[entry, ...Object.values(values), ...(result === null ? [] : ["into", `$${result}`])].join(" ")}`),
  ].map((text) => `# ${text.replace(/\r?\n/g, "\n# ")}\n`);
  if (left.length === 0) return script.text;
  return `${script.text}${script.text === "" || script.text.endsWith("\n") ? "" : "\n"}\n${left.join("")}`;
}
