import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { nativeModules, RobinPathEditor, RobinPathNodes, type Ast } from "../vendor/robinpath-react/entry.js";
import { parse, print } from "../lib/robinpath-language.js";
import { codeTheme, ROBINPATH_THEME } from "../lib/robinpath-theme.js";
import type { EditorView } from "../lib/use-editor-view.js";

export interface WorkflowEditorProps {
  /** The RobinPath script. */
  script: string;
  onChange(script: string): void;
  /** The view to begin with, and where the person's changes to it go. */
  view: EditorView;
  onViewChange(change: EditorView): void;
  /** Names the open script; two open workflows must not have the same one. */
  documentId: string;
}

/** The steps a person can add: what the language brings. Nothing is looked up or installed. */
const MODULES = Object.entries(nativeModules).map(([shortName, { moduleMetadata, functionMetadata = {} }]) => ({
  name: `@robinpath/${shortName}`,
  shortName,
  version: moduleMetadata?.version ?? "",
  description: moduleMetadata?.summary ?? moduleMetadata?.description ?? "",
  functions: Object.keys(functionMetadata),
  functionMetadata,
}));

/** The one place that knows how a script is edited. The page around it only gives and takes the text. */
export function WorkflowEditor({ script, onChange, view, onViewChange, documentId }: WorkflowEditorProps) {
  const dark = useDark();
  const monacoTheme = useMemo(() => codeTheme(dark), [dark]);
  const [problem, setProblem] = useState("");

  const latest = useRef({ script, onChange });
  latest.current = { script, onChange };
  // The editor also reports a script it was only given: that is not an edit.
  const changed = useCallback((next: string) => {
    if (next === latest.current.script) return;
    latest.current.script = next;
    latest.current.onChange(next);
  }, []);

  const parseShown = useCallback(async (text: string) => {
    const whole = () => text === latest.current.script; // the editor also parses pieces of a script
    try {
      const ast = await parse(text);
      if (whole()) setProblem("");
      return ast;
    } catch (error) {
      if (whole()) setProblem(error instanceof Error ? error.message : String(error));
      throw error;
    }
  }, []);
  const format = useCallback(async (text: string) => print(text, await parse(text)), []);

  return (
    <div className="comp-workflow-editor">
      {problem && (
        <div className="comp-workflow-editor__problem" role="alert">
          The nodes show the script as it was before this error: {problem}
        </div>
      )}
      <div className="comp-workflow-editor__nodes">
        <RobinPathNodes
          key={documentId}
          script={script}
          onChange={changed}
          onScriptChange={changed}
          onParseAST={parseShown}
          onFormatScript={format}
          onAstToCode={print}
          theme={ROBINPATH_THEME}
          monacoTheme={monacoTheme}
          customComponents={{ fullCodeEditor: <RobinPathEditor value={script} onChange={changed} height="100%" /> }}
          initialSettings={view.settings}
          onSettingsChange={(settings) => onViewChange({ settings })}
          initialEditMode={view.mode}
          onEditModeChange={(mode) => onViewChange({ mode })}
          installedModules={MODULES}
          showDebugTab={false}
          hideFooter
        />
      </div>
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
