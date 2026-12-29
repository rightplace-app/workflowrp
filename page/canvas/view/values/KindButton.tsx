/** The mark at the left of a value: its kind. A press on it changes the kind, and nothing else ever does. */
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@rightplace/ui";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import type { ValueKind } from "../../model/edit.ts";
import type { Ctx } from "../../model/sentence.ts";
import type { CanvasEditor } from "../../state/editor.ts";
import type { ValueAt } from "../../state/types.ts";
import { editOf, heldAt, shown } from "../../state/values.ts";
import { Icon } from "../Icon.tsx";
import { KIND_ICONS } from "./icons.ts";
import { KIND_NAMES, KINDS, kindOf, turned } from "./kinds.ts";
import { focusRows, KEEP, keepCursor, typingAt } from "./spots.ts";
import { KEEP_FOCUS } from "./ValueInput.tsx";

export interface KindButtonProps {
  editor: CanvasEditor;
  ctx: Ctx;
  at: ValueAt;
  /** What the mark shows: while one types, what Enter would write. */
  kind: ValueKind | null;
  /** Something else to press than the mark, for a list or an object: "Object, 5 entries". */
  children?: ReactNode;
}

export function KindButton({ editor, ctx, at, kind, children }: KindButtonProps) {
  const [isOpen, setOpen] = useState(false);
  const mark = useRef<HTMLButtonElement>(null);
  const name = kind === null ? "Empty" : KIND_NAMES[kind];
  return (
    <DropdownMenu open={isOpen} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button ref={mark} type="button" className={children ? "wf-value-kind wf-value-kind--words" : "wf-value-kind"} tabIndex={children ? 0 : -1} title={`${name}. Press to change the kind`} aria-label={`${name}. Change the kind`} {...KEEP_FOCUS}>
          {children ?? <Icon name={kind === null ? "Pencil" : KIND_ICONS[kind]} size={15} />}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start" className="wf-value-menu" {...KEEP}
        onCloseAutoFocus={(event) => keepCursor(editor, mark.current, event)}
      >
        {isOpen && <Kinds editor={editor} ctx={ctx} at={at} onRows={() => focusRows(mark.current, at)} />}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Kinds({ editor, ctx, at, onRows }: Pick<KindButtonProps, "editor" | "ctx" | "at"> & { onRows(): void }) {
  const { unfinished, unsaved, typing } = editor.get();
  const held = heldAt({ ctx, unfinished }, at);
  if (!held) return null;
  const now = kindOf(held.text);
  // What was typed counts, also when it could not be saved.
  const draft = typingAt({ typing }, at) ?? unsaved.find((one) => one.at.step === at.step && one.at.key === at.key && (one.at.path ?? []).join() === (at.path ?? []).join());
  const typed = draft ? draft.text : shown(held);
  const isDraft = unfinished.some((one) => one.id === at.step);

  const choose = (kind: ValueKind) => {
    const { text, type } = turned(held.text, typed, kind);
    if (typingAt(editor.get(), at)) editor.cancel();
    if (text !== null && !editor.setValue(at.step, at.key, text, at.path)) return;
    // Rows for a list and an object, a field for all others.
    if (kind === "list" || kind === "object") return onRows();
    if (!editor.startTyping(at, "panel", text !== null && text !== held.text)) return;
    if (type !== null && type !== shown(held)) editor.type(type);
  };

  return KINDS.map((kind) => {
    const { text } = turned(held.text, typed, kind);
    // The model says what can not stand here, in its own words.
    const edit = text === null || isDraft || text === held.text ? null : editOf(ctx, at, text);
    const why = edit && !edit.ok ? edit.why : "";
    return (
      <DropdownMenuItem key={kind} disabled={why !== ""} onSelect={() => choose(kind)} className="wf-value-menu__item">
        <Icon name={KIND_ICONS[kind]} size={15} />
        <span className="wf-value-menu__words">{KIND_NAMES[kind]}{why !== "" && <span className="wf-value-menu__why">{why}</span>}</span>
        {kind === now && <Icon name="Check" size={14} className="wf-value-menu__check" />}
      </DropdownMenuItem>
    );
  });
}
