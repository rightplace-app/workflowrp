/** Who went to a function sees the way back to the step that calls it, and its keys. */
import { numbersOf } from "../model/names.ts";
import type { Script } from "../model/types.ts";
import { KEYS, signsOf } from "./canvas/keys.ts";
import { Icon } from "./Icon.tsx";
import type { Left } from "./trail.ts";

/** "step 13 in main", or the part alone when no step was chosen there. */
export function placeWords(script: Script, { part, chosen }: Left): string {
  const to = script.parts.find((one) => one.id === part);
  const name = !to ? "" : to.kind === "on" ? `on ${to.name}` : to.name;
  const number = chosen.length === 0 ? undefined : numbersOf(script).get(chosen[chosen.length - 1]);
  return number === undefined ? name : `step ${number} in ${name}`;
}

export function BackTo({ script, to, onGo }: { script: Script; to: Left; onGo(): void }) {
  return (
    // The keys stay with the canvas.
    <button type="button" className="wf-back" onMouseDown={(event) => event.preventDefault()} onClick={onGo}>
      <Icon name="Undo2" size={14} />
      <span className="wf-back__text">Back to {placeWords(script, to)}</span>
      <span aria-hidden="true">{signsOf(KEYS.out[0]).map((sign) => <kbd key={sign}>{sign}</kbd>)}</span>
    </button>
  );
}
