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
