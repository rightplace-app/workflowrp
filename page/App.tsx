import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, useConfirm, useToast } from "@rightplace/ui";
import {
  getAppletUiState, setAppletUiState, useAppletQuery, useSidebarHost, type AppletCtx, type SidebarAction, type SidebarHostMenuItem,
} from "@rightplace/applet-sdk/v2";
import { Pencil, Plus, Trash2, X } from "lucide-react";
import { api, messageOf, type Api, type WorkflowRow } from "./api.js";
import { DetailsModal, type Details } from "./components/DetailsModal.js";
import { WorkflowMenu } from "./components/WorkflowMenu.js";
import { WorkflowSkeleton, WorkflowView } from "./components/WorkflowView.js";
import { setParts, setWorkflows, type CanvasViews } from "./lib/canvas-views.js";
import { useCanvasViews } from "./lib/use-canvas-views.js";
import { copyWorkflowContext, placeOf } from "./lib/copy-context.js";
import { CopyContextIcon } from "./lib/CopyContextIcon.js";
import { useEditorView } from "./lib/use-editor-view.js";
import { parse } from "./lib/robinpath-language.js";
import { buildWorkflowSidebarModel, CLOSE_PART, LIST_BLOCK, NEW_WORKFLOW, readRowId } from "./lib/workflow-host-sidebar.js";
import { MAIN, partsOf, type Part } from "./lib/workflow-parts.js";
import type { EditorControls } from "./vendor/robinpath-react/entry.js";

/** How long RightPlace may take to show the menu before the page draws its own. */
const HOST_SIDEBAR_WAIT_MS = 1_000;
const SAME_CLICK_MS = 500;
const NO_FEATURES: readonly string[] = [];
const NO_PARTS: Part[] = [];

