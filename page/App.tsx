import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Button, useConfirm, useToast } from "@rightplace/ui";
import {
  getAppletUiState, setAppletUiState, useAppletQuery, useSidebarHost, type AppletCtx, type SidebarAction, type SidebarHostMenuItem,
} from "@rightplace/applet-sdk/v2";
import { Copy, Pencil, Plus, SquareFunction, Trash2, Zap } from "lucide-react";
import { api, messageOf, type Api, type WorkflowRow } from "./api.js";
import { DetailsModal, type Details } from "./components/DetailsModal.js";
import { ApprovalsView } from "./components/ApprovalsView.js";
import { AgentsView } from "./components/AgentsList.js";
import { WorkflowMenu } from "./components/WorkflowMenu.js";
import type { NewPart } from "./components/WorkflowEditor.js";
import { WorkflowSkeleton, WorkflowView } from "./components/WorkflowView.js";
import { setParts, setPlace, setWorkflows, type CanvasViews } from "./lib/canvas-views.js";
import { useCanvasViews } from "./lib/use-canvas-views.js";
import { copyWorkflowContext, placeOf, type ChosenSteps } from "./lib/copy-context.js";
import { CopyContextIcon } from "./lib/CopyContextIcon.js";
import { isHeld, onHeld } from "./lib/draft.ts";
import { useAgents } from "./lib/use-agents.js";
import { useEditorView } from "./lib/use-editor-view.js";
import { useRowsLeft } from "./lib/use-rows-left.js";
import { approvalOf, useRunner } from "./lib/use-runner.js";
import { draftKey } from "./lib/use-workflow-draft.js";
import { readScript } from "./canvas/model/read.ts";
import { AGENTS_ROW, APPROVALS_BLOCK, buildWorkflowSidebarModel, LIST_BLOCK, NEW_WORKFLOW, readRowId } from "./lib/workflow-host-sidebar.js";
import { MAIN, partsOf, type Part } from "./lib/workflow-parts.js";

/** How long RightPlace may take to show the menu before the page draws its own. */
const HOST_SIDEBAR_WAIT_MS = 1_000;
const SAME_CLICK_MS = 500;
const NO_FEATURES: readonly string[] = [];

