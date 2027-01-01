import { useState, type MouseEvent } from "react";
import { Button } from "@rightplace/ui";
import type { SidebarHostMenuItem } from "@rightplace/applet-sdk/v2";
import { Bot, ChevronDown, ChevronRight, Ellipsis, House, Plus, SquareFunction, TriangleAlert, Workflow as WorkflowIcon, Zap, UserCheck, type LucideIcon } from "lucide-react";
import type { WorkflowRow } from "../api.js";
import { Menu, type MenuState } from "../canvas/view/canvas/Menu.tsx";
import type { MenuItem } from "../canvas/view/canvas/menu.ts";
import { APPROVALS } from "../lib/run/words.ts";
import type { RunRow } from "../lib/workflow-host-sidebar.js";
import { StateIcon } from "./runs/RunOutcome.js";
import { CANNOT_BE_READ, NOT_SAVED, RUNS_SECTION, WORKFLOWS_SECTION } from "../lib/workflow-host-sidebar.js";
import type { Part } from "../lib/workflow-parts.js";

const ICONS: Record<Part["kind"], LucideIcon> = { main: House, function: SquareFunction, event: Zap };

/** The same menu inside the page, only where RightPlace has no left sidebar for it. The open workflow shows its parts. */
export function WorkflowMenu({ rows, openId, openPart, parts, broken, unsaved, resourceId, approvals, onApprovals, runs, openRun, onRun, onNewRun, runMenuOf, folded, onFold, isAgents, onAgents, onOpen, onNew, menuOf }: {
  rows: WorkflowRow[];
  openId: string | null;
  openPart: string;
  /** The parts of the open workflow. */
  parts: Part[];
  /** Those whose script cannot be read, and those with something that is not saved. */
  broken: ReadonlySet<string>;
  unsaved: ReadonlySet<string>;
  resourceId?: string;
  approvals: { count: number; isOpen: boolean };
  onApprovals: () => void;
  runs: readonly RunRow[];
  openRun: string | null;
  onRun: (id: string) => void;
  onNewRun: () => void;
  runMenuOf: (id: string) => SidebarHostMenuItem[];
  /** The sections that are folded. */
  folded: ReadonlySet<string>;
  onFold: (id: string, isFolded: boolean) => void;
  isAgents: boolean;
  onAgents: () => void;
  onOpen: (id: string, part?: string) => void;
  onNew: () => void;
  /** What RightPlace's own sidebar offers for a workflow. */
  menuOf: (row: WorkflowRow) => SidebarHostMenuItem[];
}) {
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [from, setFrom] = useState<HTMLElement | null>(null);
  const openAt = (row: WorkflowRow, x: number, y: number, button: HTMLElement) => openItems(menuOf(row), x, y, button);
  const openItems = (items: SidebarHostMenuItem[], x: number, y: number, button: HTMLElement) => {
    setFrom(button);
    setMenu({ x, y, items: items.map((item) => ({ ...item, label: item.label ?? "", onAction: item.onAction ?? (() => undefined) }) as MenuItem) });
  };
  const underPointer = (row: WorkflowRow) => (event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    openAt(row, event.clientX, event.clientY, event.currentTarget);
  };
  const head = (id: string, label: string, add: string, onAdd: () => void) => (
    <div className="comp-workflow-menu__head" style={{ height: "var(--toolbar-height)" }}>
      <button type="button" className="comp-workflow-menu__fold" aria-expanded={!folded.has(id)} onClick={() => onFold(id, !folded.has(id))}>{folded.has(id) ? <ChevronRight size={14} /> : <ChevronDown size={14} />}<span>{label}</span></button>
      <Button variant="ghost" size="icon" title={add} aria-label={add} onClick={onAdd}><Plus /></Button>
    </div>
  );
  return (
    <nav className="comp-workflow-menu" aria-label="Workflows">
      {head(RUNS_SECTION, "Runs", "New run", onNewRun)}
      {!folded.has(RUNS_SECTION) && runs.map((run) => (
        <div
          key={run.id} className={`comp-workflow-menu__row${run.id === openRun ? " comp-workflow-menu__row--active" : ""}`} data-rp-id={run.id} data-rp-type="workflow.savedRun" data-rp-label={run.name} data-rp-source={resourceId}
          onContextMenu={(event) => (event.preventDefault(), openItems(runMenuOf(run.id), event.clientX, event.clientY, event.currentTarget))}
        >
          <button type="button" className="comp-workflow-menu__open" aria-current={run.id === openRun} onClick={() => onRun(run.id)}><StateIcon state={run.state} /><span className="comp-workflow-menu__label">{run.name}</span></button>
        </div>
      ))}
      {(approvals.count > 0 || approvals.isOpen) && (
        <div className={`comp-workflow-menu__row${approvals.isOpen ? " comp-workflow-menu__row--active" : ""}`}>
          <button type="button" className="comp-workflow-menu__open" aria-current={approvals.isOpen} onClick={onApprovals}>
            <UserCheck size={14} />
            <span className="comp-workflow-menu__label">{APPROVALS}</span>
            {approvals.count > 0 && <span className="comp-workflow-menu__sign">{approvals.count}</span>}
          </button>
        </div>
      )}
      <div className={`comp-workflow-menu__row${isAgents ? " comp-workflow-menu__row--active" : ""}`}>
        <button type="button" className="comp-workflow-menu__open" aria-current={isAgents} onClick={onAgents}><Bot size={14} /><span className="comp-workflow-menu__label">Agents</span></button>
      </div>
      {head(WORKFLOWS_SECTION, "Workflows", "New workflow", onNew)}
      {!folded.has(WORKFLOWS_SECTION) && rows.map((row) => (
        <div key={row.id} className="comp-workflow-menu__workflow">
          <div className="comp-workflow-menu__row" data-rp-id={row.id} data-rp-type="workflow.item" data-rp-label={row.name} data-rp-source={resourceId} onContextMenu={underPointer(row)}>
            <button type="button" className="comp-workflow-menu__open" aria-current={row.id === openId} onClick={() => onOpen(row.id)}>
              <WorkflowIcon size={14} />
              <span className="comp-workflow-menu__label">{row.name}</span>
              {broken.has(row.id) && <TriangleAlert className="comp-workflow-menu__sign comp-workflow-menu__sign--broken" size={14} role="img" aria-label={CANNOT_BE_READ}><title>{CANNOT_BE_READ}</title></TriangleAlert>}
              {unsaved.has(row.id) && <TriangleAlert className="comp-workflow-menu__sign" size={14} role="img" aria-label={NOT_SAVED}><title>{NOT_SAVED}</title></TriangleAlert>}
            </button>
            <Button
              variant="ghost" size="icon" title="More" aria-label={`More for ${row.name}`} aria-haspopup="menu"
              onClick={({ currentTarget }) => openAt(row, currentTarget.getBoundingClientRect().left, currentTarget.getBoundingClientRect().bottom + 2, currentTarget)}
            ><Ellipsis /></Button>
          </div>
          {row.id === openId && parts.map((part) => {
            const Icon = ICONS[part.kind];
            return (
              <div key={part.id} className={`comp-workflow-menu__row comp-workflow-menu__row--part${part.id === openPart ? " comp-workflow-menu__row--active" : ""}`} onContextMenu={underPointer(row)}>
                <button type="button" className="comp-workflow-menu__open" aria-current={part.id === openPart} onClick={() => onOpen(row.id, part.id)}>
                  <Icon size={14} />
                  <span className="comp-workflow-menu__label">{part.label}</span>
                </button>
              </div>
            );
          })}
        </div>
      ))}
      <Menu state={menu} onClose={() => setMenu(null)} returnFocusTo={from} />
    </nav>
  );
}
