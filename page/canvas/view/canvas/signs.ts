/**
 * What a step says about itself besides its words: that somebody else changed it, and that a value typed
 * here is not saved. A folded block says it for the steps in it, which nobody sees.
 */
import { useMemo } from "react";
import { whenWords } from "../../../lib/when.ts";
import type { CanvasEditor } from "../../state/editor.ts";
import { markOf } from "../../state/outside.ts";
import type { Change, Who } from "../../state/outside.ts";
import { aroundIt } from "../../state/places.ts";
import type { EditorState } from "../../state/types.ts";
import { useEditorValue } from "../../state/use-editor.ts";
import { isSame } from "../../state/values.ts";

/** The mark of a step that somebody else changed: a word, and a sentence for whoever points at it. */
export interface News { word: string; tip: string }

export interface Signs {
  news: News | null;
  /** What was typed and is not saved, and why; "" when there is nothing. */
  unsaved: string;
}
export const NO_SIGNS: Signs = { news: null, unsaved: "" };

const BY: Record<Who, string> = { agent: "by an agent", tab: "in another tab", both: "elsewhere" };
const DONE: Record<Change["what"], string> = { changed: "Changed", new: "Added", moved: "Moved", gone: "Deleted" };

const newsOf = ({ what, was, who, at }: Change): News => ({ word: what, tip: [`${DONE[what]} ${BY[who]}, ${whenWords(at)}`, was].filter(Boolean).join(". ") });

/** For the steps of a script. Asked with `isFolded` it counts what is inside, too. */
export function signsIn({ script, unfinished, elsewhere, unsaved, typing }: Pick<EditorState, "script" | "unfinished" | "elsewhere" | "unsaved" | "typing">): (id: string, isFolded?: boolean) => Signs {
  // The field that is open says it itself.
  const waits = unsaved.filter((one) => !typing || !isSame(one.at, typing.at));
  const marked = elsewhere ? [...elsewhere.steps.keys()].filter((id) => markOf(elsewhere, id)) : [];
  if (waits.length === 0 && marked.length === 0) return () => NO_SIGNS;
  const inside = (ids: readonly string[]): Map<string, number> => {
    const count = new Map<string, number>();
    for (const id of ids) for (const around of aroundIt(script, unfinished, id)) if (around !== id) count.set(around, (count.get(around) ?? 0) + 1);
    return count;
  };
  const [marksInside, waitsInside] = [inside(marked), inside(waits.map((one) => one.at.step))];
  return (id, isFolded = false) => {
    const change = markOf(elsewhere, id);
    const own = waits.filter((one) => one.at.step === id);
    const [changed, lost] = isFolded ? [marksInside.get(id) ?? 0, waitsInside.get(id) ?? 0] : [0, 0];
    return {
      news: change ? newsOf(change)
        : changed > 0 ? { word: "changed inside", tip: `${changed === 1 ? "A step inside was" : `${changed} steps inside were`} changed ${BY[elsewhere!.who]}, ${whenWords(elsewhere!.at)}` }
        : null,
      unsaved: own.length > 0 ? own.map(({ text, why }) => `Not saved: ${text.trim() === "" ? "" : `${text.replace(/\s+/g, " ").trim()}. `}${why}`).join("\n")
        : lost > 0 ? (lost === 1 ? "A value inside is not saved" : `${lost} values inside are not saved`)
        : "",
    };
  };
}

/** The same for the canvas. It changes with a mark or a value that waits, and not with every letter that is typed. */
export function useSigns(editor: CanvasEditor): (id: string, isFolded?: boolean) => Signs {
  const elsewhere = useEditorValue(editor, (state) => state.elsewhere);
  const unsaved = useEditorValue(editor, (state) => state.unsaved);
  const script = useEditorValue(editor, (state) => state.script);
  const open = useEditorValue(editor, (state) => (state.unsaved.length > 0 && state.typing ? JSON.stringify(state.typing.at) : ""));
  return useMemo(() => signsIn(editor.get()), [editor, elsewhere, unsaved, script, open]);
}
