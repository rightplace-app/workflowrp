/**
 * Which scripts this app wrote a moment ago, in this window or in another one. RightPlace only says that
 * a workflow has changed, not who did it. What was written here in another tab is not called an agent's.
 *
 * Tabs of one window share this file. Other windows are told, before the script is written: so they know
 * it when they hear of the change. Where that is not possible they take it for the work of somebody else.
 */
import { sumOf } from "../canvas/state/sum.ts";

/** A change is heard of at once. Later the same text can be somebody else's, who went back to it. */
const FOR = 60_000;

interface Saved { name: string; at: number; /** The tab, when it is one of this window. */ by: unknown }
let known: Saved[] = [];
const keep = (one: Saved): void => void (known = [...known.filter(({ at }) => one.at - at < FOR), one]);

const nameOf = (workflow: string, script: string): string => `${workflow} ${script.length} ${sumOf(script)}`;

let channel: BroadcastChannel | null | undefined;
/** Opened with the first workflow. A page that may not have one works without. */
function windows(): BroadcastChannel | null {
  if (channel !== undefined) return channel;
  try {
    channel = new BroadcastChannel("workflow-saved-here");
    channel.onmessage = ({ data }) => void (typeof data === "string" && keep({ name: data, at: Date.now(), by: null }));
    // In a test there is no window that closes it.
    (channel as { unref?(): void }).unref?.();
  } catch {
    channel = null;
  }
  return channel;
}

/** From now on this window hears what others write. */
export const listenToWindows = (): void => void windows();

/** Said just before a script is written. `workflow`: its Resource and its id. `by`: anything that is only this tab's. */
export function willSave(workflow: string, script: string, by: unknown): void {
  const name = nameOf(workflow, script);
  keep({ name, at: Date.now(), by });
  windows()?.postMessage(name);
}

/** Whether another tab or window than `me` wrote this script just now. */
export function isFromTab(workflow: string, script: string, me: unknown): boolean {
  const name = nameOf(workflow, script);
  return known.some((one) => one.name === name && one.by !== me && Date.now() - one.at < FOR);
}
