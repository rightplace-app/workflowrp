/** The bar at the bottom of the canvas while several steps are chosen: what can be done with all of them. */
import { countChosen } from "../../state/places.ts";
import { useEditor } from "../../state/use-editor.ts";
import { whyApart } from "../../state/statement.ts";
import { Icon } from "../Icon.tsx";
import { keysOf } from "./keys.ts";
import { MenuButton } from "./Menu.tsx";
import { putMenu, stepMenu } from "./menu.ts";
import type { MenuDesk, MenuItem } from "./menu.ts";
import "./several.css";

export interface SeveralBarProps {
  desk: MenuDesk;
  /** The canvas gets the keys back when a menu of the bar closes. */
  canvas(): HTMLElement | null;
}

/** So much more room than usual a step needs below it, to stand above the bar: on a narrow canvas the bar stands above the zoom row (several.css). */
export const underBar = (width: number): number => (width - 24 <= 548 ? 54 : 14);

/** The big menu without what stands in the bar already, and without a line that has nothing below it. */
function others(items: MenuItem[]): MenuItem[] {
  const rest = items.filter(({ label }) => label !== "Put into …" && label !== "Duplicate" && !label.startsWith("Delete"));
  return rest.filter(({ separator }, index) => !separator || (index < rest.length - 1 && !rest[index + 1].separator));
}

export function SeveralBar({ desk, canvas }: SeveralBarProps) {
  const { editor } = desk;
  const { chosen, script } = useEditor(editor);
  const why = whyApart(script, chosen);
  /** A press on a button does not take the keys away from the canvas. */
  const still = { onMouseDown: (event: { preventDefault(): void }) => event.preventDefault() };
  return (
    <div className="wf-several">
      <span className="wf-several__side" />
      <div className="wf-several__bar" role="toolbar" aria-label="What to do with the chosen steps">
        <b className="wf-several__count">{countChosen(script, chosen)} steps</b>
        <MenuButton items={() => putMenu(desk)} side="top" align="center" returnFocusTo={canvas}>
          <button type="button" className={`wf-several__button wf-several__button--main${why ? " wf-several__button--off" : ""}`} title={why || `Put into (${keysOf("putInto")})`} {...still}>Put into<Icon name="ChevronDown" size={14} /></button>
        </MenuButton>
        <button type="button" className="wf-several__button" title={keysOf("duplicate")} onClick={() => editor.duplicate()} {...still}>Duplicate</button>
        <button type="button" className="wf-several__button" title={keysOf("remove")} onClick={() => editor.remove()} {...still}>Delete</button>
        <MenuButton items={() => others(stepMenu(desk))} side="top" align="end" returnFocusTo={canvas}>
          <button type="button" className="wf-several__more" title="More" aria-label="More" {...still}><Icon name="Ellipsis" /></button>
        </MenuButton>
      </div>
      <span className="wf-several__side wf-several__side--zoom" />
    </div>
  );
}
