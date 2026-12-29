// Runs the workflows of this page. One for the whole page: a workflow goes on, and keeps its last run, while
// another one is open. Nothing of it is stored.
import { useEffect, useRef, useState } from "react";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import { EVENT } from "./run/frames.ts";
import { createRunner, type Runner, type Verb } from "./run/runner.ts";

type Method = (params: Record<string, unknown>, options: { errorPresentation: "caller" }) => Promise<unknown>;

function makeRunner(ctx: () => AppletCtx): Runner {
  return createRunner({
    call: (verb: Verb, params) => {
      const method = (ctx().methods as unknown as Record<string, Method | undefined>)[`@rightplace/workflow.${verb}`];
      if (!method) return Promise.reject(new Error(`${verb} is not available`));
      // What went wrong is said beside the run. RightPlace itself would show a message for each call that fails.
      return method(params, { errorPresentation: "caller" });
    },
    listen: (heard) => ctx().sdk.events.listen(EVENT, heard),
  });
}

/**
 * `rows`: all workflows of the page. The run of one that is deleted ends, wherever it was deleted. While it is
 * still open (`openId`) one sees the run and can stop it, so there it stays until another one is opened.
 */
export function useRunner(ctx: AppletCtx, rows: readonly { id: string }[] | undefined, openId: string | null): Runner {
  const now = useRef(ctx);
  now.current = ctx;
  const [runner] = useState(() => makeRunner(() => now.current));

  const known = useRef<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!rows) return;
    const ids = new Set(rows.map((row) => row.id));
    if (openId !== null && known.current.has(openId)) ids.add(openId);
    for (const id of known.current) if (!ids.has(id)) runner.forget(id);
    known.current = ids;
  }, [runner, rows, openId]);

  const closing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    clearTimeout(closing.current);
    const close = () => runner.close();
    // The window is closed or loads anew: nobody hears any more what still runs.
    window.addEventListener("pagehide", close);
    return () => {
      window.removeEventListener("pagehide", close);
      // React can take a page away and put it back in the same moment, and a runner that was closed stays closed.
      closing.current = setTimeout(close, 0);
    };
  }, [runner]);
  return runner;
}
