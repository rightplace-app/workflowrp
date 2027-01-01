/** Everything the page says about running, in one place. */
import { plain } from "./plain.ts";
import type { Result } from "./result.ts";
import { isOver } from "./types.ts";
import type { LeftOut, Problem, Reached, Run } from "./types.ts";

export const RUN = "Run";
export const STOP = "Stop";
export const RUN_AGAIN = "Run again";
export const LOG = "Log of the run";
/** The language gives back its last value, `$`. It can be from the middle of the workflow, when the steps after it give none. */
export const LAST_VALUE = "Last value";
export const GO_TO_STEP = "Go to the step";
export const SHOW_RUN = "Show the run";
export const RUN_FROM = "Run from here";
export const FROM_WHAT = "From the chosen step on. The steps before it keep what they gave in the last run.";
export const NO_RUN_YET = "Run the workflow once first. Then this step can begin with what the steps before it gave.";
export const fromWords = (step: string): string => `Began with step ${step}. The steps before it kept what they gave in the last run.`;
export const FULL = "Show the run in full";
export const BESIDE = "Back beside the steps";
export const OPEN_CODE = "Open in Code";
export const COPY_ERROR = "Copy context: this error, for your agent";
export const CHANGED = "Changed since this run";
export const APPROVALS = "Approvals";
export const WAITS = "Waiting for your approval";
export const APPROVE = "Approve";
export const REFUSE = "Refuse";
/** So that nobody is surprised by what comes after the button. */
export const WHAT_FOLLOWS = "Approve: its steps run. Refuse: they are left out, and the workflow goes on.";
export const NOT_KEPT = "This could not be saved: when RightPlace is closed before you answer, the run is lost";
export const NOT_A_PERSON = "Only a person can answer this. An agent pressed the button, or RightPlace could not tell who did";
export const NOT_ANSWERED = "Your answer could not be saved. Try again";
export const NOT_ASKED_OTHER = "The question could not be put to another agent. Try again";
export const NO_AGENT = "Nobody is chosen who answers this question. Choose an agent in the step";
export const ASK_OTHER = "Ask another agent";
export const waitsFor = (agent: string): string => `Waiting for ${agent}`;
export const reachedWords = (agent: string, reached: Reached): string => ({
  asking: "Asking …",
  sent: "It has the question",
  unknown_agent: `No agent is called ${agent} here. Connect one, or ask another agent.`,
  not_allowed: `${agent} waits to be connected. Open Agents and press Connect.`,
  off: `${agent} is not connected now. It is asked as soon as it is.`,
})[reached];
export const askedForTool = (tool: string): string => `RightPlace asks you whether this workflow may use “${tool}”. Answer it there, and the run goes on.`;
export const TOOL_REFUSED = "You did not allow this tool for this workflow";
export const TOOL_TOO_LARGE = "The answer of this tool was too large to use. The step was done";
export const mayStillFinish = (tool: string): string => `“${tool}” had begun, and may still finish what it does`;
export const CHOOSE = "Choose a Resource";
export const CHOOSE_FIRST = "Choose a Resource first";
/** Where the Resources are not known. */
export const CHOOSE_HERE = "Open this in the Approvals to choose a Resource.";
export const NOTHING_WAITS = "Nothing waits for your approval.";
export const NOTHING_YET = "Nothing yet";
export const NOTHING_LOGGED = "Nothing was logged";
export const INSIDE = "Something inside went wrong";

const many = (count: number, one: string, more: string): string => (count === 1 ? `1 ${one}` : `${count.toLocaleString("en-US")} ${more}`);

