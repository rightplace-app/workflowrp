// "Copy context": hands one workflow to the person's agent as a short rpid.
// `reuse` matches on kind, text and references, so `text` holds only ids: a
// renamed workflow keeps its rpid.
import type { AppletCtx } from "@rightplace/applet-sdk/v2";

const TTL_SECONDS = 30 * 86_400;

export interface Place {
  resourceId: string;
  projectId?: string;
}

export const placeOf = (ctx: AppletCtx): Place => ({ resourceId: ctx.resourceId ?? "", ...(ctx.projectId ? { projectId: ctx.projectId } : {}) });

export function workflowContext(place: Place, workflow: { id: string; name: string }) {
  const run = (verb: string) => `rprp call @rightplace/workflow.${verb} --resource ${place.resourceId} --set-str id=${workflow.id}`;
  return {
    kind: "workflow.item",
    title: workflow.name.slice(0, 100),
    refs: [
      { type: "workflow", id: workflow.id, resourceId: place.resourceId, label: workflow.name },
      { type: "resource", id: place.resourceId, ...(place.projectId ? { projectId: place.projectId } : {}) },
    ],
    text: [
      `A RobinPath workflow in a RightPlace Workflow Applet (id ${workflow.id}).`,
      `Read it with its script: ${run("get")}`,
      `Change it: ${run("update")} --set-file script=<file>`,
      "Deleting it needs the person's word.",
    ].join("\n"),
    ttlSeconds: TTL_SECONDS,
    reuse: true,
  };
}

/** Copies the line; answers why there is no rpid in it, or null when there is one. */
export async function copyWorkflowContext(ctx: AppletCtx, workflow: { id: string; name: string }): Promise<string | null> {
  if (!ctx.sdk.clipboard) throw new Error("This page cannot use the clipboard.");
  const request = workflowContext(placeOf(ctx), workflow);
  let why = "this RightPlace cannot make one";
  try {
    const made = await ctx.sdk.contextIds?.create(request);
    if (made?.rpid) {
      await ctx.sdk.clipboard.write(`“${workflow.name}” (${made.rpid}, read it with \`rprp context ${made.rpid}\`)`);
      return null;
    }
  } catch (error) {
    why = error instanceof Error ? error.message : String(error);
  }
  await ctx.sdk.clipboard.write(`“${workflow.name}” (workflow ${workflow.id})\n${request.text}`);
  return why;
}