/** `address`: where a link brought one, such as `/resource/<id>?approve=<run>`. */
export default function App({ ctx, address }: { ctx: AppletCtx; address?: string }) {
  const methods = useMemo(() => api(ctx), [ctx]);
  const place = useMemo(() => placeOf(ctx), [ctx]);
  const toast = useToast();
  const confirm = useConfirm();
  const { data: rows, error } = useAppletQuery(ctx, useCallback(() => methods.list(), [methods]));
  const [openId, keepOpenId] = useOpenWorkflow(ctx);
  const [view, keepView] = useEditorView(ctx);
  const views = useCanvasViews(ctx);
  const [rowsLeft, keepRows] = useRowsLeft(ctx);
  const runner = useRunner(ctx, rows, openId ?? null);
  const allWaiting = useSyncExternalStore(runner.subscribe, runner.waiting, runner.waiting);
  const waiting = useMemo(() => allWaiting.filter((run) => !run.question!.to), [allWaiting]);
  // A notification brings one here.
  const [shown, setShown] = useState<"approvals" | "agents" | null>(() => (approvalOf(address) !== null ? "approvals" : null));
  const isApprovals = shown === "approvals";
  const agents = useAgents(methods);
  const waitingAgents = agents.agents.filter((agent) => !agent.isAllowed).length;
  const agentsRow = useMemo(() => ({ waiting: waitingAgents, isOpen: shown === "agents" }), [waitingAgents, shown]);
  const approvals = useMemo(() => ({ count: waiting.length, isOpen: isApprovals }), [waiting.length, isApprovals]);
  const [naming, setNaming] = useState<"new" | WorkflowRow | null>(null);
  /** The part of the open workflow that is shown. */
  const [chosenPart, setPart] = useState<string | null>(null);
  /** A function or event the menu of a workflow asked for. The editor of that workflow makes it, as soon as it is there. */
  const [newPart, setNewPart] = useState<{ workflow: string; kind: NewPart } | null>(null);
  // Until somebody goes to another one, it is the part in which the workflow was left.
  const part = chosenPart ?? ((openId && views?.of(openId)?.place?.part) || MAIN.id);
  const showPart = useCallback((next: string) => {
    setPart(next);
    if (openId) views?.change(setPlace(openId, { part: next }));
  }, [openId, views]);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  /** Rows the host lists beside the sidebar (the pointer rests on them while they are closed). */
  const [pointed, setPointed] = useState<ReadonlySet<string>>(new Set());
  const withParts = useMemo(() => new Set([...expanded, ...pointed]), [expanded, pointed]);
  const { parts, broken, keepParts } = useParts(methods, rows, withParts, openId ?? null, views);
  /** A click on a workflow's row also turns it open or closed; the one that opened it leaves it open. */
  const justOpened = useRef<{ id: string; at: number } | null>(null);
  const flushOpen = useRef<(() => Promise<void>) | null>(null);
  /** Made here and not in the list yet. */
  const justMade = useRef<string | null>(null);
  /** The open workflow, once it was in the list. */
  const wasThere = useRef<string | null>(null);
  const unsaved = useHeld(ctx, rows);

  const setOpenId = useCallback((id: string | null, next: string | null = null) => {
    keepOpenId(id);
    setPart(next);
    if (id && next) views?.change(setPlace(id, { part: next }));
  }, [keepOpenId, views]);
  const open = (id: string, next?: string) => {
    setShown(null);
    if (id !== openId) setOpenId(id, next);
    else if (next) showPart(next);
  };
  // What was open in the sidebar, and which page of it. A link that brings one to an approval counts more.
  useEffect(() => {
    if (!rowsLeft?.isKept) return;
    setExpanded(new Set(rowsLeft.expanded));
    setShown((now) => now ?? rowsLeft.shown);
  }, [rowsLeft]);
  useEffect(() => {
    if (rowsLeft && rows) keepRows({ expanded: rows.map((row) => row.id).filter((id) => expanded.has(id)), shown });
  }, [rowsLeft, keepRows, rows, expanded, shown]);

  // A workflow that is opened shows its parts. The one that is open from the last time is as it was left.
  const isFirst = useRef(true);
  useEffect(() => {
    if (!openId || !rowsLeft) return;
    const isBack = isFirst.current && rowsLeft.isKept;
    isFirst.current = false;
    if (!isBack) setExpanded((now) => new Set(now).add(openId));
  }, [openId, rowsLeft]);

  // What was kept of a workflow goes with it, wherever it was deleted.
  useEffect(() => {
    if (!views || !rows) return;
    views.change(setWorkflows(new Set([...rows.map((row) => row.id), ...(justMade.current ? [justMade.current] : [])])), { stored: true });
  }, [views, rows]);

  // Keep something open: the kept workflow, else the newest one. One that was deleted elsewhere while somebody
  // was at work in it stays: it says so itself, and gives back what was typed.
  useEffect(() => {
    if (openId === undefined || !rows) return;
    const listed = rows.some((row) => row.id === openId);
    if (listed && justMade.current === openId) justMade.current = null;
    if (listed) wasThere.current = openId;
    if (listed || (openId !== null && openId === wasThere.current) || (openId !== null && openId === justMade.current)) return;
    const next = rows[0]?.id ?? null;
    if (next !== openId) setOpenId(next);
  }, [rows, openId, setOpenId]);

  const create = async (details: Details) => {
    const made = await methods.create(details);
    justMade.current = made.id;
    setOpenId(made.id);
    setShown(null);
    setNaming(null);
  };
  const begin = (row: WorkflowRow, kind: NewPart) => {
    open(row.id);
    setNewPart({ workflow: row.id, kind });
  };
  const duplicate = async (row: WorkflowRow) => {
    try {
      // The copy has what is typed now, not what was saved a moment ago.
      if (row.id === openId) await flushOpen.current?.();
      const made = await methods.duplicate(row.id);
      justMade.current = made.id;
      setOpenId(made.id);
    } catch (failed) {
      toast({ title: "Not copied", message: messageOf(failed), severity: "error" });
    }
  };
  const change = async (row: WorkflowRow, details: Details) => {
    if (row.id === openId) await flushOpen.current?.();
    // Only what was changed: somebody else may have written the other one while the window was open.
    const changed = { ...(details.name === row.name ? {} : { name: details.name }), ...(details.description === row.description ? {} : { description: details.description }) };
    if (Object.keys(changed).length > 0) await methods.update(row.id, changed);
    setNaming(null);
  };
  const remove = async (row: WorkflowRow) => {
    const yes = await confirm({
      title: `Delete “${row.name}”?`,
      description: "The workflow and its script are deleted. This cannot be undone.",
      confirmLabel: "Delete",
      variant: "danger",
      kind: "workflow.delete",
    });
    if (!yes) return;
    try {
      // A save on its way must not write the folder again after it is gone.
      if (row.id === openId) await flushOpen.current?.();
      await methods.remove(row.id);
      if (row.id === openId) setOpenId(rows?.find((other) => other.id !== row.id)?.id ?? null);
    } catch (failed) {
      toast({ title: "Not deleted", message: messageOf(failed), severity: "error" });
    }
  };
  const copyContext = async (row: WorkflowRow, steps?: ChosenSteps) => {
    try {
      const why = await copyWorkflowContext(ctx, row, steps);
      if (why === null) toast({ title: "Context copied", message: "Paste it into your agent's chat.", severity: "success" });
      else toast({ title: "Copied without an rpid", message: why, severity: "warning" });
    } catch (failed) {
      toast({ title: "Not copied", message: messageOf(failed), severity: "error" });
    }
  };
  const copyText = async (text: string) => {
    try {
      if (!ctx.sdk.clipboard) throw new Error("This page cannot use the clipboard.");
      await ctx.sdk.clipboard.write(text);
      toast({ title: "Script copied", message: "Paste it into a new workflow, or keep it in a file.", severity: "success" });
    } catch (failed) {
      toast({ title: "Not copied", message: messageOf(failed), severity: "error" });
    }
  };
  const menuOf = (row: WorkflowRow): SidebarHostMenuItem[] => [
    { label: "New function", icon: SquareFunction, onAction: () => begin(row, "function") },
    { label: "New event", icon: Zap, onAction: () => begin(row, "event") },
    { separator: true },
    { label: "Name and description", icon: Pencil, onAction: () => setNaming(row) },
    { label: "Duplicate", icon: Copy, onAction: () => void duplicate(row) },
    { separator: true },
    { label: "Copy context", icon: CopyContextIcon, onAction: () => void copyContext(row) },
    { label: "Delete …", icon: Trash2, danger: true, onAction: () => void remove(row) },
  ];

  const features = ctx.sdk.workspaces?.capabilities?.sidebarFeatures ?? NO_FEATURES;
  const model = useMemo(
    () => buildWorkflowSidebarModel({ rows, failed: Boolean(error), openId: openId ?? null, openPart: part, parts, broken, unsaved, expanded, place, approvals, agents: agentsRow, features }),
    [rows, error, openId, part, parts, broken, unsaved, expanded, place, approvals, agentsRow, features],
  );
  const { hostSidebar } = useSidebarHost({
    ctx,
    model,
    onAction: (action: SidebarAction, host) => {
      if ((action.type === "toolbar" || action.type === "emptyAction") && action.id === NEW_WORKFLOW) setNaming("new");
      else if (action.type === "select" && action.blockId === APPROVALS_BLOCK) setShown(action.id === AGENTS_ROW ? "agents" : "approvals");
      else if (action.type === "select") {
        const row = readRowId(action.id);
        if (row.workflow !== openId && !row.part) justOpened.current = { id: row.workflow, at: Date.now() };
        open(row.workflow, row.part);
      } else if (action.type === "expand") {
        const now = new Set(action.expanded);
        if (justOpened.current && Date.now() - justOpened.current.at < SAME_CLICK_MS) now.add(justOpened.current.id);
        justOpened.current = null;
        setExpanded(now);
      } else if (action.type === "loadChildren" && action.blockId === LIST_BLOCK) {
        setPointed((now) => (now.has(action.id) ? now : new Set(now).add(action.id)));
      } else if (action.type === "contextMenu" && action.blockId === LIST_BLOCK) {
        const at = action.id === null ? null : readRowId(action.id).workflow;
        const row = rows?.find((entry) => entry.id === at);
        host.presentMenu(action.token, row ? menuOf(row) : [{ label: "New workflow", icon: Plus, onAction: () => setNaming("new") }]);
      }
    },
  });
  const ownMenu = useOwnMenu(hostSidebar, typeof ctx.sdk.workspaces?.setSidebar === "function");

  return (
    <div className="page-workflow">
      {ownMenu && rows && rows.length > 0 && (
        <WorkflowMenu
          rows={rows}
          openId={openId ?? null}
          openPart={part}
          parts={parts[openId ?? ""] ?? [MAIN]}
          broken={broken}
          unsaved={unsaved}
          resourceId={ctx.resourceId}
          approvals={approvals}
          onApprovals={() => setShown("approvals")}
          isAgents={shown === "agents"}
          onAgents={() => setShown("agents")}
          onOpen={open}
          onNew={() => setNaming("new")}
          menuOf={menuOf}
        />
      )}
      <main className="page-workflow__main">
        {isApprovals && rows ? (
          <ApprovalsView
            waiting={waiting}
            rows={rows}
            resourceId={ctx.resourceId}
            onAnswer={runner.answer}
            onOpen={open}
            onStop={(workflow) => runner.stop(workflow)}
          />
        ) : shown === "agents" && rows ? (
          <AgentsView ctx={ctx} methods={methods} agents={agents} />
        ) : openId && rows && view && views ? (
          <WorkflowView
            key={openId}
            ctx={ctx}
            methods={methods}
            id={openId}
            rows={rows}
            view={view}
            views={views}
            onViewChange={keepView}
            part={part}
            onPart={showPart}
            onParts={keepParts}
            flushRef={flushOpen}
            onCopyContext={(row, steps) => void copyContext(row, steps)}
            onDetails={setNaming}
            runner={runner}
            agents={agents}
            newPart={newPart?.workflow === openId ? newPart.kind : null}
            onNewPart={() => setNewPart(null)}
            onCopyText={(text) => void copyText(text)}
            onClose={() => setOpenId(rows[0]?.id ?? null)}
          />
        ) : !rows && error ? (
          <p className="page-workflow__message" role="alert">The workflows could not be read: {messageOf(error)}</p>
        ) : !rows || !view || !views || openId === undefined || rows.length > 0 ? (
          <WorkflowSkeleton />
        ) : (
          <div className="page-workflow__empty">
            <h2>No workflows yet</h2>
            <p>A workflow is a list of steps written in RobinPath.</p>
            <Button onClick={() => setNaming("new")}><Plus /> New workflow</Button>
          </div>
        )}
      </main>
      {naming === "new" && <DetailsModal title="New workflow" action="Create" onSubmit={create} onClose={() => setNaming(null)} />}
      {naming && naming !== "new" && <DetailsModal title="Name and description" action="Save" initial={naming} onSubmit={(details) => change(naming, details)} onClose={() => setNaming(null)} />}
    </div>
  );
}

