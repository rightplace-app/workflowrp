/** Says what was just done to those who do not see the canvas change. Nobody sees this: the footer shows the same. */
import { useEffect, useRef, useState } from "react";
import type { CanvasEditor } from "../state/editor.ts";
import { toldOf } from "./told.ts";

/** The same words twice would not be read again, so every second time a blank stands behind them that nobody hears. */
const again = (text: string) => (before: string): string => (before === text ? `${text}\u00a0` : text);

/** `also`: what the editor itself does not know, as how large the canvas is shown. */
export function Told({ editor, also }: { editor: CanvasEditor; also: { text: string } | null }) {
  const [text, setText] = useState("");
  const before = useRef(editor.get());
  useEffect(() => {
    before.current = editor.get();
    return editor.subscribe(() => {
      const now = editor.get();
      const words = toldOf(before.current, now);
      before.current = now;
      if (words !== null) setText(again(words));
    });
  }, [editor]);
  useEffect(() => {
    if (also) setText(again(also.text));
  }, [also]);
  return <div className="wf-told" role="status">{text}</div>;
}
