// Runs the workflows of this page. One for the whole page: a workflow goes on, and keeps its last run, while
// another one is open. Only a run that waits for a person is stored, on this computer (`run/keeper.ts`).
import { useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import { EVENT } from "./run/frames.ts";
import { createKeeper, type Bell, type Keeper } from "./run/keeper.ts";
import type { Run } from "./run/types.ts";
import { readKey } from "./saved-runs.ts";
import { createRunner, type Asker, type Runner, type Verb } from "./run/runner.ts";

type Method = (params: Record<string, unknown>, options: { errorPresentation: "caller" }) => Promise<unknown>;

/** Another window may have asked or answered. */
const RECALL_MS = 5_000;

/** The place of an approval in this page, and what a notification opens. */
export const approvalOf = (address: string | undefined): string | null => new URLSearchParams((address ?? "").split("?")[1] ?? "").get("approve");

/** The saved run a link leads to: its id, or "new". */
export const runOf = (address: string | undefined): string | null => /^run:([\w-]+)$/.exec(new URLSearchParams((address ?? "").split("?")[1] ?? "").get("item") ?? "")?.[1] ?? null;

function keeperOf(ctx: () => AppletCtx, nameOf: (workflow: string) => string): Keeper | undefined {
  const { notifications } = ctx().sdk;
  const { resourceId } = ctx();
  if (!resourceId) return undefined;
  const key = (id: string) => `approve:${id}`;
  const bell: Bell | null = notifications?.put && notifications.resolve ? {
    put: ({ id, workflow, question }) => notifications.put!({
      key: key(id),
      at: question.askedAt,
      kind: "action",
      title: `Approve? ${question.text}`.slice(0, 200),
      body: [nameOf(workflow), question.detail].filter(Boolean).join("\n").slice(0, 2_000),
      openUrl: `rightplace://app/resource/${resourceId}?approve=${encodeURIComponent(id)}`,
    }),
    resolve: (id) => notifications.resolve!({ key: key(id) }),
  } : null;
  // The backend asks the database: the widget, which has no Resource of its own, can not do it itself.
  return createKeeper({ store: api(ctx()).kept(), bell });
}

/** Questions go through the backend, which knows the agents. */
const askerOf = (ctx: () => AppletCtx, nameOf: (workflow: string) => string): Asker => ({
  ask: (id, workflow, text, { agent, format, like }) => api(ctx()).askAgent({ id, agent, workflow: nameOf(workflow), text, format, like }),
  answers: (ids) => api(ctx()).answers(ids),
  drop: (id) => api(ctx()).dropQuestion(id),
});

function makeRunner(ctx: () => AppletCtx, nameOf: (workflow: string) => string, onEnd: (run: Run) => void): Runner {
  return createRunner({
    keeper: keeperOf(ctx, nameOf),
    asker: askerOf(ctx, nameOf),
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
  /** What a run is called, of a workflow or of a saved run. `undefined`: there is none any more. */
  nameOf(workflow: string, saved: string | null): string | undefined;
  /** The names are known. */
  isReady: boolean;
  onEnd?(run: Run): void;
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
  const [runner] = useState(() => makeRunner(() => now.current, (key) => nameOf(key) ?? "Workflow", (run) => latest.current.onEnd?.(run)));

  // The names of the workflows are there by then, for what is said of them.
  const hasRows = page.isReady;
  useEffect(() => {
    if (!hasRows) return;
    const recall = async () => {
      if (document.visibilityState === "hidden") return;
      await runner.recall((key) => nameOf(key) !== undefined);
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
export function useForgetGone(runner: Runner, rows: readonly { id: string }[] | undefined, openId: string | null): void {
  const known = useRef<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!rows) return;
    const ids = new Set(rows.map((row) => row.id));
    if (openId !== null && known.current.has(openId)) ids.add(openId);
    for (const id of known.current) if (!ids.has(id)) runner.forget(id);
    known.current = ids;
    // It was deleted while no page was open.
    for (const run of runner.waiting()) if (!ids.has(readKey(run.workflow).workflow)) runner.forget(run.workflow);
  }, [runner, rows, openId]);
}
