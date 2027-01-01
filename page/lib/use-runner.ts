// Runs the workflows of this page. One for the whole page: a workflow goes on, and keeps its last run, while
// another one is open. Only a run that waits for a person is stored, on this computer (`run/keeper.ts`).
import { useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import { EVENT } from "./run/frames.ts";
import { createKeeper, type Bell, type Keeper } from "./run/keeper.ts";
import type { ToolCaller } from "./run/tools.ts";
import type { Run } from "./run/types.ts";
import { readKey, runKey, type SavedRun } from "./saved-runs.ts";
import { createRunner, type Asker, type Runner, type Verb } from "./run/runner.ts";

type Method = (params: Record<string, unknown>, options: { errorPresentation: "caller" }) => Promise<unknown>;

/** Another window may have asked or answered. */
const RECALL_MS = 5_000;

/** The place of an approval in this page, and what a notification opens. */
export const approvalOf = (address: string | undefined): string | null => new URLSearchParams((address ?? "").split("?")[1] ?? "").get("approve");

/** The saved run a link leads to: its id, or "new". */
export const runOf = (address: string | undefined): string | null => /^run:([\w-]+)$/.exec(new URLSearchParams((address ?? "").split("?")[1] ?? "").get("item") ?? "")?.[1] ?? null;

/** A line of a workflow that a link leads to, such as the one where a run stopped. `:changed` behind it: the line says something else by now, or nobody can tell. */
export function lineOf(address: string | undefined): { workflow: string; line: number; code?: string } | null {
  const found = /^at:([\w-]+):(\d{1,6})(:changed)?$/.exec(new URLSearchParams((address ?? "").split("?")[1] ?? "").get("item") ?? "");
  return found && { workflow: found[1], line: Number(found[2]), ...(found[3] ? { code: "" } : {}) };
}

function keeperOf(ctx: () => AppletCtx, nameOf: (workflow: string) => string): Keeper | undefined {
  if (!ctx().resourceId) return undefined;
  const bell: Bell = {
    put: ({ id, workflow, question }) => api(ctx()).callPerson(id, { at: question.askedAt, title: `Approve? ${question.text}`, body: [nameOf(workflow), question.detail].filter(Boolean).join("\n") }),
    resolve: (id, askedAt) => api(ctx()).callPerson(id, { at: askedAt }),
  };
  // The backend asks the database: the widget, which has no Resource of its own, can not do it itself.
  return createKeeper({ store: api(ctx()).kept(), bell });
}

/** Questions go through the backend, which knows the agents. */
const askerOf = (ctx: () => AppletCtx, nameOf: (workflow: string) => string): Asker => ({
  ask: (id, workflow, text, { agent, format, like }) => api(ctx()).askAgent({ id, agent, workflow: nameOf(workflow), text, format, like }),
  answers: (ids) => api(ctx()).answers(ids),
  drop: (id) => api(ctx()).dropQuestion(id),
});

function makeRunner(ctx: () => AppletCtx, nameOf: (workflow: string) => string, onEnd: (run: Run) => void, tools: ToolCaller): Runner {
  return createRunner({
    keeper: keeperOf(ctx, nameOf),
    asker: askerOf(ctx, nameOf),
    tools,
    confirmPerson: () => api(ctx()).confirmPerson(),
    onEnd,
    call: (verb: Verb, params) => {
      const method = (ctx().methods as unknown as Record<string, Method | undefined>)[`@rightplace/workflow.${verb}`];
      if (!method) return Promise.reject(new Error(`${verb} is not available`));
      // What went wrong is said beside the run. RightPlace itself would show a message for each call that fails.
      return method(params, { errorPresentation: "caller" });
    },
    listen: (heard) => ctx().sdk.events.listen(EVENT, heard),
  });
}

export interface RunnerPage {
  /** What a run is called, of a workflow or of a saved run. `undefined`: it is in no list of this page. */
  nameOf(workflow: string, saved: string | null): string | undefined;
  /** This page says nothing of the runs of the editor: it does not know the workflows. */
  isOnlySaved?: boolean;
  /** Reads the lists anew. A page can have an older one than the window in which a saved run was made. */
  look(): Promise<(workflow: string, saved: string | null) => boolean>;
  /** The names are known. */
  isReady: boolean;
  onEnd?(run: Run): void;
  /** What is known of a tool, and what has to be saved before one is called: the backend reads the stored script. */
  tools?: Pick<ToolCaller, "factsOf" | "nameOf"> & { save?(workflow: string): Promise<unknown> };
}

/** The runs of a workflow or a saved run that is not there any more are let go; see `useForgetGone`. */
export function useRunner(ctx: AppletCtx, page: RunnerPage): Runner {
  const now = useRef(ctx);
  now.current = ctx;
  const latest = useRef(page);
  latest.current = page;
  const nameOf = (key: string) => {
    const { workflow, saved } = readKey(key);
    return latest.current.nameOf(workflow, saved);
  };
  const [runner] = useState(() => makeRunner(() => now.current, (key) => nameOf(key) ?? "Workflow", (run) => latest.current.onEnd?.(run), {
    factsOf: (name) => latest.current.tools?.factsOf?.(name),
    nameOf: (id) => latest.current.tools?.nameOf?.(id) ?? null,
    call: async ({ id, workflow: key, script }, n, call, ask, isGone) => {
      const { workflow } = readKey(key);
      if (ask) await latest.current.tools?.save?.(workflow);
      // It was stopped while the workflow was saved.
      if (isGone()) return { state: "refused" };
      return api(now.current).callTool({ workflow, script, run: id, n, ...call, ask });
    },
  }));

  // The names of the workflows are there by then, for what is said of them.
  const hasRows = page.isReady;
  useEffect(() => {
    if (!hasRows) return;
    const recall = async () => {
      if (document.visibilityState === "hidden") return;
      let fresh: ReturnType<RunnerPage["look"]> | null = null;
      await runner.recall(async (key) => {
        const { workflow, saved } = readKey(key);
        if (saved === null && latest.current.isOnlySaved) return "later";
        const isKnown = nameOf(key) !== undefined;
        // The widget knows its saved runs, and not whether their workflows are still there.
        if (isKnown && !latest.current.isOnlySaved) return "here";
        // Only what is in no fresh list either was deleted. The next look finds the others in the list of the page.
        try {
          return (await (fresh ??= latest.current.look()))(workflow, saved) ? (isKnown ? "here" : "later") : "gone";
        } catch {
          return "later";
        }
      });
    };
    const look = () => void recall().catch((error: unknown) => console.warn("[workflow] the waiting runs could not be read:", error));
    look();
    const timer = setInterval(look, RECALL_MS);
    return () => clearInterval(timer);
  }, [runner, hasRows]);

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

/**
 * The run of a workflow that is deleted ends, wherever it was deleted. While it is still open (`openId`) one sees the
 * run and can stop it, so there it stays until another one is opened.
 */
export function useForgetGone(runner: Runner, rows: readonly { id: string }[] | undefined, runs: readonly SavedRun[] | undefined, openId: string | null): void {
  const saved = useRef(runs);
  saved.current = runs;
  const known = useRef<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!rows) return;
    const ids = new Set(rows.map((row) => row.id));
    if (openId !== null && known.current.has(openId)) ids.add(openId);
    for (const id of known.current) {
      if (ids.has(id)) continue;
      runner.forget(id);
      for (const run of saved.current ?? []) if (run.workflow === id) runner.forget(runKey(id, run.id));
    }
    known.current = ids;
    // It was deleted while no page was open.
    for (const run of runner.waiting()) if (!ids.has(readKey(run.workflow).workflow)) runner.forget(run.workflow);
  }, [runner, rows, openId]);
}
