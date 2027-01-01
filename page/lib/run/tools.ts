/** A step that calls the tool of an Applet, as far as the runner has to do with it. */
import type { ToolFacts } from "../../canvas/model/tool-steps.ts";

/** What the backend says of a call. `waiting`: RightPlace asks the person whether this workflow may. `refused`: the person said no. */
export type ToolSaid = { state: "done"; answer: unknown; tooLarge?: boolean } | { state: "waiting" } | { state: "refused" };

export interface ToolCall { name: string; resource: string | null; fields: Record<string, unknown> }
export interface ToolCaller {
  /** `n`: which call of the run it is. Only with `ask` RightPlace puts its question to the person. `isGone`: the run was stopped, and nothing is called any more. */
  call(run: { id: string; workflow: string; script: string }, n: number, call: ToolCall, ask: boolean, isGone: () => boolean): Promise<ToolSaid>;
  /** What is known of this tool here. */
  factsOf?(name: string): ToolFacts | undefined;
  /** What a Resource is called. */
  nameOf?(id: string): string | null;
}

/** A tool may work for ten minutes (`callTool` in applet.json), and RightPlace may ask the person first. */
export const TOOL_TIMEOUT_MS = 900_000;
/** So often it is looked whether the person has allowed it. */
export const TOOL_LOOK_MS = 2_000;

export const isTool = (name: string): boolean => /^@[\w.-]+\/[\w-]+\.\w+$/.test(name);
/** Whether a script may call one. A text that only looks like it does no harm: the run has more time than it needs. */
export const callsTools = (script: string): boolean => /@[\w.-]+\/[\w-]+\.[A-Za-z_]/.test(script);

/** The program says an empty object so (PROTOCOL.md, section 11). */
const EMPTY = "__robinpath_empty_object__";
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
function plain(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(plain);
  if (!isRecord(value)) return value;
  return value[EMPTY] === true && Object.keys(value).length === 1 ? {} : Object.fromEntries(Object.entries(value).map(([key, one]) => [key, plain(one)]));
}

/** What a step says to its tool: `$docs {title: "a"}`, or only the fields. Why not, when it can not be that. */
export function callOf(name: string, args: readonly unknown[], facts?: ToolFacts): ToolCall | string {
  const rest = [...args];
  let resource: string | null = null;
  const isFirst = facts ? facts.fieldsKey === "arg:1" : typeof rest[0] === "string";
  if (isFirst) {
    const first = rest.shift();
    if (typeof first !== "string" || first === "") return "Choose the Resource this step works on";
    resource = first;
  }
  const given = plain(rest.shift() ?? {});
  if (rest.length > 0 || !isRecord(given)) return 'This tool takes one object with its fields, such as {name: "Ada"}';
  const fields: Record<string, unknown> = { ...given, ...(resource === null ? {} : { resourceId: resource }) };
  const named = fields[facts?.resourceParam ?? "resourceId"];
  return { name, resource: resource ?? (typeof named === "string" && named !== "" ? named : null), fields };
}

/** `@rightplace/docs.createFromData` as "createFromData of @rightplace/docs", or with the name of the Applet. */
export function toolWords(name: string, facts?: ToolFacts): string {
  const dot = name.lastIndexOf(".");
  return `${facts?.applet.name ?? name.slice(0, dot)}: ${name.slice(dot + 1)}`;
}
