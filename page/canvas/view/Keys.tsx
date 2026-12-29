/** The window with all keys. It is made from the table the handlers and the menus read, so no key stands here that does nothing. */
import { useLayoutEffect, useRef } from "react";
import type { KeyboardEvent } from "react";
import { Modal } from "@rightplace/ui";
import { editorKeyOf, isMac, SHEET, shown, signsOfRow } from "./canvas/keys.ts";
import type { SheetGroup } from "./canvas/keys.ts";
import { Icon } from "./Icon.tsx";
import { isComposing } from "./StepList.tsx";
import { KEEP } from "./values/spots.ts";
import { KEEP_FOCUS } from "./values/ValueInput.tsx";
import "./command.css";

export function Keys({ canRun, onClose }: { canRun: boolean; onClose(): void }) {
  const rows = useRef<HTMLDivElement>(null);
  // The arrows and Page Down move what does not fit into the window.
  useLayoutEffect(() => rows.current?.focus({ preventScroll: true, focusVisible: false } as FocusOptions), []);
  const onKeyDown = (event: KeyboardEvent) => {
    event.stopPropagation();
    if (isComposing(event) || (event.key !== "Escape" && editorKeyOf(event) !== "keys")) return;
    event.preventDefault();
    onClose();
  };
  const groups = SHEET.filter(({ title }) => canRun || title !== "Running");
  return (
    <Modal open onClose={onClose} aria-label="Keys" className="wf-keys" maxWidth={1480} maxHeight="none">
      <div className="wf-keys__inside" {...KEEP} onKeyDown={onKeyDown}>
        {/* A press here leaves the focus with the keys beside it, which the arrows move. */}
        <div className="wf-keys__about" {...KEEP_FOCUS}>
          <h1>Keys</h1>
          <p>Everything the pointer does, the keys do too. The menus show them, and “?” opens this window.</p>
          <p className="wf-keys__quiet">
            {isMac ? "On Windows and Linux ⌘ is Ctrl and ⌥ is Alt. " : ""}RightPlace’s own keys are left alone: {shown("mod+KeyD")} and {shown("mod+shift+KeyD")} split the window, so Duplicate is {shown("alt+shift+ArrowDown")}. {shown("mod+KeyK")} begins its keys for panes, so everything by name is {shown("mod+shift+KeyK")}.
          </p>
        </div>
        <div ref={rows} className="wf-keys__rows" tabIndex={0} role="group" aria-label="All keys">
          <div className="wf-keys__columns">{groups.map((group) => <Group key={group.title} group={group} />)}</div>
        </div>
        <button type="button" className="wf-keys__close" title="Close" aria-label="Close" onClick={onClose}><Icon name="X" /></button>
      </div>
    </Modal>
  );
}

function Group({ group: { title, rows } }: { group: SheetGroup }) {
  return (
    <section className="wf-keys__group">
      <h2>{title}</h2>
      <dl>
        {rows.map((row) => (
          <div key={row.words} className="wf-keys__row">
            <dt>{signsOfRow(row).map((signs, at) => <span key={at} className="wf-keys__one">{signs.map((sign, index) => <kbd key={index}>{sign}</kbd>)}</span>)}</dt>
            <dd>{row.words}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
