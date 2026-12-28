import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { nativeModules, RobinPathEditor, RobinPathNodes, type CanvasView, type CodeView, type EditorControls, type EditorTab } from "../vendor/robinpath-react/entry.js";
import { parse, print } from "../lib/robinpath-language.js";
import { codeTheme, ROBINPATH_THEME } from "../lib/robinpath-theme.js";
import type { EditorView } from "../lib/use-editor-view.js";
import { keyOf, setBlocks, setView, type CanvasViews } from "../lib/canvas-views.js";
import { CORE_STEPS } from "../lib/core-steps.js";
import { eventLabel, functionLabel, type Part } from "../lib/workflow-parts.js";

export interface WorkflowEditorProps {
  /** The RobinPath script. */
  script: string;
  onChange(script: string): void;
  /** The view to begin with, and where the person's changes to it go. */
  view: EditorView;
  onViewChange(change: EditorView): void;
  /** Names the open script; two open workflows must not have the same one. */
  documentId: string;
  /** The part that is shown, and the person opening another one in here. */
  part: string;
  onPart(part: string): void;
  /** The blocks the person opened on their own; functions and events are not among them. */
  onBlocks(blocks: Part[]): void;
  /** What stands in the editor's header row, before and after its own controls. */
  headerLeft: ReactNode;
  headerRight: ReactNode;
  controls: Ref<EditorControls>;
  onCode(editor: CodeView): void;
  /** Shows the code at the line that cannot be read. */
  onFixInCode(): void;
  /** Where the person left each part of this workflow. */
  views: CanvasViews;
  workflow: string;
}

/** The steps a person can add: what the language brings. Nothing is looked up or installed. */
const MODULES = [CORE_STEPS, ...Object.entries(nativeModules).map(([shortName, { moduleMetadata, functionMetadata = {} }]) => ({
  name: `@robinpath/${shortName}`,
  shortName,
  version: moduleMetadata?.version ?? "",
  description: moduleMetadata?.summary ?? moduleMetadata?.description ?? "",
  functions: Object.keys(functionMetadata),
  functionMetadata,
}))];

/** What a tab shows, as the sidebar names it: "main" and an opened block have no name of their own. */
function partOf({ id, node }: Pick<EditorTab, "id" | "node">): Pick<Part, "id" | "kind" | "label"> {
  if (node?.type === "define") return { id, kind: "function", label: functionLabel(node.name) };
  if (node?.type === "onBlock") return { id, kind: "event", label: eventLabel(node.eventName) };
  return { id, kind: id === "main" ? "main" : "block", label: "" };
}

const LABELS = { uncategorized: "Modules", searchPlaceholder: "Search steps and modules" };

const format = async (text: string) => print(text, await parse(text));

/** The one place that knows how a script is edited. The page around it only gives and takes the text. */
export function WorkflowEditor({ script, onChange, view, onViewChange, documentId, part, onPart, onBlocks, headerLeft, headerRight, controls, onCode, onFixInCode, views, workflow }: WorkflowEditorProps) {
  const dark = useDark();
  const monacoTheme = useMemo(() => codeTheme(dark), [dark]);

  const latest = useRef({ script, onChange });
  latest.current = { script, onChange };
  // The editor also reports a script it was only given: that is not an edit.
  const changed = useCallback((next: string) => {
    if (next === latest.current.script) return;
    latest.current.script = next;
    latest.current.onChange(next);
  }, []);

  // The editor tells its whole state at any change of it; before it has opened
  // the part it was asked for, that still names "main".
  const canvasViews = useMemo(() => ({
    get: (tab: Pick<EditorTab, "id" | "node">) => views.of(workflow)?.views[keyOf(partOf(tab))],
    keep: (tab: Pick<EditorTab, "id" | "node">, view: CanvasView | null) => views.change(setView(workflow, keyOf(partOf(tab)), view)),
  }), [views, workflow]);
  // The blocks that were open when this workflow was left.
  const [start] = useState(() => ({ tabs: (views.of(workflow)?.blocks ?? []).map(({ id, label, type }) => ({ id, label, nodeKey: id, node: { type: type ?? "" } })) }));

  const last = useRef<{ tabs?: EditorTab[]; part: string }>({ part: "main" });
  const follow = ({ tabs, activeTab }: { tabs: EditorTab[]; activeTab: string }) => {
    if (tabs !== last.current.tabs) {
      const blocks = tabs.filter((tab) => partOf(tab).kind === "block").map(({ id, label, node }): Part => ({ id, label, kind: "block", type: node?.type }));
      views.change(setBlocks(workflow, blocks));
      onBlocks(blocks);
    }
    if (activeTab !== last.current.part) onPart(activeTab);
    last.current = { tabs, part: activeTab };
  };

  return (
    <div className="comp-workflow-editor">
      <RobinPathNodes
        key={documentId}
        script={script}
        onChange={changed}
        onScriptChange={changed}
        onParseAST={parse}
        onFormatScript={format}
        onAstToCode={print}
        theme={ROBINPATH_THEME}
        monacoTheme={monacoTheme}
        customComponents={{ fullCodeEditor: <RobinPathEditor value={script} onChange={changed} onReady={onCode} height="100%" />, headerLeft, headerRight }}
        activeTab={part}
        onUiStateChange={follow}
        controls={controls}
        canvasViews={canvasViews}
        initialUiState={start}
        onFixInCode={onFixInCode}
        initialSettings={view.settings}
        onSettingsChange={(settings) => onViewChange({ settings })}
        // A workflow opens with its nodes (owner, 2026-12-28), beside the code when that was the last choice.
        initialEditMode={view.mode === "node-code" ? "node-code" : "node"}
        onEditModeChange={(mode) => onViewChange({ mode })}
        installedModules={MODULES}
        labels={LABELS}
        showDebugTab={false}
        hideFooter
      />
    </div>
  );
}

function useDark(): boolean {
  const read = () => document.documentElement.classList.contains("dark");
  const [dark, setDark] = useState(read);
  useEffect(() => {
    const observer = new MutationObserver(() => setDark(read()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);
  return dark;
}
