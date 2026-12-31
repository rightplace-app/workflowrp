/** The way to the program that runs workflows, right where it is missed. RightPlace installs it in its own window. */
import { useEffect, useRef, useState } from "react";
import { Button } from "@rightplace/ui";
import { getProgram, openSetup, opensItself } from "../../../lib/run/program.ts";
import type { Getting, Ways } from "../../../lib/run/program.ts";
import { ASKED, GET, GET_AGAIN, gettingWords, IN_SETUP, NOT_ASKED } from "../../../lib/run/words.ts";

/** When all was there last, for every run of this page. */
let readyAt = 0;

export interface GetProps {
  ways: Ways;
  isComing: boolean;
  /** When the run was refused. */
  endedAt: number | null;
  /** The person asked for the run already. */
  onReady(): void;
}

export function Get({ ways, isComing, endedAt, onReady }: GetProps) {
  const [now, setNow] = useState<Getting>({ state: isComing ? "coming" : "idle", part: null });
  // The one that follows it now. A later press, and going away, end the one before.
  const turn = useRef(0);
  const latest = useRef(onReady);
  latest.current = onReady;
  const go = () => {
    readyAt = Date.now();
    latest.current();
  };
  const follow = async (isHere: boolean) => {
    const mine = ++turn.current;
    if (await getProgram(ways.look, isHere, setNow, () => turn.current !== mine)) go();
  };
  /** `byItself`: nobody pressed the button here, so nothing else is asked when the page can not be opened. */
  const install = async (byItself: boolean) => {
    if (!ways.setup) return byItself ? undefined : follow(false);
    const mine = ++turn.current;
    setNow({ state: "setup", part: null });
    const answer = await openSetup(ways);
    if (turn.current !== mine) return;
    if (answer === "ready") return go();
    if (answer === "none" && !byItself) return follow(false);
    if (isComing) return follow(true);
    setNow({ state: "idle", part: null });
  };
  useEffect(() => {
    if (ways.setup && opensItself(endedAt, readyAt, Date.now())) void install(true);
    else if (isComing) void follow(true);
    return () => void turn.current++;
  }, []);
  const said = { setup: IN_SETUP, coming: gettingWords(now.part), asked: ASKED, elsewhere: NOT_ASKED, idle: "", failed: "" }[now.state];
  return (
    <>
      {now.state !== "coming" && (
        <div className="wf-run-ask__buttons"><Button disabled={now.state === "setup"} onClick={() => void install(false)}>{now.state === "failed" ? GET_AGAIN : GET}</Button></div>
      )}
      {said && <div className="wf-run-said" role="status">{said}</div>}
    </>
  );
}
