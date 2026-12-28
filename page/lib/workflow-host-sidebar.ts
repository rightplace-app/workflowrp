// The Applet's menu in RightPlace's left sidebar (`ctx.sdk.workspaces.setSidebar`).
// Pure builder: the page owns the state, RightPlace draws the rows.
import type { SidebarModel } from "@rightplace/applet-sdk/v2";
import type { WorkflowRow } from "../api.js";
import { workflowContext, type Place } from "./copy-context.js";

export const LIST_BLOCK = "workflows";
export const NEW_WORKFLOW = "newWorkflow";
const LOADING_ROWS = 4;

export interface SidebarInput {
  /** `undefined` until the first read has ended. */
  rows: WorkflowRow[] | undefined;
  failed: boolean;
  openId: string | null;
  place: Place;
  /** `capabilities.sidebarFeatures` of the host. */
  features: readonly string[];
}

/** The stored icon when it is an icon name the host can draw. */
export const iconName = (row: Pick<WorkflowRow, "icon">): string => (row.icon && /^[A-Z][A-Za-z0-9]*$/.test(row.icon.name) ? row.icon.name : "Workflow");

export function buildWorkflowSidebarModel({ rows, failed, openId, place, features }: SidebarInput): SidebarModel {
  const toolbar: SidebarModel["toolbar"] = { items: [{ type: "button", id: NEW_WORKFLOW, icon: "Plus", label: "New workflow" }] };
  if (!rows) {
    if (failed) return { toolbar, body: [{ type: "empty", id: "failed", text: "The workflows could not be read." }] };
    return { toolbar, body: [{ type: "list", id: LIST_BLOCK, items: [], ...(features.includes("listLoading") ? { loadingRows: LOADING_ROWS } : {}) }] };
  }
  if (rows.length === 0) {
    return { toolbar, body: [{ type: "empty", id: "none", text: "No workflows yet.", action: { id: NEW_WORKFLOW, label: "New workflow" } }] };
  }
  return {
    toolbar,
    body: [
      {
        type: "list",
        id: LIST_BLOCK,
        multiSelect: false,
        selected: openId ? [openId] : [],
        items: rows.map((row) => ({ id: row.id, label: row.name, icon: iconName(row), context: workflowContext(place, row) })),
      },
    ],
  };
}