/** The open workflow, kept in Applet State. `undefined` until the kept value is read. */
function useOpenWorkflow(ctx: AppletCtx): [string | null | undefined, (id: string | null) => void] {
  const key = `workflow:${ctx.resourceId}:open`;
  const [id, setId] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const found = (kept: string | null) => live && setId((now) => (now === undefined ? kept : now));
    getAppletUiState(ctx, key, "").then((kept) => found(kept || null), () => found(null));
    return () => {
      live = false;
    };
  }, [ctx, key]);
  const open = useCallback(
    (next: string | null) => {
      setId(next);
      setAppletUiState(ctx, key, next ?? "").catch((error) => console.warn("[workflow] the open workflow was not kept:", error));
    },
    [ctx, key],
  );
  return [id, open];
}

/** The parts of the workflows whose rows show them. The open workflow's come from its editor. */
function useParts(methods: Api, rows: WorkflowRow[] | undefined, expanded: ReadonlySet<string>, openId: string | null, views: CanvasViews | undefined) {
  const [parts, setAll] = useState<Readonly<Record<string, Part[]>>>({});
  /** The workflows whose script cannot be read, as far as this page looked into them. */
  const [broken, setBroken] = useState<ReadonlySet<string>>(new Set());
  const read = useRef(new Map<string, number>());
  const known = useRef<Record<string, Part[]>>({});
  const keepParts = useCallback((id: string, found: Part[], readable = true) => {
    if (readable) {
      views?.change(setParts(id, found, known.current[id]));
      known.current[id] = found;
    }
    setAll((now) => ({ ...now, [id]: found }));
    setBroken((now) => (now.has(id) !== readable ? now : new Set(readable ? [...now].filter((other) => other !== id) : [...now, id])));
  }, [views]);
  useEffect(() => {
    if (!views) return;
    for (const row of rows ?? []) {
      if (!expanded.has(row.id) || row.id === openId || read.current.get(row.id) === row.updatedAt) continue;
      read.current.set(row.id, row.updatedAt);
      methods.get(row.id).then(
        ({ script }) => {
          const found = readScript(script);
          keepParts(row.id, partsOf(found), !found.problems.some((problem) => problem.locks));
        },
        () => setAll((now) => ({ ...now, [row.id]: now[row.id] ?? [MAIN] })), // it could not be fetched
      );
    }
  }, [methods, rows, expanded, openId, views, keepParts]);
  return { parts, broken, keepParts };
}

/** The workflows with something that could not be saved when they were left. It waits until they are opened again. */
function useHeld(ctx: AppletCtx, rows: WorkflowRow[] | undefined): ReadonlySet<string> {
  const held = useSyncExternalStore(onHeld, () => (rows ?? []).filter((row) => isHeld(draftKey(ctx, row.id))).map((row) => row.id).join(" "));
  return useMemo(() => new Set(held.split(" ").filter(Boolean)), [held]);
}

function useOwnMenu(hostSidebar: boolean, possible: boolean): boolean {
  const [waited, setWaited] = useState(!possible);
  useEffect(() => {
    if (waited) return;
    const timer = setTimeout(() => setWaited(true), HOST_SIDEBAR_WAIT_MS);
    return () => clearTimeout(timer);
  }, [waited]);
  return waited && !hostSidebar;
}
