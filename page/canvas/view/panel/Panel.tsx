/**
 * The panel: the whole form of what is chosen. It keeps no text of its own. Every field shows the one
 * draft of the editor that the card shows, too, so a value is never typed in two places.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { FocusEvent, KeyboardEvent, MouseEvent } from "react";
import { ContextMenu } from "@rightplace/ui";
import type { ContextMenuState } from "@rightplace/ui";
import { usesOfPart } from "../../model/edit.ts";
import type { Ctx } from "../../model/sentence.ts";
import type { Part, Section as Heading } from "../../model/types.ts";
import type { CanvasEditor } from "../../state/editor.ts";
import { useEditor } from "../../state/use-editor.ts";
import { stepMenu } from "../canvas/menu.ts";
import { Icon, iconOf } from "../Icon.tsx";
import { isComposing } from "../StepList.tsx";
import { Thumb } from "../Thumb.tsx";
import { ListBelow } from "../values/ListBelow.tsx";
import { OutsideBar } from "../values/OutsideBar.tsx";
import { focusedIn } from "../values/spots.ts";
import { WordsField } from "../values/WordsField.tsx";
import { runHere } from "./commands.ts";
import { DraftForm } from "./DraftForm.tsx";
import { PartForm } from "./PartForm.tsx";
import { GoRow, Section } from "./Section.tsx";
import { useWholePress } from "./press.ts";
import { headOf, nSteps, shownOf } from "./shown.ts";
import type { Shown } from "./shown.ts";
import { StepForm } from "./StepForm.tsx";
import "../panel.css";

export interface PanelProps {
  editor: CanvasEditor;
  ctx: Ctx;
  /** Shows the code, where the lines of the chosen step are marked. */
  onOpenCode?(): void;
}

export function Panel({ editor, ctx: given, onOpenCode }: PanelProps) {
  const state = useEditor(editor);
  // The editor may be one change ahead of the page around it.
  const ctx = useMemo(() => (given.script === state.script ? given : { ...editor.ctx(), title: given.title }), [given, state.script, editor]);
  const shown = useMemo(() => shownOf(ctx, state), [ctx, state.chosen, state.unfinished]);
  // Kept from step to step: who writes one note often writes the next one, too.
  const [isNotesOpen, setNotesOpen] = useState(false);
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const [asks, setAsks] = useState<string | null>(null);
  const root = useRef<HTMLElement>(null);
  const { onFocus, onBlur } = useKeptFocus(root);
  const press = useWholePress();

  const isGone = state.typing?.outside === "gone";
  if (!shown && !isGone) return null;
  const head = shown ? headOf(shown, ctx) : { icon: "TriangleAlert", title: "Not in the workflow", sub: "" };

  const openMenu = (event: MouseEvent<HTMLButtonElement>) => {
    if (!shown) return;
    const { right, bottom } = event.currentTarget.getBoundingClientRect();
    const items = stepMenu({ editor, run: (command) => runHere(editor, command), hold: () => undefined });
    if (shown.is === "part" && shown.part.kind !== "main") {
      const { id, kind } = shown.part;
      items.push({ label: "", separator: true, onAction: () => undefined }, { label: kind === "on" ? "Delete the event" : "Delete the function", icon: iconOf("Trash2"), danger: true, onAction: () => void (usesOfPart(ctx.script, id).length > 0 ? setAsks(id) : editor.removePart(id)) });
    }
    setMenu({ x: right - 200, y: bottom + 4, items });
  };

  const onKeyDown = (event: KeyboardEvent) => {
    // One layer at a time: the list, the field, then the panel gives the keys back to the canvas.
    if (event.key !== "Escape" || event.defaultPrevented || isComposing(event) || editor.get().typing) return;
    // The menu takes its own Escape. It stands elsewhere on the page, and its keys come through here all the same.
    if (menu || !event.currentTarget.contains(event.target as Node)) return;
    const canvas = root.current?.closest(".wf-editor")?.querySelector<HTMLElement>(".wf-canvas__view");
    if (!canvas) return;
    event.preventDefault();
    event.stopPropagation();
    canvas.focus({ preventScroll: true });
  };

  return (
    <aside ref={root} className="wf-panel" aria-label={shown ? `${head.title}${head.sub && `, ${head.sub}`}` : head.title} tabIndex={-1} onKeyDown={onKeyDown} onFocus={onFocus} onBlur={onBlur} {...press}>
      <div className="wf-panel__head">
        <Icon name={head.icon} size={16} />
        <b className="wf-panel__title" title={head.title}>{head.title}</b>
        <span className="wf-panel__space" />
        <span className="wf-panel__sub">{head.sub}</span>
        {shown && <button type="button" className="wf-head__button" title="More" aria-label="More" aria-haspopup="menu" onClick={openMenu}><Icon name="Ellipsis" /></button>}
        <button type="button" className="wf-head__button" title="Close the panel" aria-label="Close the panel" onClick={() => editor.setPanel(false)}><Icon name="X" /></button>
      </div>
      {/* With another step one begins at its top again. */}
      <div key={shown?.id ?? "gone"} className="wf-panel__body">
        <OutsideBar editor={editor} />
        {shown?.is === "part" && asks === shown.id && <Ask editor={editor} ctx={ctx} part={shown.part} onDone={() => setAsks(null)} />}
        {shown && <Form editor={editor} ctx={ctx} shown={shown} onOpenCode={onOpenCode} notes={{ open: isNotesOpen, onOpen: setNotesOpen }} />}
      </div>
      <Thumb key={`thumb ${shown?.id ?? "gone"}`} />
      <ListBelow editor={editor} ctx={ctx} where="panel" />
      <ContextMenu state={menu} onClose={() => setMenu(null)} keyboard returnFocusTo={root.current} />
    </aside>
  );
}

