// Runs the workflows of this page. One for the whole page: a workflow goes on, and keeps its last run, while
// another one is open. Only a run that waits for a person is stored, on this computer (`run/keeper.ts`).
import { useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";
import { EVENT } from "./run/frames.ts";
import { createKeeper, type Bell, type Keeper } from "./run/keeper.ts";
import { createRunner, type Asker, type Runner, type Verb } from "./run/runner.ts";

type Method = (params: Record<string, unknown>, options: { errorPresentation: "caller" }) => Promise<unknown>;

/** In `applet.json`, for this computer only. */
const DATABASE = "runs";
/** Another window may have asked or answered. */
const RECALL_MS = 5_000;

/** The place of an approval in this page, and what a notification opens. */
export const approvalOf = (address: string | undefined): string | null => new URLSearchParams((address ?? "").split("?")[1] ?? "").get("approve");

function keeperOf(ctx: () => AppletCtx, nameOf: (workflow: string) => string): Keeper | undefined {
  const { resourceDb: db, notifications } = ctx().sdk;
  const { resourceId } = ctx();
  if (!db || !resourceId) return undefined;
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
  return createKeeper({
    store: {
      query: (sql, params) => db.query(DATABASE, sql, params),
      execute: (sql, params) => db.execute(DATABASE, sql, params),
      migrate: (migrations) => db.migrate(DATABASE, migrations),
    },
    bell,
  });
}

/** Questions go through the backend, which knows the agents. */
const askerOf = (ctx: () => AppletCtx, nameOf: (workflow: string) => string): Asker => ({
  ask: (id, workflow, text, { agent, format, like }) => api(ctx()).askAgent({ id, agent, workflow: nameOf(workflow), text, format, like }),
  answers: (ids) => api(ctx()).answers(ids),
  drop: (id) => api(ctx()).dropQuestion(id),
});

function makeRunner(ctx: () => AppletCtx, nameOf: (workflow: string) => string): Runner {
  return createRunner({
    keeper: keeperOf(ctx, nameOf),
    asker: askerOf(ctx, nameOf),
    confirmPerson: () => api(ctx()).confirmPerson(),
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
export function useRunner(ctx: AppletCtx, rows: readonly { id: string; name: string }[] | undefined, openId: string | null): Runner {
  const now = useRef(ctx);
  now.current = ctx;
  const names = useRef(rows);
  names.current = rows;
  const [runner] = useState(() => makeRunner(() => now.current, (id) => names.current?.find((row) => row.id === id)?.name ?? "Workflow"));

  const known = useRef<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!rows) return;
    const ids = new Set(rows.map((row) => row.id));
    if (openId !== null && known.current.has(openId)) ids.add(openId);
    for (const id of known.current) if (!ids.has(id)) runner.forget(id);
    known.current = ids;
    // It was deleted while no page was open.
    for (const run of runner.waiting()) if (!ids.has(run.workflow)) runner.forget(run.workflow);
  }, [runner, rows, openId]);

  // The names of the workflows are there by then, for what is said of them.
  const hasRows = rows !== undefined;
  useEffect(() => {
    if (!hasRows) return;
    const recall = async () => {
      if (document.visibilityState === "hidden") return;
      await runner.recall((workflow) => names.current?.some((row) => row.id === workflow) ?? true);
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
