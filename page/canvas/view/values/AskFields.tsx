/**
 * The fields of `ask` that are chosen and not typed: who answers, in which form, and an example of it. The same
 * for a step of the script and for one that is not in it yet: a new `ask` has no prompt, and is none of the script.
 */
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { asText } from "../../model/edit-text.ts";
import type { Field } from "../../model/fields.ts";
import type { CanvasEditor } from "../../state/editor.ts";
import type { ValueAt } from "../../state/types.ts";
import { useEditor } from "../../state/use-editor.ts";
import { shown } from "../../state/values.ts";
import { AgentPicker, useAgentChoices } from "./AgentPicker.tsx";
import { FormatPicker, LikeField } from "./FormatPicker.tsx";
import { kindOf } from "./kinds.ts";
import { typingAt, unsavedAt } from "./spots.ts";
import { Label } from "./ValueField.tsx";

export interface AskFieldProps {
  editor: CanvasEditor;
  /** The id of the step, or of the unfinished one. */
  step: string;
  field: Field;
  /** The answer comes back as JSON, so an example of it helps. */
  isJson: boolean;
  warnings?: ReactNode;
  /** Every other field. */
  children: ReactNode;
}

/** The name of the agent as plain words; null when something else stands there, such as `$who`. */
const plainName = (text: string): string | null => (text.trim() === "" ? "" : kindOf(text) === "text" ? shown({ text, plain: false }) : null);

export function AskField({ editor, step, field, isJson, warnings, children }: AskFieldProps) {
  const choices = useAgentChoices();
  const state = useEditor(editor);
  const at: ValueAt = { step, key: field.key };
  const typing = typingAt(state, at);
  // Somebody came here from the prompt with the keys, and has typed nothing: an agent is chosen, so the button gets them.
  const isCome = field.key === "agent" && choices !== null && typing?.where === "panel" && (typing.fresh || typing.text === "") && !typing.outside;
  const button = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isCome) return;
    editor.cancel();
    button.current?.querySelector("button")?.focus({ preventScroll: true });
  }, [isCome, editor]);
  const isEmpty = field.text.trim() === "";
  if (field.key === "agent") {
    const name = plainName(field.text);
    // What is typed on the card, or could not be saved, stays a text in which one can see and mend it.
    if (!choices || name === null || (typing && !isCome) || unsavedAt(state, at)) return children;
    return <div ref={button} className="wf-value-field"><Label text={field.label} help={field.help} /><AgentPicker choices={choices} name={name} onChoose={(chosen) => editor.setValue(step, "agent", asText(chosen))} />{warnings}</div>;
  }
  if (field.key === "as") {
    const choose = (format: string) => {
      if (format !== "json") editor.removeValue(step, "like");
      if (format === "text") editor.removeValue(step, "as");
      else editor.setValue(step, "as", format);
    };
    return <div className="wf-value-field"><Label text={field.label} /><FormatPicker format={field.text || "text"} onChoose={choose} />{warnings}</div>;
  }
  if (field.key === "like") {
    if (!isJson && isEmpty) return null;
    return (
      <div className="wf-value-field">
        <Label text={field.label} help={field.help} aside={isEmpty ? "may stay empty" : ""} />
        <LikeField text={field.text} onChange={(json) => (json === null ? editor.removeValue(step, "like") : editor.setValue(step, "like", json))} />
        {warnings}
      </div>
    );
  }
  return children;
}
