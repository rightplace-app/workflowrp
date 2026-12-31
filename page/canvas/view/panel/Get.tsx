/** The way to the program that runs workflows, right where it is missed. RightPlace asks in its own window. */
import { useEffect, useRef, useState } from "react";
import { Button } from "@rightplace/ui";
import { getProgram } from "../../../lib/run/program.ts";
import type { Getting, Program } from "../../../lib/run/program.ts";
import { ASKED, GET, GET_AGAIN, gettingWords, NOT_ASKED } from "../../../lib/run/words.ts";

export function Get({ program, isComing, onReady }: { program: Program; isComing: boolean; onReady(): void }) {
  const [now, setNow] = useState<Getting>({ state: isComing ? "coming" : "idle", part: null });
  // The one that follows it now. A later press, and going away, end the one before.
  const turn = useRef(0);
  const latest = useRef(onReady);
  latest.current = onReady;
  const follow = async (isHere: boolean) => {
    const mine = ++turn.current;
    if (await getProgram(program, isHere, setNow, () => turn.current !== mine)) latest.current();
  };
  useEffect(() => {
    if (isComing) void follow(true);
    return () => void turn.current++;
  }, []);
  return (
    <>
      {now.state !== "coming" && (
        <div className="wf-run-ask__buttons"><Button onClick={() => void follow(false)}>{now.state === "failed" ? GET_AGAIN : GET}</Button></div>
      )}
      {now.state !== "idle" && now.state !== "failed" && (
        <div className="wf-run-said" role="status">{now.state === "coming" ? gettingWords(now.part) : now.state === "asked" ? ASKED : NOT_ASKED}</div>
      )}
    </>
  );
}
