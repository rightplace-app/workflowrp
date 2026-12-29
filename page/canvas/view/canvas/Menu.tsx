/**
 * The menus of the editor: RightPlace's own, with a key at the end of each row, a reason below what can not
 * be done now, and a second menu that also opens with the keys.
 */
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@rightplace/ui";
import type { KeyboardEvent, ReactNode } from "react";
import type { MenuItem } from "./menu.ts";
import "./menu.css";

export interface MenuState { x: number; y: number; items: MenuItem[] }

/** RightPlace puts its menus into a layer above everything. The second one belongs there, too, or it could lie below the first. */
const layer = (): HTMLElement | null => document.getElementById("above-mask-layer");

/** What the keys mean in the menu, they mean nowhere else. React would tell the canvas around it, too. */
const keep = (event: KeyboardEvent) => event.stopPropagation();
/** Only Enter alone does the marked row. With ⌘ it means "run", and must not delete a step because "Delete" is marked. */
const guard = (event: KeyboardEvent) => {
  if ((event.key !== "Enter" && event.key !== " ") || !(event.metaKey || event.ctrlKey || event.altKey)) return;
  event.preventDefault();
  event.stopPropagation();
};

function Words({ item }: { item: MenuItem }) {
  const Picture = item.icon;
  return (
    <>
      {Picture && <Picture className="wf-icon" size={16} strokeWidth={1.75} aria-hidden="true" focusable="false" />}
      <span className="wf-steps-menu__words">{item.label}{item.why && <span className="wf-steps-menu__why">{item.why}</span>}</span>
      {item.shortcut && <kbd className="wf-steps-menu__keys">{item.shortcut}</kbd>}
    </>
  );
}

function Rows({ items }: { items: readonly MenuItem[] }) {
  return items.map((item, index) => {
    if (item.separator) return <DropdownMenuSeparator key={index} className="wf-steps-menu__line" />;
    if (item.isHeading) return <div key={index} className="wf-steps-menu__heading" role="presentation">{item.label}</div>;
    if (item.children) {
      return (
        <DropdownMenuSub key={index}>
          <DropdownMenuSubTrigger className="wf-steps-menu__row"><Words item={item} /></DropdownMenuSubTrigger>
          <DropdownMenuPortal container={layer()}>
            <DropdownMenuSubContent className="wf-steps-menu wf-steps-menu--second" collisionPadding={8} onKeyDownCapture={guard} onKeyDown={keep}><Rows items={item.children} /></DropdownMenuSubContent>
          </DropdownMenuPortal>
        </DropdownMenuSub>
      );
    }
    return <DropdownMenuItem key={index} disabled={item.disabled} className={`wf-steps-menu__row${item.danger ? " wf-steps-menu__row--danger" : ""}`} onSelect={item.onAction}><Words item={item} /></DropdownMenuItem>;
  });
}

/** After the menu the focus goes back to where one was, unless what was chosen took it to a field, or another menu has it by now. */
function giveBack(event: Event, to: HTMLElement | null | undefined): void {
  event.preventDefault();
  const { activeElement: now } = document;
  if (now !== null && now !== document.body) return;
  // "Open makeInvoice" puts another canvas in the place of the one the menu was opened on.
  const there = to === null || to?.isConnected === false ? document.querySelector<HTMLElement>(".wf-canvas__view") : to;
  there?.focus({ preventScroll: true });
}

/** A menu at a point: under the pointer, or under the button that was pressed. */
export function Menu({ state, onClose, returnFocusTo }: { state: MenuState | null; onClose(): void; returnFocusTo?: HTMLElement | null }) {
  return (
    // It is there while it is closed, too: so it hears whether a key opened it, and then its first row is marked.
    <DropdownMenu open={state !== null} modal={false} onOpenChange={(open) => !open && onClose()}>
      <DropdownMenuTrigger asChild><span className="wf-steps-menu__point" style={{ left: state?.x, top: state?.y }} aria-hidden="true" /></DropdownMenuTrigger>
      {state && (
        <DropdownMenuContent className="wf-steps-menu" align="start" sideOffset={2} alignOffset={2} collisionPadding={8} onKeyDownCapture={guard} onKeyDown={keep} onCloseAutoFocus={(event) => giveBack(event, returnFocusTo)}>
          <Rows items={state.items} />
        </DropdownMenuContent>
      )}
    </DropdownMenu>
  );
}

/** A button with a menu. What it holds is asked for when it opens. */
export function MenuButton({ items, side = "bottom", align = "start", returnFocusTo, children }: { items(): MenuItem[]; side?: "top" | "bottom"; align?: "start" | "center" | "end"; returnFocusTo?: () => HTMLElement | null; children: ReactNode }) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent className="wf-steps-menu" side={side} align={align} sideOffset={side === "top" ? 14 : 8} collisionPadding={8} onKeyDownCapture={guard} onKeyDown={keep} onCloseAutoFocus={(event) => giveBack(event, returnFocusTo?.())}>
        <Late items={items} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const Late = ({ items }: { items(): MenuItem[] }) => <Rows items={items()} />;
