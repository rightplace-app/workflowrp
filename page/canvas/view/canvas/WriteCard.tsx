/**
 * The card in which a new step is being written. One writes what should happen; Enter takes the step
 * that is marked in the list of what fits. That list is `AddList`.
 */
import { useLayoutEffect, useRef } from "react";
import type { KeyboardEvent } from "react";
import type { WriteBox } from "../../layout/types.ts";
import { useEditorValue } from "../../state/use-editor.ts";
import { Icon } from "../Icon.tsx";
import { ADD_ROW } from "./AddList.tsx";
import { useDesk } from "./context.ts";

export function WriteCard({ box }: { box: WriteBox }) {
  const { editor } = useDesk();
  const text = useEditorValue(editor, (state) => state.adding?.text ?? "");
  const row = useEditorValue(editor, (state) => state.adding?.row ?? 0);
  const field = useRef<HTMLInputElement>(null);
  const { list, at } = box.place;
  // The cursor goes with the card, also when it opens at another place. At once, so that the letter which opened it comes in, too.
  useLayoutEffect(() => field.current?.focus({ preventScroll: true }), [list, at]);

  const press = (event: KeyboardEvent) => {
    event.stopPropagation();
    // A word that is still being composed (Korean, Japanese, Chinese) takes these keys itself.
    // WebKit says so only with the number 229 for the last key of a word.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    // Shift and Enter opens the next line. So do ⌘ and Enter where nothing can run: else they run the workflow (`run-press.ts`), and do not get this far.
    if (event.key === "Enter") editor.pick(undefined, event.shiftKey || event.metaKey || event.ctrlKey ? "more" : "fill");
    else if (event.key === "Escape") editor.cancel();
    else if (event.key === "ArrowDown") editor.moveRow(1);
    else if (event.key === "ArrowUp") editor.moveRow(-1);
    else return;
    event.preventDefault();
  };
  return (
    <div className="wf-write" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} data-own>
      <div className="wf-card__icon"><Icon name="Plus" size={14} /></div>
      <input
        ref={field} className="wf-write__field" value={text} placeholder="What should happen here?" aria-label="What should happen here?"
        role="combobox" aria-expanded="true" aria-controls="wf-add-list" aria-activedescendant={`${ADD_ROW}${row}`}
        autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
        onChange={(event) => editor.typeAdd(event.target.value)} onKeyDown={press}
      />
    </div>
  );
}
