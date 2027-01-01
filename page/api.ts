import type { AppletTools } from "./canvas/model/tool-steps.ts";
import type { Store } from "./lib/run/keeper.ts";
import type { ToolSaid } from "./lib/run/tools.ts";
import type { RunValue, SavedRun } from "./lib/saved-runs.ts";
import type { ProgramState } from "./lib/run/program.ts";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";

export interface WorkflowIcon {
  name: string;
  color: string;
}

export interface WorkflowRow {
  id: string;
  name: string;
  description: string;
  icon: WorkflowIcon | null;
  updatedAt: number;
}

export interface Workflow extends WorkflowRow {
  createdAt: number;
  script: string;
}

/** An agent that answers questions. `state`: whether it gets one at once, when its turn ends, or not now. */
export interface AgentRow { connectionId: string; name: string; title: string; program: string; isAllowed: boolean; state: "ready" | "later" | "off" }
export interface AskedRow { id: string; at: number; workflow: string; text: string; answer: string; answeredAt: number; connectionId: string; name: string }
export interface AgentsNow { agents: AgentRow[]; questions: AskedRow[] }

export type WorkflowPatch = Partial<Pick<Workflow, "name" | "description" | "icon" | "script">>;

/** The Applet's own methods for the Resource this page shows. */
export function api(ctx: AppletCtx) {
  const call = <T>(verb: string, params: Record<string, unknown> = {}): Promise<T> => {
    const method = (ctx.methods as unknown as Record<string, ((p: unknown) => Promise<unknown>) | undefined>)[`@rightplace/workflow.${verb}`];
    if (!method) return Promise.reject(new Error(`${verb} is not available`));
    return method({ resourceId: ctx.resourceId, ...params }) as Promise<T>;
  };
  return {
    list: async () => (await call<{ workflows: WorkflowRow[] }>("list")).workflows,
    get: (id: string) => call<Workflow>("get", { id }),
    create: (input: WorkflowPatch) => call<Workflow>("create", input),
    /** `ifUpdatedAt`: only when the version that was read is still the one that is there, else the answer is `isChangedSince`. */
    update: (id: string, patch: WorkflowPatch, ifUpdatedAt?: number) => call<Workflow>("update", { id, ...patch, ...(ifUpdatedAt === undefined ? {} : { ifUpdatedAt }) }),
    duplicate: (id: string) => call<Workflow>("duplicate", { id }),
    /** The program that runs workflows: is it on this computer? With `ask` RightPlace puts its question to the person. */
    program: (ask: boolean) => call<ProgramState>("runnerProgram", { ask }),
    /** Refused when an agent pressed the button. */
    confirmPerson: () => call("confirmPerson"),
    agents: () => call<AgentsNow>("listAgents"),
    takeAgent: (agent: { connectionId: string; name: string; product: string }) => call("takeAgent", { connectionId: agent.connectionId, name: agent.name || agent.product, program: agent.product }),
    changeAgent: (connectionId: string, change: { isAllowed?: true; name?: string; takeOver?: true }) => call("changeAgent", { connectionId, ...change }),
    removeAgent: (connectionId: string) => call("removeAgent", { connectionId }),
    askAgent: async (question: { id: string; agent: string; workflow: string; text: string; format: string; like?: unknown }) => (await call<{ state: "sent" | "unknown_agent" | "not_allowed" | "off" }>("askAgent", question)).state,
    answers: async (ids: string[]) => (await call<{ answers: Record<string, unknown> }>("listAnswers", { ids })).answers,
    dropQuestion: (id: string) => call("dropQuestion", { id }),
    runs: async () => (await call<{ runs: SavedRun[] }>("listRuns")).runs,
    saveRun: (run: { id?: string; name?: string; workflow?: string; values?: readonly RunValue[] }) => call<SavedRun>("saveRun", run),
    deleteRun: (id: string) => call("deleteRun", { id }),
    /** The tools of the installed Applets. */
    tools: async () => (await call<{ applets: AppletTools[] }>("listTools", { resourceId: undefined })).applets,
    /** The call with the number `n` of a run. `waiting`: RightPlace asks the person. */
    callTool: (one: { workflow: string; script: string; run: string; n: number; name: string; resource: string | null; fields: Record<string, unknown>; ask: boolean }) => {
      const method = (ctx.methods as unknown as Record<string, ((p: unknown, options: { errorPresentation: "caller" }) => Promise<unknown>) | undefined>)["@rightplace/workflow.callTool"];
      if (!method) return Promise.reject(new Error("callTool is not available"));
      // What goes wrong is an error of the step.
      return method({ workflows: ctx.resourceId, ...one }, { errorPresentation: "caller" }) as Promise<ToolSaid>;
    },
    /** The database of this computer: the runs that wait, and what came of the saved ones. The backend knows each question it may be asked. */
    kept: (): Store => ({
      query: async <T>(sql: string, params: unknown[] = []) => (await call<{ rows: T[] }>("keptRuns", { sql, params })).rows,
      execute: async (sql, params = []) => (await call<{ changed: number }>("keptRuns", { sql, params })).changed,
      migrate: async () => undefined, // it does that itself
    }),
    /** `at`: when it was asked. Without `title` it is over. */
    callPerson: (id: string, what: { at: number; title?: string; body?: string }) => call<unknown>("callPerson", { id, ...what }),
    remove: (id: string) => call<{ deleted: true; id: string }>("delete", { id }),
  };
}

export type Api = ReturnType<typeof api>;

export const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : typeof error === "string" ? error : String((error as { message?: unknown } | null)?.message ?? error);

/** Whether a call failed because the workflow is gone. */
export const isNotFound = (error: unknown): boolean =>
  (error as { code?: unknown } | null)?.code === "NOT_FOUND" || /\bNOT_FOUND\b|no workflow with this id/.test(messageOf(error));

/** Whether nothing was written because somebody else has written since. */
export const isChangedSince = (error: unknown): boolean =>
  (error as { code?: unknown } | null)?.code === "CHANGED_SINCE" || /\bCHANGED_SINCE\b|changed since it was read/.test(messageOf(error));