/** `0.4 s`, `12.0 s`, `1 min 5 s`. */
export function tookWords(ms: number): string {
  const seconds = Math.max(0, ms) / 1000;
  return seconds < 59.95 ? `${seconds.toFixed(1)} s` : wholeSeconds(Math.round(seconds));
}
const wholeSeconds = (seconds: number): string => (seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`);
const sinceWords = (run: Run, now: number): string => wholeSeconds(Math.max(0, Math.floor((now - run.startedAt) / 1000)));
const took = (run: Run): string => tookWords((run.endedAt ?? run.startedAt) - run.startedAt);
/** `10:42`. Not the way this computer writes it: a Korean or German word would stand in an English sentence. */
export const clockWords = (at: number): string => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/** With seconds: a run that says the same as the one before can still be told from it. */
const momentWords = (at: number): string => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

/** The button in the header. What was refused has not run, so there is no "again". */
export const buttonWords = (run: Run | null): string => (!run || run.state === "refused" ? RUN : isOver(run) && run.state !== "waiting" ? RUN_AGAIN : STOP);

/** The state above the log. `now` only counts while it runs. */
export function stateWords(run: Run, now: number): string {
  switch (run.state) {
    case "starting": return "Starting";
    case "running": return run.tool?.asks ? "RightPlace asks you" : `Running, ${sinceWords(run, now)}`;
    case "stopping": return "Stopping";
    case "waiting": return run.question?.to ? waitsFor(run.question.to.agent) : WAITS;
    case "done": return `Done, ${momentWords(run.startedAt)}, ${took(run)}`;
    case "failed": return `Failed, ${momentWords(run.startedAt)}, after ${took(run)}`;
    case "stopped": return "Stopped";
    case "refused": return "Not run";
  }
}

/** The footer. `step`: "13" or "2 in makeInvoice", the step where it went wrong, when that step is still there. */
export function footerWords(run: Run, now: number, step = ""): string {
  if (run.state === "done") return `Ran ${clockWords(run.startedAt)}, ${took(run)}`;
  if (run.state === "failed") return `Failed${step && ` at step ${step}`}, after ${took(run)}`;
  if (run.state === "refused" && step) return `Not run, because of step ${step}`;
  return stateWords(run, now);
}

/** For somebody who does not see the button change: without the seconds, which would be read aloud one by one. */
export function toldWords(run: Run | null): string {
  if (!run) return "";
  if (run.question) return `${stateWords(run, 0)}: ${run.question.text}`;
  const text = run.state === "running" && !run.tool?.asks ? "Running" : stateWords(run, 0);
  return run.problem ? `${text}. ${problemWords(run.problem).text}` : text;
}

export function leftOutWords({ steps, values }: LeftOut): string {
  const parts = [
    ...(steps === 0 ? [] : [many(steps, "step that is not finished", "steps that are not finished")]),
    ...(values === 0 ? [] : [many(values, "value that is not saved", "values that are not saved")]),
  ];
  return parts.length === 0 ? "" : `${parts.join(" and ")} ${steps + values === 1 ? "was" : "were"} left out`;
}
export const hiddenWords = (lines: number): string => (lines === 0 ? "" : `${many(lines, "line before is", "lines before are")} not shown`);
export const CUT_LINE = "The rest of this line is not shown";
export const CUT_RESULT = "Only the beginning is shown";

/** What the script is told, and what stands in the log, when a step asks for something the runner does not have. */
export const notAvailable = (name: string): string => `${name} is not available when a workflow runs here yet`;

/** What came out. `isWords`: words of ours, not the value itself. */
export function resultWords(result: Result): { text: string; isWords: boolean } {
  if (result.type === "returned") return { text: "A step ended the workflow. If it returned a value, that can not be shown yet.", isWords: true };
  if (result.type === "null") return { text: "Nothing", isWords: true };
  // Both come as the same nothing.
  if (result.type === "float" && result.text === "null") return { text: "Not a number, or one too large to show", isWords: true };
  if (result.type === "string" && result.text === "") return { text: "An empty text", isWords: true };
  return { text: result.text, isWords: false };
}

const SETTINGS = "Settings, Applets & Channels, Sidecars";
/** The states of the program in which the panel gives a way to it (`panel/Get.tsx`). */
const TO_GET = new Set(["absent", "downloading", "failed"]);
export const GET = "Install";
export const IN_SETUP = "Install it in RightPlace's Settings. Then the workflow runs.";
export const GET_AGAIN = "Try again";
export const ASKED = "Choose Download in RightPlace's window. Then the workflow runs.";
export const NOT_ASKED = `Download RobinPath Workflow in ${SETTINGS}. Then run it again.`;
export const gettingWords = (part: number | null): string => (part === null ? "Downloading …" : `Downloading, ${Math.floor(part * 100)} %`);

const WORDS: Record<string, string> = {
  too_long: "This workflow is too long to run here yet.",
  absent: "RobinPath, the program that runs workflows, is not on this computer yet.",
  downloading: "RobinPath, the program that runs workflows, is being downloaded.",
  failed: "RobinPath, the program that runs workflows, could not be downloaded or started.",
  not_listed: "RobinPath, the program that runs workflows, is not on RightPlace's list of sidecars yet.",
  list_unknown: "RightPlace could not read its list of sidecars. Look at your connection and try again.",
  incompatible: "RobinPath and this version of Workflow do not fit together. Update both.",
  unsupported_system: "Running is not available on this system yet.",
  // RightPlace shows the button for it itself, above the page of every Applet that lacks one.
  no_permission: "Workflow needs a permission before it can run. Choose Review above the page.",
  not_heard: "The program that runs workflows does not answer. Close this tab, open it again and run the workflow once more.",
  program_ended: "The program that runs workflows ended.",
  no_answer: "The program that runs workflows did not answer any more.",
  unreachable: "The program that runs workflows could not be reached.",
  timeout: "It took too long and was ended.",
  past_mismatch: "It did not take the same way as before your answer, so it was ended. Run it again.",
  too_many_clock_reads: "It read the time too often to wait for an answer.",
  not_a_person: "A person approved something in the last run, and an agent can not begin with that. Run the workflow from its start.",
  from_not_kept: "A step before this one asks for something it did not ask for in the last run. Run the workflow from its start.",
  from_not_reached: "The run did not come to this step. Run the workflow from its start.",
  busy: "Too many workflows run at the same time. Try again in a moment.",
  memory_limit_exceeded: "It needed too much memory and was ended.",
  call_depth_exceeded: "A function calls itself again and again.",
  result_too_large: "The last value is too large to show.",
};

/** What the language says of the script itself. Its words are meant for whoever wrote it. */
const OF_SCRIPT = new Set(["syntax_error", "script_error", "fatal_error", "not_supported", "host_error"]);

/**
 * What went wrong, in one sentence. `reason` is for small print: what was said by whoever refused it, where the
 * sentence can not say more than that it did not work. RightPlace has more reasons than a person can do
 * something about: `not_verified`, `storage`, …
 */
export function problemWords({ code, message }: Problem): { text: string; reason: string } {
  const unknown = OF_SCRIPT.has(code) ? /^Undefined variable: (\$\w+)/.exec(message) : null;
  // The language says this only where a part of the value is asked for: `$order.total`, and also `$0.50`.
  if (unknown && /^\$\d/.test(unknown[1])) return { text: `${unknown[1]} has no value`, reason: `“${unknown[1]}” stands for a value that was sent along, and none was. To write an amount of money, put a backslash before it: \\${unknown[1]}` };
  if (unknown) return { text: `${unknown[1]} has no value`, reason: "No step before this one gives it a value. Look at how the name is written, or let an earlier step set it." };
  if (OF_SCRIPT.has(code) && message) return { text: plain(message), reason: "" };
  if (Object.hasOwn(WORDS, code)) return { text: WORDS[code], reason: "" };
  return { text: "Workflows can not run right now.", reason: (message || code).replace(/^sidecar_unavailable: /, "").replaceAll("_", " ") };
}

/** The program can be downloaded right where it is missed. */
export const isToGet = ({ code }: Pick<Problem, "code">): boolean => TO_GET.has(code);
