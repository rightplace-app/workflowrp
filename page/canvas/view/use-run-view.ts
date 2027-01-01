/** When the run stands in the place of the panel, and what the steps and the code get of it. */
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { RunDesk } from "../../lib/run/desk.ts";
import { marksOf } from "../../lib/run/marks.ts";
import type { RunMarks } from "../../lib/run/marks.ts";
import type { Run } from "../../lib/run/types.ts";
import type { CanvasEditor } from "../state/editor.ts";
import { useEditorValue } from "../state/use-editor.ts";
import { lockOf } from "./Problem.tsx";
import { useRun } from "./use-run.ts";

export interface RunView {
  /** The panel shows the run. */
  isOn: boolean;
  show(): void;
  /** Puts this run aside. The next one, and whoever asks for it, brings it back. */
  hide(): void;
  /** The panel is about the chosen step again, when that was chosen already. */
  toStep(): void;
  /** The last run, when something went wrong with it. */
  failed: Run | null;
  marks: RunMarks | null;
}

export function useRunView(editor: CanvasEditor, desk: RunDesk | undefined, /** The run was shown when this workflow was left. */ wasOn = false): RunView {
  const script = useEditorValue(editor, (state) => state.script);
  const chosen = useEditorValue(editor, (state) => state.chosen);
  const isPanelOn = useEditorValue(editor, (state) => state.panel);
  const isTyping = useEditorValue(editor, (state) => state.typing !== null);
  const id = useRun(desk, (run) => run?.id ?? null);
  const failed = useRun(desk?.seen, (run) => (run?.problem ? run : null));
  const marks = useMemo(() => marksOf(failed, script), [failed, script]);

  // What was chosen when the run was asked for. Another choice asks for that step.
  const [asked, setAsked] = useState<readonly string[] | null>(() => (wasOn && desk?.get() ? editor.get().chosen : null));
  const [aside, setAside] = useState<string | null>(null);
  // Whoever types a value works on its step.
  useLayoutEffect(() => {
    if (isTyping) setAsked(null);
  }, [isTyping]);

  const show = useCallback(() => {
    setAsked(editor.get().chosen);
    setAside(null);
  }, [editor]);
  const hide = useCallback(() => {
    setAsked(null);
    setAside(desk?.get()?.id ?? null);
  }, [desk]);
  const toStep = useCallback(() => setAsked(null), []);

  const isAsked = asked !== null && (chosen === asked || chosen.length === 0);
  // With no step chosen the panel has nothing else to show, unless the script can not be read.
  const isFree = isPanelOn && chosen.length === 0 && id !== aside && lockOf(script) === undefined;
  const wants = id !== null && !isTyping && (isAsked || isFree);
  // It takes the place of a step only when there is something new to see: not with what the run before said.
  const isNew = useRun(desk?.seen, (run) => run === null || run.id === (desk?.get()?.id ?? null));
  const was = useRef(false);
  const isOn = wants && (isNew || was.current);
  useLayoutEffect(() => void (was.current = isOn), [isOn]);
  return { isOn, show, hide, toStep, failed, marks };
}
