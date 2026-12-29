/** What another script says differently, so that one can look at it: after "Undo" the canvas goes there. */
import { textOf } from "../model/read.ts";
import type { Item, List, Script } from "../model/types.ts";
import type { Unfinished } from "./types.ts";

interface Seen { list: string; above: string; text: string }

function seenIn(script: Script): Map<string, Seen> {
  const seen = new Map<string, Seen>();
  const add = (item: Item, list: List, above: string): void => {
    if (item.type === "definition") return;
    seen.set(item.id, { list: list.id, above, text: item.type === "section" ? item.text : textOf(script, item.ways.length > 0 ? item.head : item.text) });
    if (item.type === "step") for (const way of item.ways) go(way.list);
  };
  const go = (list: List): void => list.items.forEach((item, index) => add(item, list, list.items[index - 1]?.id ?? ""));
  for (const part of script.parts) go(part.list);
  return seen;
}

export interface Held { script: Script; unfinished: readonly Unfinished[] }

/**
 * The steps that are new, say something else or stand elsewhere, in the order in which one reads. When one was
 * moved, its neighbours have others beside them, too: `known` tells which of them one had in hand. Where
 * something only went away, it is the step that stands there now.
 */
export function changedIn(before: Held, after: Held, known: readonly string[]): string[] {
  const [was, now] = [seenIn(before.script), seenIn(after.script)];
  const [changed, beside]: [string[], string[]] = [[], []];
  for (const [id, one] of now) {
    const old = was.get(id);
    if (!old || old.list !== one.list || old.text !== one.text) changed.push(id);
    else if (old.above !== one.above) beside.push(id);
  }
  for (const one of after.unfinished) if (!before.unfinished.includes(one)) changed.push(one.id);
  if (changed.length > 0) return changed;
  const inHand = beside.filter((id) => known.includes(id));
  return inHand.length > 0 ? inHand : beside;
}
