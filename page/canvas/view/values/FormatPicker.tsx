/** In which form the answer of a model comes back, and for JSON an example of it. */
import { useEffect, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { Message } from "./Message.tsx";

/** As the script writes them, besides "list": that is JSON whose example is a list. Without a word it is text. */
const FORMATS: readonly [word: string, label: string][] = [["text", "Text"], ["list", "List"], ["json", "JSON"], ["number", "Number"], ["boolean", "Yes / No"]];

export function FormatPicker({ format, onChoose }: { format: string; onChoose(format: string): void }) {
  return (
    <div className="wf-format" role="radiogroup" aria-label="Comes back as">
      {FORMATS.map(([word, label]) => (
        <button key={word} type="button" role="radio" aria-checked={word === format} className={`wf-format__one${word === format ? " wf-format__one--on" : ""}`} onClick={() => word !== format && onChoose(word)}>{label}</button>
      ))}
    </div>
  );
}

const EXAMPLE = '{\n  "name": "Ada",\n  "amount": 120\n}';

/** As it is read best. What stands in the script and is no JSON, such as `{a: $b}`, is shown as it is. */
const laidOut = (text: string): string => {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
};
const readJson = (text: string): object | null => {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" ? value : null;
  } catch {
    return null;
  }
};

/** Written into the script with every letter that leaves it whole: nothing is lost when one runs the workflow from here. `text`: "" for none. */
export function LikeField({ text, onChange }: { text: string; onChange(json: string | null): void }) {
  const [typed, setTyped] = useState(() => laidOut(text));
  const last = useRef(text);
  // It was changed in the code, or undone.
  useEffect(() => {
    if (text !== last.current) setTyped(laidOut(text));
    last.current = text;
  }, [text]);
  const change = ({ target: { value } }: ChangeEvent<HTMLTextAreaElement>) => {
    setTyped(value);
    const read = value.trim() === "" ? null : readJson(value);
    if (value.trim() !== "" && read === null) return;
    const json = read && JSON.stringify(read);
    last.current = json ?? "";
    onChange(json);
  };
  const isWrong = typed.trim() !== "" && readJson(typed) === null;
  return (
    <>
      <textarea
        className="wf-like" value={typed} placeholder={EXAMPLE} rows={Math.min(14, Math.max(4, typed.split("\n").length))} aria-label="What it looks like" aria-invalid={isWrong || undefined}
        autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} onChange={change}
      />
      {isWrong && <Message kind="bad">Not saved yet. This is no JSON object or list.</Message>}
    </>
  );
}
