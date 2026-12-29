/** What every piece of the canvas needs. It stays the same while one works, so nothing is drawn again because of it. */
import { createContext, useContext } from "react";
import type { Measure } from "../../layout/types.ts";
import type { CanvasEditor } from "../../state/editor.ts";
import type { Typing } from "../../state/types.ts";
import { useEditorValue } from "../../state/use-editor.ts";

export interface Desk {
  editor: CanvasEditor;
  measure: Measure;
  /** Before something is folded: this stays where it is on the screen, and the rest moves. */
  hold(id: string): void;
  /** Opens the menu of a step below this button. */
  openMenu(id: string, button: Element): void;
  /** Opens the window with all steps there are. */
  onAll?(): void;
}

export const DeskContext = createContext<Desk | null>(null);

export function useDesk(): Desk {
  const desk = useContext(DeskContext);
  if (!desk) throw new Error("A piece of the canvas stands outside of it.");
  return desk;
}

/** What is typed in one of these steps, and only there: so a letter draws the card again that it is typed in, and no other. */
export function useTyping(ids: string | readonly string[]): Typing | null {
  const { editor } = useDesk();
  return useEditorValue(editor, ({ typing }) => (typing && (typeof ids === "string" ? ids === typing.at.step : ids.includes(typing.at.step)) ? typing : null));
}
