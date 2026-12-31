/**
 * Where the run is, on the canvas: a line around the step that works or waits, or around the folded block it
 * is in. It is drawn alone, because a run goes from step to step many times a second.
 */
import { useEffect, useRef } from "react";
import type { RunDesk } from "../../../lib/run/desk.ts";
import type { Layout } from "../../layout/types.ts";
import type { Script } from "../../model/types.ts";
import { LASTS_MS, useRunPlace } from "../use-run.ts";
import type { createCameraStore } from "./camera-store.ts";
import { areaOf } from "./places.ts";

export interface RunningProps {
  run: RunDesk;
  layout: Layout;
  script: Script;
  camera: ReturnType<typeof createCameraStore>;
  /** Where a step can be seen: itself, or the folded block it is in. */
  seenAt(id: string): readonly string[];
  /** Brings it into sight, as long as nobody has looked elsewhere since the run began. */
  onSight(area: { x: number; y: number; w: number; h: number }): void;
}

export function Running({ run, layout, script, camera, seenAt, onSight }: RunningProps) {
  const place = useRunPlace(run, script);
  const at = place?.step ? (seenAt(place.step)[0] ?? null) : null;
  const box = at === null ? null : layout.boxOf(at);
  const area = at === null ? null : areaOf(layout, at);
  const show = useRef(onSight);
  show.current = onSight;
  /** Where one looked when the run began, or where it was brought since. */
  const left = useRef(camera.get());
  const id = run.get()?.id;
  useEffect(() => void (left.current = camera.get()), [id, camera]);
  const isWaiting = place?.isWaiting === true;
  useEffect(() => {
    if (!area) return;
    // What is over in a moment is not worth moving the canvas for.
    const timer = setTimeout(() => {
      if (camera.get() !== left.current) return;
      show.current(area);
      left.current = camera.get();
    }, LASTS_MS);
    return () => clearTimeout(timer);
  }, [at, isWaiting]);
  if (!area) return null;
  const isHead = box?.kind === "frame";
  return <div className={isWaiting ? "wf-running wf-running--waiting" : "wf-running"} aria-hidden="true" style={{ left: area.x - 3, top: area.y - 3, width: area.w + 6, height: (isHead ? box.head : area.h) + 6 }} />;
}
