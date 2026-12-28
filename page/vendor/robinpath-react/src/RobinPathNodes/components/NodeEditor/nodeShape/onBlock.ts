/**
 * Accessors for OnBlock (`on "event" ... endon`) nodes.
 *
 * Event name lives under either `event` (canonical) or `eventName`
 * (legacy). OnBlockSimpleEditor already mirrors writes to both at
 * SimpleNodeEditors.tsx:868-874; this hoists the policy out.
 */
import type { NodeLike } from "./types";

export function getEvent(n: NodeLike): string {
  return (n.event as string | undefined) ?? (n.eventName as string | undefined) ?? "";
}
export function setEvent(n: NodeLike, v: string): void {
  const t = v.trim();
  if (t === "") {
    n.event = null;
    n.eventName = null;
    return;
  }
  n.event = t;
  n.eventName = t;
}
