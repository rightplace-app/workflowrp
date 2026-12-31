/** The form in which an answer comes back. A list is JSON in the script, told apart by its example: `as json like ["a text"]`. */
import type { CanvasEditor } from "../../state/editor.ts";

/** What a new list begins with: a list of texts. */
const NEW_LIST = '["a text"]';
export const isList = (text: string): boolean => text.trimStart().startsWith("[");
/** The button that is pressed in, for the words of the script. */
export const formatOf = (as: string, like: string): string => (as === "json" && isList(like) ? "list" : as || "text");

export function chooseForm(editor: Pick<CanvasEditor, "setValue" | "removeValue">, step: string, like: string, format: string): void {
  const isJson = format === "json" || format === "list";
  // The example of a list is none of an object, and the other way round.
  if (like !== "" && (!isJson || isList(like))) editor.removeValue(step, "like");
  if (format === "text") editor.removeValue(step, "as");
  else editor.setValue(step, "as", isJson ? "json" : format);
  if (format === "list") editor.setValue(step, "like", NEW_LIST);
}
