// One button that is Run, then Stop. A press that comes a moment late must not do the opposite of what it was meant for.
import { useLayoutEffect, useRef, type MouseEvent } from "react";
import { isGoing, pressOf } from "../../canvas/view/run-press.ts";
import { stepOfRun, useRun } from "../../canvas/view/use-run.ts";
import type { RunDesk } from "../../lib/run/desk.ts";

export function usePress(desk: RunDesk, onStart: () => void): { isOn: boolean; press(event: MouseEvent): void } {
  const isOn = useRun(desk.seen, isGoing);
  const isStopping = useRun(desk.seen, stepOfRun).endsWith(" stopping");
  const turnedAt = useRef(-Infinity);
  useLayoutEffect(() => {
    if (isOn) return () => void (turnedAt.current = performance.now());
  }, [isOn]);
  const press = ({ detail, timeStamp }: MouseEvent) => {
    const what = pressOf({ isStop: isOn, isStopping, count: detail, at: timeStamp, turnedAt: turnedAt.current });
    if (what === "stop") desk.stop();
    else if (what === "run") onStart();
  };
  return { isOn, press };
}
