import { useEffect } from "react";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import type { CanvasEditor } from "../canvas/state/editor.ts";
import { useEditorValue } from "../canvas/state/use-editor.ts";
import type { CodeCursor } from "../canvas/view/Editor.tsx";
import { stepOfRun, useClock, useRun } from "../canvas/view/use-run.ts";
import { footerItems, leftToDo, runItem, type FooterAction } from "../lib/footer-items.js";
import type { RunDesk } from "../lib/run/desk.ts";
import { focusWork } from "../lib/use-focus-back.js";
import { useFooter } from "../lib/use-footer.js";
import { MAIN, rowFor } from "../lib/workflow-parts.js";

/** What was done stands in the footer for so long. */
const NOTICE_MS = 8_000;

export interface WorkflowFooterProps {
  ctx: AppletCtx;
  editor: CanvasEditor;
  name: string;
  /** Where the cursor stands in the code; null while no code is shown. */
  cursor: CodeCursor | null;
  /** Why the workflow could not be saved; null when it could. */
  failed: string | null;
  run: RunDesk;
  onRetry(): void;
  onRun(): void;
  /** Shows the steps, when only the code is there. */
  onSteps(): void;
  /** Shows a line in the code. */
  onLine(line: number): void;
}

/** The words in RightPlace's footer. It draws nothing here, and is a part of its own so that a typed letter does not draw the whole editor again. */
export function WorkflowFooter({ ctx, editor, name, cursor, failed, run: desk, onRetry, onRun, onSteps, onLine }: WorkflowFooterProps) {
  const state = useEditorValue(editor, (now) => now);
  const { notice, script, part } = state;
  // Asked for anew only when the run goes over into another state, and with every second of it: not with each line it writes.
  useRun(desk.seen, stepOfRun);
  const run = desk.seen.get();
  const now = useClock(run);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => editor.hush(), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [editor, notice]);

  const act = (action: FooterAction) => {
    const now = editor.get();
    switch (action) {
      case "retry": return onRetry();
      case "problem": return onLine(now.script.problems.find((problem) => problem.locks)?.line ?? 1);
      case "unsaved": {
        // The panel asks about it already, or would if it was open.
        if (now.typing?.outside) return onSteps(), editor.setPanel(true);
        const [first] = now.unsaved;
        if (!first) return;
        onSteps();
        editor.choose(first.at.step);
        editor.setPanel(true);
        return void editor.startTyping(first.at, "panel");
      }
      case "unfinished": {
        const [first] = now.unfinished;
        onSteps();
        return first && editor.choose(first.id);
      }
      // One after another, beginning behind the chosen one.
      case "fix": {
        const left = leftToDo(editor.ctx());
        const next = left[(left.indexOf(now.chosen.at(-1) ?? "") + 1) % left.length];
        if (next === undefined) return;
        onSteps();
        return editor.choose(next);
      }
      case "changed": return onSteps(), void editor.chooseChanged();
      case "undo-elsewhere": return void editor.undoElsewhere();
      case "run": return onRun();
      case "rename": return void editor.renameLeft();
      case "undo": return void editor.undo();
    }
  };
  const row = rowFor(script, part);
  const label = [name.trim(), ...(row.id === MAIN.id ? [] : [row.label])].filter(Boolean).join(" › ");
  useFooter(ctx, label, footerItems(state, editor.ctx(), cursor, failed, run && runItem(run, state, desk.isOwn(run), now), editor.canUndoElsewhere()), (id) => {
    act(id as FooterAction);
    // The button is not there any more, and one goes on with the keys.
    focusWork();
  });
  return null;
}
