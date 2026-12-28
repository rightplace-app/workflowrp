// The Applet's menu in RightPlace's left sidebar (`ctx.sdk.workspaces.setSidebar`):
// each workflow, and under it its parts (main, functions, events, opened blocks),
// which the RobinPath editor used to show as tabs of its own.
// Pure builder: the page owns the state, RightPlace draws the rows.
import type { SidebarItem, SidebarModel } from "@rightplace/applet-sdk/v2";
import type { WorkflowRow } from "../api.js";
import { workflowContext, type Place } from "./copy-context.js";
import type { Part } from "./workflow-parts.js";

export const LIST_BLOCK = "workflows";
export const NEW_WORKFLOW = "newWorkflow";
export const CLOSE_PART = "closePart";
const LOADING_ROWS = 4;

export interface SidebarInput {
  /** `undefined` until the first read has ended. */
  rows: WorkflowRow[] | undefined;
  failed: boolean;
  openId: string | null;
  openPart: string;
  /** The parts of each workflow, as far as they were read. */
  parts: Readonly<Record<string, Part[]>>;
  expanded: ReadonlySet<string>;
  place: Place;
  /** `capabilities.sidebarFeatures` of the host. */
  features: readonly string[];
}

/** A row's id: the workflow, or one part of it. Neither holds a slash. */
export const rowId = (workflow: string, part?: string): string => (part ? `${workflow}/${part}` : workflow);
export const readRowId = (id: string): { workflow: string; part?: string } => {
  const [workflow, part] = id.split("/");
  return part ? { workflow, part } : { workflow };
};

/** The stored icon when it is an icon name the host can draw. */
export const iconName = (row: Pick<WorkflowRow, "icon">): string => (row.icon && /^[A-Z][A-Za-z0-9]*$/.test(row.icon.name) ? row.icon.name : "Workflow");

const BLOCK_ICONS: Record<string, string> = { forLoop: "Repeat", whileBlock: "Repeat", ifBlock: "GitBranch", together: "Layers" };
export const partIcon = (part: Part): string =>
  part.kind === "main" ? "House" : part.kind === "function" ? "SquareFunction" : part.kind === "event" ? "Zap" : (BLOCK_ICONS[part.type ?? ""] ?? "Box");

export function buildWorkflowSidebarModel({ rows, failed, openId, openPart, parts, expanded, place, features }: SidebarInput): SidebarModel {
  const toolbar: SidebarModel["toolbar"] = { items: [{ type: "button", id: NEW_WORKFLOW, icon: "Plus", label: "New workflow" }] };
  if (!rows) {
    if (failed) return { toolbar, body: [{ type: "empty", id: "failed", text: "The workflows could not be read." }] };
    return { toolbar, body: [{ type: "list", id: LIST_BLOCK, items: [], ...(features.includes("listLoading") ? { loadingRows: LOADING_ROWS } : {}) }] };
  }
  if (rows.length === 0) {
    return { toolbar, body: [{ type: "empty", id: "none", text: "No workflows yet.", action: { id: NEW_WORKFLOW, label: "New workflow" } }] };
  }
  const partRow = (row: WorkflowRow, part: Part): SidebarItem => ({
    id: rowId(row.id, part.id),
    label: part.label,
    icon: partIcon(part),
    ...(part.kind === "block" ? { actions: [{ id: CLOSE_PART, icon: "X", label: "Close" }] } : {}),
  });
  return {
    toolbar,
    body: [
      {
        type: "tree",
        id: LIST_BLOCK,
        multiSelect: false,
        selected: openId ? [expanded.has(openId) && parts[openId] ? rowId(openId, openPart) : openId] : [],
        expanded: rows.filter((row) => expanded.has(row.id)).map((row) => row.id),
        items: rows.map((row) => ({
          id: row.id,
          label: row.name,
          kind: "group",
          icon: iconName(row),
          context: workflowContext(place, row),
          children: parts[row.id]?.map((part) => partRow(row, part)),
        })),
      },
    ],
  };
}
