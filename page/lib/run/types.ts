/** What the page knows of a run. */
import type { RunValue } from "../saved-runs.ts";
import type { RunError } from "./frames.ts";
import type { LogLine } from "./log.ts";
import type { Result } from "./result.ts";
import type { Spot } from "./spot.ts";

/** `waiting`: it stopped at a question to a person and goes on with the answer. Meanwhile the program knows nothing of it. `refused`: it did not begin, so no step of it ran. `failed`: it began, and ended with an error. */
export type RunState = "starting" | "running" | "stopping" | "waiting" | "done" | "failed" | "stopped" | "refused";

/** What a step asks before it goes on: a person, or the agent in `to`. */
export interface Question {
  text: string;
  detail: string;
  askedAt: number;
  /** The type of the Resource the person chooses with the yes. Its id is the answer then. */
  choose?: string;
  to?: Asking;
}

export interface Asking {
  /** The name of the agent, as the script or the person gave it. */
  agent: string;
  /** The form the answer comes back in. Whoever takes it from the agent sees to that. */
  format: "text" | "json" | "number" | "boolean";
  /** For JSON: an example of the answer. */
  like: unknown;
  /** How often it was put to another agent. Each time it is a question of its own: a late answer of the one before counts for nothing. */
  turn?: number;
}
/** How far the question to an agent is. `asking`: not known yet. `sent`: it has it. The others: it does not, and why. */
export type Reached = "asking" | "sent" | "unknown_agent" | "not_allowed" | "off";

/**
 * Why a run did not begin or did not end well. `code` is one of the program (PROTOCOL.md, section 9), or:
 * `too_long`; `off`, `changed`, `key_missing`, `unsigned`, `unsupported_system` when RightPlace does not start
 * the program; `no_permission`; `not_started` for any other reason; `not_heard` when no answer of the program ever
 * came to this page; `program_ended`, `no_answer`, `unreachable`. `words.ts` says them all.
 */
export interface Problem extends RunError {
  /** The step it happened in, by the id it has in the editor. It may be gone since. */
  step: string | null;
}

/** What stands in the editor and is not in the script that runs. */
export interface LeftOut {
  /** Steps that are not finished. */
  steps: number;
  /** Values that were typed and could not be saved. */
  values: number;
}

/** A run as it was at one moment. It does not change; a new one takes its place. */
export interface Run {
  id: string;
  workflow: string;
  state: RunState;
  /** The text that runs, to see whether it was changed since. */
  script: string;
  leftOut: LeftOut;
  startedAt: number;
  endedAt: number | null;
  lines: readonly LogLine[];
  /** How many lines before these are not kept. */
  hidden: number;
  result: Result | null;
  problem: Problem | null;
  /** Where it is, while it goes on or waits, as the program counts. */
  at?: { line: number; column: number } | null;
  /** Of one from the history, whose script is not kept: where it went wrong. */
  spot?: Spot | null;
  /** It began with this step, and the steps before it kept what they had given. */
  from?: string | null;
  /** The values it began with, and where it was begun: only for a saved run. */
  values?: readonly RunValue[];
  by?: "page" | "widget";
  /** The tool of an Applet that works now. `asks`: RightPlace asks the person whether it may. */
  tool?: { words: string; asks: boolean } | null;
  /** While it waits. */
  question?: Question | null;
  /** While it waits for an agent. */
  reached?: Reached;
}

/** The program has nothing to do with it any more. One that waits is over in this sense, too. */
export const isOver = (run: Pick<Run, "state">): boolean => run.state !== "starting" && run.state !== "running" && run.state !== "stopping";

/** How the page of an Applet gets the refusal of a method: as an Error, or as RightPlace's own record of it. */
export function refusalOf(error: unknown): { code: string; message: string; reason: string | null } {
  const outer = (error ?? {}) as { error?: unknown };
  const inner = (outer.error && typeof outer.error === "object" ? outer.error : outer) as { code?: unknown; message?: unknown; details?: { reason?: unknown; required?: unknown } | null };
  const { reason, required } = inner.details ?? {};
  return {
    code: typeof inner.code === "string" ? inner.code : "",
    message: typeof error === "string" ? error : typeof inner.message === "string" ? inner.message : "",
    reason: typeof reason === "string" ? reason : inner.code === "METHOD_PERMISSION_DENIED" && isScope(required) ? "no_permission" : null,
  };
}

/** A method can be refused for other reasons, too. Only for these RightPlace offers its review (Core, `appletScopeReview.ts`). */
const isScope = (required: unknown): boolean => typeof required === "string" && (required === "Applet policy: ScopeDenied" || /^[a-z][a-z0-9_.-]*:[a-z0-9_.*-]+$/i.test(required));
