/**
 * What is wrong with a line stands beside it. Where the code is too narrow for that, it stands below the
 * line and takes room there, so that it covers none of the next lines and none of it is cut off.
 */
import { useLayoutEffect, useState } from "react";
import { ruler } from "./code-view.ts";
import type { Beside, FullCodeView } from "./code-view.ts";

/** Between the end of the line and the words, as in editor.css. */
const GAP = 24;
/** The spaces before a line are drawn wider than they are; so much more is seldom needed. */
const MOST_INDENT = 32;
const [EXACT, BELOW] = [0, 2];

/** The element for the words. `line`: where they belong; undefined for none. `text` changes when the code does. */
export function useBeside(view: FullCodeView | null, line: number | undefined, words: string, text: string): HTMLElement {
  const [tip] = useState(() => document.createElement("div"));
  useLayoutEffect(() => {
    if (!view || line === undefined) return;
    let zone: string | null = null;
    let isBelow = false;
    const beside: Beside = {
      getId: () => "wf-problem", getDomNode: () => tip,
      getPosition: () => ({ position: { lineNumber: line, column: Number.MAX_SAFE_INTEGER }, preference: [isBelow ? BELOW : EXACT] }),
    };
    const place = () => {
      const { contentWidth, verticalScrollbarWidth } = view.getLayoutInfo();
      const room = contentWidth - verticalScrollbarWidth;
      tip.style.setProperty("--wf-room", `${room}px`);
      tip.className = "wf-beside";
      const width = tip.firstElementChild?.getBoundingClientRect().width ?? 0;
      isBelow = ruler(view)(text.split("\n")[line - 1] ?? "") + MOST_INDENT + GAP + width > room;
      tip.className = `wf-beside${isBelow ? " wf-beside--below" : ""}`;
      const height = tip.firstElementChild?.getBoundingClientRect().height ?? 0;
      view.changeViewZones((zones) => {
        if (zone !== null) zones.removeZone(zone);
        zone = isBelow ? zones.addZone({ afterLineNumber: line, heightInPx: Math.ceil(height) + 8, domNode: document.createElement("div") }) : null;
      });
      view.layoutContentWidget(beside);
    };
    view.addContentWidget(beside);
    place();
    const listening = view.onDidLayoutChange(place);
    return () => {
      listening.dispose();
      view.changeViewZones((zones) => zone !== null && zones.removeZone(zone));
      view.removeContentWidget(beside);
    };
  }, [view, tip, line, words, text]);
  return tip;
}
