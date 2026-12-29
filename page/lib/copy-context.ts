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

/** Some steps of a workflow, as an agent needs them: where they stand, what they say, and their script. */
export interface ChosenSteps {
  /** "step 13", "steps 13 and 14", "steps 13 to 15", "3 steps". */
  title: string;
  /** "main", or the function or event they stand in. */
  part: string;
  steps: { number: number; words: string; lines: { from: number; to: number } }[];
  script: string;
}

/** Up to 16 KiB fit into a context; the words around the script need the rest. */
const SCRIPT_BYTES = 12_000;

function cut(script: string): { script: string; isCut: boolean } {
  const bytes = new TextEncoder().encode(script);
  if (bytes.length <= SCRIPT_BYTES) return { script, isCut: false };
  // Whole lines only: half of one says something else.
  const kept = new TextDecoder().decode(bytes.slice(0, SCRIPT_BYTES));
  return { script: kept.slice(0, kept.lastIndexOf("\n") + 1), isCut: true };
}

/** The same for some of its steps. They have no id that an agent could use, so their lines and their script say which they are. */
export function stepsContext(place: Place, workflow: { id: string; name: string }, chosen: ChosenSteps) {
  const whole = workflowContext(place, workflow);
  const { script, isCut } = cut(chosen.script);
  const [some, rest] = [chosen.steps.slice(0, 40), chosen.steps.length - 40];
  return {
    ...whole,
    kind: "workflow.steps",
    title: `${chosen.title} of ${workflow.name}`.slice(0, 100),
    text: [
      `${chosen.steps.length === 1 ? "A step" : `${chosen.steps.length} steps`} the person chose in ${chosen.part} of a RobinPath workflow. The lines are those of its script when this was copied.`,
      ...some.map(({ number, words, lines }) => `- step ${number}, ${lines.from === lines.to ? `line ${lines.from}` : `lines ${lines.from} to ${lines.to}`}: ${words.length > 160 ? `${words.slice(0, 160)}…` : words}`),
      ...(rest > 0 ? [`- and ${rest} more`] : []),
      `Their script${isCut ? ", the beginning of it" : ""}:`,
      "```", script.replace(/\n+$/, ""), "```",
      whole.text,
    ].join("\n"),
  };
}

/** Copies the line; answers why there is no rpid in it, or null when there is one. */
export async function copyWorkflowContext(ctx: AppletCtx, workflow: { id: string; name: string }, chosen?: ChosenSteps): Promise<string | null> {
  if (!ctx.sdk.clipboard) throw new Error("This page cannot use the clipboard.");
  const request = chosen ? stepsContext(placeOf(ctx), workflow, chosen) : workflowContext(placeOf(ctx), workflow);
  const words = chosen ? `“${workflow.name}”, ${chosen.title}` : `“${workflow.name}”`;
  let why = "this RightPlace cannot make one";
  try {
    const made = await ctx.sdk.contextIds?.create(request);
    if (made?.rpid) {
      await ctx.sdk.clipboard.write(`${words} (${made.rpid}, read it with \`rprp context ${made.rpid}\`)`);
      return null;
    }
  } catch (error) {
    why = error instanceof Error ? error.message : String(error);
  }
  await ctx.sdk.clipboard.write(`${words} (workflow ${workflow.id})\n${request.text}`);
  return why;
}