interface FormProps extends PanelProps { shown: Shown; notes: { open: boolean; onOpen(open: boolean): void } }

function Form({ editor, ctx, shown, onOpenCode, notes }: FormProps) {
  switch (shown.is) {
    case "step": return <StepForm editor={editor} ctx={ctx} step={shown.step} onOpenCode={onOpenCode} notes={notes} />;
    case "draft": return <DraftForm editor={editor} ctx={ctx} draft={shown.draft} entry={shown.entry} />;
    case "part": return <PartForm editor={editor} ctx={ctx} part={shown.part} />;
    case "section": return <HeadingForm editor={editor} ctx={ctx} section={shown.section} />;
    case "several": return <Several editor={editor} ctx={ctx} ids={shown.ids} />;
  }
}

function HeadingForm({ editor, ctx, section }: { editor: CanvasEditor; ctx: Ctx; section: Heading }) {
  return (
    <Section>
      <div className="wf-panel__about">Names the steps that follow. It does nothing when the workflow runs.</div>
      <WordsField editor={editor} ctx={ctx} at={{ step: section.id, key: "text" }} label="Text" />
    </Section>
  );
}

/** So many of the chosen steps are named, the others are counted. */
const NAMED = 20;

/** What can be done with several steps at once stands in their menu. Here one sees which they are. */
function Several({ editor, ctx, ids }: { editor: CanvasEditor; ctx: Ctx; ids: readonly string[] }) {
  return (
    <Section>
      <div className="wf-panel__about">Choose one of them to see its values.</div>
      {ids.slice(0, NAMED).map((id) => <GoRow key={id} editor={editor} ctx={ctx} id={id} />)}
      {ids.length > NAMED && <div className="wf-panel__rest">and {nSteps(ids.length - NAMED)} more</div>}
    </Section>
  );
}

/** A function that is still called is not deleted by the way. */
function Ask({ editor, ctx, part, onDone }: { editor: CanvasEditor; ctx: Ctx; part: Part; onDone(): void }) {
  const count = usesOfPart(ctx.script, part.id).length;
  const [isOne, isEvent] = [count === 1, part.kind === "on"];
  const verb = isEvent ? (isOne ? "sends" : "send") : isOne ? "calls" : "call";
  // The language knows no call of something that is not there: the run ends with an error at that step.
  const then = isEvent ? (isOne ? "It stays, and starts nothing then." : "They stay, and start nothing then.") : isOne ? "It stays, and the workflow stops there with an error." : "They stay, and the workflow stops there with an error.";
  return (
    <div className="wf-value-outside" role="alert">
      <span>{nSteps(count)} still {verb} “{part.name}”. {then}</span>
      <div className="wf-value-outside__buttons">
        <button type="button" className="wf-value-button" onClick={() => (onDone(), editor.removePart(part.id, true))}>Delete it all the same</button>
        <button type="button" className="wf-value-button" onClick={onDone}>Keep it</button>
      </div>
    </div>
  );
}

/**
 * A press can take away the very button that was pressed: the row of a way, a link to another step, or
 * the whole panel. The browser would leave the keys with nobody then, so the panel takes them, and when
 * there is none any more, the canvas.
 */
function useKeptFocus(root: { current: HTMLElement | null }) {
  const had = useRef(false);
  const home = useRef<Element | null>(null);
  const keep = () => {
    if (!had.current || !home.current) return;
    const panel = root.current;
    const now = focusedIn(home.current);
    if (now && now !== home.current.ownerDocument.body) return;
    if (!panel) had.current = false;
    (panel ?? home.current.querySelector<HTMLElement>(".wf-canvas__view"))?.focus({ preventScroll: true });
  };
  useEffect(() => {
    if (!had.current) return;
    // Later than the fields, which look for a better place first.
    const timer = setTimeout(keep, 0);
    return () => clearTimeout(timer);
  });
  useEffect(() => () => void setTimeout(keep, 0), []);
  return {
    onFocus: (event: FocusEvent) => {
      had.current = true;
      home.current = event.currentTarget.closest(".wf-editor");
    },
    // What is taken away sends no word of it here. So this is somebody who went elsewhere.
    onBlur: (event: FocusEvent) => void (event.currentTarget.contains(event.relatedTarget) || (had.current = false)),
  };
}
