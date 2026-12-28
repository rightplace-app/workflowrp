import { Button } from "@rightplace/ui";
import { Box, GitBranch, House, Layers, Pencil, Plus, Repeat, SquareFunction, Trash2, Workflow as WorkflowIcon, X, Zap, type LucideIcon } from "lucide-react";
import type { WorkflowRow } from "../api.js";
import { partIcon } from "../lib/workflow-host-sidebar.js";
import type { Part } from "../lib/workflow-parts.js";

const ICONS: Record<string, LucideIcon> = { Box, GitBranch, House, Layers, Repeat, SquareFunction, Zap };

/** The same menu inside the page, only where RightPlace has no left sidebar for it. The open workflow shows its parts. */
export function WorkflowMenu({ rows, openId, openPart, parts, resourceId, onOpen, onClosePart, onNew, onDetails, onDelete }: {
  rows: WorkflowRow[];
  openId: string | null;
  openPart: string;
  /** The parts of the open workflow. */
  parts: Part[];
  resourceId?: string;
  onOpen: (id: string, part?: string) => void;
  onClosePart: (part: string) => void;
  onNew: () => void;
  onDetails: (row: WorkflowRow) => void;
  onDelete: (row: WorkflowRow) => void;
}) {
  return (
    <nav className="comp-workflow-menu" aria-label="Workflows">
      <div className="comp-workflow-menu__head" style={{ height: "var(--toolbar-height)" }}>
        <span>Workflows</span>
        <Button variant="ghost" size="icon" title="New workflow" aria-label="New workflow" onClick={onNew}><Plus /></Button>
      </div>
      {rows.map((row) => (
        <div key={row.id} className="comp-workflow-menu__workflow">
          <div className="comp-workflow-menu__row" data-rp-id={row.id} data-rp-type="workflow.item" data-rp-label={row.name} data-rp-source={resourceId}>
            <button type="button" className="comp-workflow-menu__open" aria-current={row.id === openId} onClick={() => onOpen(row.id)}>
              <WorkflowIcon size={14} />
              <span className="comp-workflow-menu__label">{row.name}</span>
            </button>
            <Button variant="ghost" size="icon" title="Details" aria-label={`Details of ${row.name}`} onClick={() => onDetails(row)}><Pencil /></Button>
            <Button variant="ghost" size="icon" title="Delete" aria-label={`Delete ${row.name}`} onClick={() => onDelete(row)}><Trash2 /></Button>
          </div>
          {row.id === openId && parts.map((part) => {
            const Icon = ICONS[partIcon(part)] ?? Box;
            return (
              <div key={part.id} className={`comp-workflow-menu__row comp-workflow-menu__row--part${part.id === openPart ? " comp-workflow-menu__row--active" : ""}`}>
                <button type="button" className="comp-workflow-menu__open" aria-current={part.id === openPart} onClick={() => onOpen(row.id, part.id)}>
                  <Icon size={14} />
                  <span className="comp-workflow-menu__label">{part.label}</span>
                </button>
                {part.kind === "block" && <Button variant="ghost" size="icon" title="Close" aria-label={`Close ${part.label}`} onClick={() => onClosePart(part.id)}><X /></Button>}
              </div>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
