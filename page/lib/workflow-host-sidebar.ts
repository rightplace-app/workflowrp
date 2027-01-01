// The Applet's menu in RightPlace's left sidebar (`ctx.sdk.workspaces.setSidebar`):
// the saved runs and the workflows, each under a heading that folds and has its own "+", and
// under a workflow its parts (main, functions, events).
// Pure builder: the page owns the state, RightPlace draws the rows.
import type { SidebarItem, SidebarModel } from "@rightplace/applet-sdk/v2";
import type { WorkflowRow } from "../api.js";
import type { RunState } from "./run/types.ts";
import { APPROVALS } from "./run/words.ts";
import { workflowContext, type Place } from "./copy-context.js";
import type { Part } from "./workflow-parts.js";

export const LIST_BLOCK = "workflows";
export const NEW_WORKFLOW = "newWorkflow";
export const APPROVALS_BLOCK = "approvals";
export const APPROVALS_ROW = "approvals";
export const RUNS_BLOCK = "runs";
export const RUNS_SECTION = "runsSection";
export const WORKFLOWS_SECTION = "workflowsSection";
export const NEW_RUN = "newRun";
export const AGENTS_ROW = "agents";
const LOADING_ROWS = 4;

/** A saved run as its row shows it. */
export interface RunRow { id: string; name: string; state: RunState | null; isMissing: boolean }

export interface SidebarInput {
  /** `undefined` until the first read has ended. */
  rows: WorkflowRow[] | undefined;
  failed: boolean;
  openId: string | null;
  openPart: string;
  /** The parts of each workflow, as far as they were read. */
  parts: Readonly<Record<string, Part[]>>;
  /** Those whose script cannot be read, as far as it was looked at. */
  broken: ReadonlySet<string>;
  /** Those with something that could not be saved. */
  unsaved: ReadonlySet<string>;
  expanded: ReadonlySet<string>;
  place: Place;
  /** How many runs wait for the person, and whether their list is shown. */
  approvals: { count: number; isOpen: boolean };
  /** The saved runs, and which one is shown. `undefined` until they are read. */
  runs: { all: readonly RunRow[] | undefined; openId: string | null; isOpen: boolean };
  /** Agents that wait to be connected, and whether their list is shown. */
  agents: { waiting: number; isOpen: boolean };
  /** The sections that are folded. */
  folded: ReadonlySet<string>;
  /** `capabilities.sidebarFeatures` of the host. */
  features: readonly string[];
}

/** A row's id: the workflow, or one part of it. The id of a workflow has no slash; the name of an event can have one. */
export const rowId = (workflow: string, part?: string): string => (part ? `${workflow}/${part}` : workflow);
export const readRowId = (id: string): { workflow: string; part?: string } => {
  const at = id.indexOf("/");
  return at < 0 ? { workflow: id } : { workflow: id.slice(0, at), part: id.slice(at + 1) };
};

/** The stored icon when it is an icon name the host can draw. */
export const iconName = (row: Pick<WorkflowRow, "icon">): string => (row.icon && /^[A-Z][A-Za-z0-9]*$/.test(row.icon.name) ? row.icon.name : "Workflow");

export const CANNOT_BE_READ = "The script cannot be read";
export const NOT_SAVED = "Not saved. Open it to try again";
/** What a person has to know of a workflow that is not open. */
const signOf = (id: string, broken: ReadonlySet<string>, unsaved: ReadonlySet<string>): Pick<SidebarItem, "badges"> => {
  const badges = [
    ...(broken.has(id) ? [{ icon: "TriangleAlert", tone: "red" as const, title: CANNOT_BE_READ }] : []),
    ...(unsaved.has(id) ? [{ icon: "TriangleAlert", tone: "amber" as const, title: NOT_SAVED }] : []),
  ];
  return badges.length > 0 ? { badges } : {};
};

