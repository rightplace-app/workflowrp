import { Button } from "@rightplace/ui";
import { Pencil, Plus, Workflow as WorkflowIcon } from "lucide-react";
import type { WorkflowRow } from "../api.js";

/** The same menu inside the page, only where RightPlace has no left sidebar for it. */
export function WorkflowMenu({ rows, openId, resourceId, onOpen, onNew, onRename }: {
  rows: WorkflowRow[];
  openId: string | null;
  resourceId?: string;
  onOpen: (id: string) => void;
  onNew: () => void;
  onRename: (row: WorkflowRow) => void;
}) {
  return (
    <nav className="comp-workflow-menu" aria-label="Workflows">
      <div className="comp-workflow-menu__head" style={{ height: "var(--toolbar-height)" }}>
        <span>Workflows</span>
        <Button variant="ghost" size="icon" title="New workflow" aria-label="New workflow" onClick={onNew}><Plus /></Button>
      </div>
      {rows.map((row) => (
        <div
          key={row.id}
          className={`comp-workflow-menu__row${row.id === openId ? " comp-workflow-menu__row--active" : ""}`}
          data-rp-id={row.id}
          data-rp-type="workflow.item"
          data-rp-label={row.name}
          data-rp-source={resourceId}
        >
          <button type="button" className="comp-workflow-menu__open" aria-current={row.id === openId} onClick={() => onOpen(row.id)}>
            <WorkflowIcon size={14} />
            <span className="comp-workflow-menu__label">{row.name}</span>
          </button>
          <Button variant="ghost" size="icon" title="Rename" aria-label={`Rename ${row.name}`} onClick={() => onRename(row)}><Pencil /></Button>
        </div>
      ))}
    </nav>
  );
}
