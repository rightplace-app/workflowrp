/**
 * Where the run is, on the canvas: a line around the step that works or waits, or around the folded block it
 * is in. It is drawn alone, because a run goes from step to step many times a second.
 */
import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import type { RunDesk } from "../../../lib/run/desk.ts";
import type { Run } from "../../../lib/run/types.ts";
import type { Layout } from "../../layout/types.ts";
import type { Script } from "../../model/types.ts";
import { LASTS_MS, useRunPlace } from "../use-run.ts";
import { areaOf } from "./places.ts";

/** Kept outside of the canvas, which comes and goes. `went`: how often the person looked elsewhere. `began`: how often when this run began. */
export interface Walk { went: number; run: string; began: number }

export interface RunningProps {
  run: RunDesk;
  layout: Layout;
  script: Script;
  walk: RefObject<Walk>;
  /** Where a step can be seen: itself, or the folded block it is in. */
  seenAt(id: string): readonly string[];
  /** Brings it into sight, as long as nobody has looked elsewhere since the run began. */
  onSight(area: { x: number; y: number; w: number; h: number }): void;
}

/** The question it waits with; `null` when it does not wait. */
const waitsWith = (run: Run | null): string | null => (run?.question ? `${run.id} ${run.question.askedAt}` : null);

export function Running({ run, layout, script, walk, seenAt, onSight }: RunningProps) {
  const place = useRunPlace(run, script);
  const at = place?.step ? (seenAt(place.step)[0] ?? null) : null;
  const box = at === null ? null : layout.boxOf(at);
  const area = at === null ? null : areaOf(layout, at);
  const show = useRef(onSight);
  show.current = onSight;
  const id = run.get()?.id;
  useEffect(() => {
    if (id && walk.current.run !== id) walk.current = { ...walk.current, run: id, began: walk.current.went };
  }, [id, walk]);
  /** It waited already when the canvas came: whoever comes back finds the place where they were. */
  const found = useRef(waitsWith(run.get()));
  const isWaiting = place?.isWaiting === true;
  useEffect(() => {
    if (!area) return;
    // What is over in a moment is not worth moving the canvas for.
    const timer = setTimeout(() => {
      const now = waitsWith(run.get());
      if (walk.current.went === walk.current.began && (now === null || now !== found.current)) show.current(area);
    }, LASTS_MS);
    return () => clearTimeout(timer);
  }, [at, isWaiting]);
  if (!area) return null;
  const isHead = box?.kind === "frame";
  return <div className={isWaiting ? "wf-running wf-running--waiting" : "wf-running"} aria-hidden="true" style={{ left: area.x - 3, top: area.y - 3, width: area.w + 6, height: (isHead ? box.head : area.h) + 6 }} />;
}