/** Only what one has to look at: that it went well needs no sign. */
const signOfRun = (state: RunState | null, isMissing: boolean): Pick<SidebarItem, "badges"> => {
  const sign = isMissing ? { icon: "TriangleAlert", tone: "amber" as const, title: "Its workflow was deleted" }
    : state === "failed" || state === "refused" ? { icon: "CircleX", tone: "red" as const, title: "The last run failed" }
    : state === "waiting" ? { icon: "UserCheck", tone: "amber" as const, title: "Waiting for an answer" }
    : state === "running" || state === "starting" || state === "stopping" ? { icon: "LoaderCircle", tone: "blue" as const, title: "Running" } : null;
  return sign ? { badges: [sign] } : {};
};

const PART_ICONS: Record<Part["kind"], string> = { main: "House", function: "SquareFunction", event: "Zap" };

export function buildWorkflowSidebarModel({ rows, failed, openId, openPart, parts, broken, unsaved, expanded, place, approvals, agents, runs, folded, features }: SidebarInput): SidebarModel {
  if (!rows) {
    if (failed) return { body: [{ type: "empty", id: "failed", text: "The workflows could not be read." }] };
    return { body: [{ type: "list", id: LIST_BLOCK, items: [], ...(features.includes("listLoading") ? { loadingRows: LOADING_ROWS } : {}) }] };
  }
  if (rows.length === 0) {
    return { body: [{ type: "empty", id: "none", text: "No workflows yet.", action: { id: NEW_WORKFLOW, label: "New workflow" } }] };
  }
  const partRow = (row: WorkflowRow, part: Part): SidebarItem => ({
    id: rowId(row.id, part.id),
    label: part.label,
    icon: PART_ICONS[part.kind],
  });
  const fold = (id: string) => ({ collapsible: true, collapsed: folded.has(id) });
  const line = (id: string) => (features.includes("blockDivider") ? [{ type: "divider" as const, id }] : []);
  return {
    body: [
      {
        type: "section" as const, id: RUNS_SECTION, label: "Runs", ...fold(RUNS_SECTION), emptyText: runs.all ? "A workflow with its values, ready to run" : "", ...(!runs.all && features.includes("sectionLoading") ? { loading: true } : {}),
        actions: [{ type: "button" as const, id: NEW_RUN, icon: "Plus", label: "New run" }],
        content: {
          type: "list" as const, id: RUNS_BLOCK, selected: runs.isOpen && runs.openId ? [runs.openId] : [],
          items: (runs.all ?? []).map(({ id, name, state, isMissing }) => ({ id, label: name, icon: "Play", ...signOfRun(state, isMissing) })),
        },
      },
      ...line("afterRuns"),
      {
        type: "list" as const,
        id: APPROVALS_BLOCK,
        selected: approvals.isOpen ? [APPROVALS_ROW] : agents.isOpen ? [AGENTS_ROW] : [],
        // Approvals only when something waits, or when one looks at it while the last one is answered.
        items: [...(approvals.count > 0 || approvals.isOpen ? [{ id: APPROVALS_ROW, label: APPROVALS, icon: "UserCheck", ...(approvals.count > 0 ? { badges: [{ text: String(approvals.count), tone: "amber" as const, title: "Waiting for your approval" }] } : {}) }] : []),
          { id: AGENTS_ROW, label: "Agents", icon: "Bot", ...(agents.waiting > 0 ? { badges: [{ text: String(agents.waiting), tone: "amber" as const, title: "Waits to be connected" }] } : {}) }],
      },
      ...line("beforeWorkflows"),
      {
        type: "section", id: WORKFLOWS_SECTION, label: "Workflows", ...fold(WORKFLOWS_SECTION),
        actions: [{ type: "button", id: NEW_WORKFLOW, icon: "Plus", label: "New workflow" }],
        content: {
          type: "tree",
          id: LIST_BLOCK,
          multiSelect: false,
          selected: openId && !approvals.isOpen && !agents.isOpen && !runs.isOpen ? [expanded.has(openId) && parts[openId] ? rowId(openId, openPart) : openId] : [],
          expanded: rows.filter((row) => expanded.has(row.id)).map((row) => row.id),
          items: rows.map((row) => ({
            id: row.id,
            label: row.name,
            kind: "group",
            icon: iconName(row),
            ...signOf(row.id, broken, unsaved),
            context: workflowContext(place, row),
            children: parts[row.id]?.map((part) => partRow(row, part)),
          })),
        },
      },
    ],
  };
}