export default function App({ ctx }: { ctx: AppletCtx }) {
  const methods = useMemo(() => api(ctx), [ctx]);
  const place = useMemo(() => placeOf(ctx), [ctx]);
  const toast = useToast();
  const confirm = useConfirm();
  const { data: rows, error } = useAppletQuery(ctx, useCallback(() => methods.list(), [methods]));
  const [openId, keepOpenId] = useOpenWorkflow(ctx);
  const [view, keepView] = useEditorView(ctx);
  const views = useCanvasViews(ctx);
  const [naming, setNaming] = useState<"new" | WorkflowRow | null>(null);
  /** The part of the open workflow that is shown, and the blocks opened on their own in it. */
  const [part, setPart] = useState(MAIN.id);
  const [blocks, setBlocks] = useState<Part[]>(NO_PARTS);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const { parts, keepParts } = useParts(methods, rows, expanded, openId ?? null, views);
  const editor = useRef<EditorControls>(null);
  /** A click on a workflow's row also turns it open or closed; the one that opened it leaves it open. */
  const justOpened = useRef<{ id: string; at: number } | null>(null);
  const flushOpen = useRef<(() => Promise<void>) | null>(null);
  /** Made here and not in the list yet. */
  const justMade = useRef<string | null>(null);

  const setOpenId = useCallback((id: string | null, next: string = MAIN.id) => {
    keepOpenId(id);
    setPart(next);
    setBlocks((id && views?.of(id)?.blocks) || NO_PARTS);
  }, [keepOpenId, views]);
  const open = (id: string, next?: string) => {
    if (id !== openId) setOpenId(id, next);
    else if (next) setPart(next);
  };
  // The open workflow shows its parts.
  useEffect(() => {
    if (openId) setExpanded((now) => new Set(now).add(openId));
  }, [openId]);

  // What was kept of a workflow goes with it, wherever it was deleted.
  useEffect(() => {
    if (!views || !rows) return;
    views.change(setWorkflows(new Set([...rows.map((row) => row.id), ...(justMade.current ? [justMade.current] : [])])), { stored: true });
  }, [views, rows]);

  // Keep something open: the kept workflow, else the newest one.
  useEffect(() => {
    if (openId === undefined || !rows) return;
    const listed = rows.some((row) => row.id === openId);
    if (listed && justMade.current === openId) justMade.current = null;
    if (listed || (openId !== null && openId === justMade.current)) return;
    const next = rows[0]?.id ?? null;
    if (next !== openId) setOpenId(next);
  }, [rows, openId, setOpenId]);

  const create = async (details: Details) => {
    const made = await methods.create(details);
    justMade.current = made.id;
    setOpenId(made.id);
    setNaming(null);
  };
  const change = async (row: WorkflowRow, details: Details) => {
    if (row.id === openId) await flushOpen.current?.();
    if (details.name !== row.name || details.description !== row.description) await methods.update(row.id, details);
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
  const copyContext = async (row: WorkflowRow) => {
    try {
      const why = await copyWorkflowContext(ctx, row);
      if (why === null) toast({ title: "Context copied", message: "Paste it into your agent's chat.", severity: "success" });
      else toast({ title: "Copied without an rpid", message: why, severity: "warning" });
    } catch (failed) {
      toast({ title: "Not copied", message: messageOf(failed), severity: "error" });
    }
  };
  const menuOf = (row: WorkflowRow): SidebarHostMenuItem[] => [
    { label: "Copy context", icon: CopyContextIcon, onAction: () => void copyContext(row) },
    { separator: true },
    { label: "Name and description", icon: Pencil, onAction: () => setNaming(row) },
    { label: "Delete", icon: Trash2, danger: true, onAction: () => void remove(row) },
  ];

  const features = ctx.sdk.workspaces?.capabilities?.sidebarFeatures ?? NO_FEATURES;
  const model = useMemo(
    () => {
      const shown = openId && parts[openId] ? { ...parts, [openId]: [...parts[openId], ...blocks] } : parts;
      return buildWorkflowSidebarModel({ rows, failed: Boolean(error), openId: openId ?? null, openPart: part, parts: shown, expanded, place, features });
    },
    [rows, error, openId, part, parts, blocks, expanded, place, features],
  );
  const { hostSidebar } = useSidebarHost({
    ctx,
    model,
    onAction: (action: SidebarAction, host) => {
      if ((action.type === "toolbar" || action.type === "emptyAction") && action.id === NEW_WORKFLOW) setNaming("new");
      else if (action.type === "select") {
        const row = readRowId(action.id);
        if (row.workflow !== openId && !row.part) justOpened.current = { id: row.workflow, at: Date.now() };
        open(row.workflow, row.part);
      } else if (action.type === "expand") {
        const now = new Set(action.expanded);
        if (justOpened.current && Date.now() - justOpened.current.at < SAME_CLICK_MS) now.add(justOpened.current.id);
        justOpened.current = null;
        setExpanded(now);
      } else if (action.type === "itemAction" && action.actionId === CLOSE_PART) {
        editor.current?.closeTab(readRowId(action.id).part ?? "");
      } else if (action.type === "contextMenu" && action.blockId === LIST_BLOCK) {
        const at = action.id === null ? null : readRowId(action.id);
        const row = rows?.find((entry) => entry.id === at?.workflow);
        const block = at?.part && row?.id === openId ? blocks.find((entry) => entry.id === at.part) : undefined;
        const close: SidebarHostMenuItem[] = block ? [{ label: "Close", icon: X, onAction: () => editor.current?.closeTab(block.id) }, { separator: true }] : [];
        host.presentMenu(action.token, row ? [...close, ...menuOf(row)] : [{ label: "New workflow", icon: Plus, onAction: () => setNaming("new") }]);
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
          parts={[...(parts[openId ?? ""] ?? [MAIN]), ...blocks]}
          resourceId={ctx.resourceId}
          onOpen={open}
          onClosePart={(id) => editor.current?.closeTab(id)}
          onNew={() => setNaming("new")}
          onDetails={setNaming}
          onDelete={(row) => void remove(row)}
        />
      )}
      <main className="page-workflow__main">
        {openId && rows && view && views ? (
          <WorkflowView
            key={openId}
            ctx={ctx}
            methods={methods}
            id={openId}
            view={view}
            views={views}
            onViewChange={keepView}
            part={part}
            blocks={blocks}
            onPart={setPart}
            onParts={keepParts}
            onBlocks={setBlocks}
            controls={editor}
            flushRef={flushOpen}
            onCopyContext={(row) => void copyContext(row)}
            onDetails={setNaming}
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

/** The parts of the workflows whose rows are turned open. The open workflow's come from its editor. */
function useParts(methods: Api, rows: WorkflowRow[] | undefined, expanded: ReadonlySet<string>, openId: string | null, views: CanvasViews | undefined) {
  const [parts, setAll] = useState<Readonly<Record<string, Part[]>>>({});
  const read = useRef(new Map<string, number>());
  const known = useRef<Record<string, Part[]>>({});
  const keepParts = useCallback((id: string, found: Part[], readable = true) => {
    if (readable) {
      views?.change(setParts(id, found, known.current[id]));
      known.current[id] = found;
    }
    setAll((now) => ({ ...now, [id]: found }));
  }, [views]);
  useEffect(() => {
    if (!views) return;
    for (const row of rows ?? []) {
      if (!expanded.has(row.id) || row.id === openId || read.current.get(row.id) === row.updatedAt) continue;
      read.current.set(row.id, row.updatedAt);
      methods.get(row.id).then(({ script }) => parse(script)).then(partsOf).then(
        (found) => keepParts(row.id, found),
        () => setAll((now) => ({ ...now, [row.id]: now[row.id] ?? [MAIN] })), // it cannot be read as it is now
      );
    }
  }, [methods, rows, expanded, openId, views, keepParts]);
  return { parts, keepParts };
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
