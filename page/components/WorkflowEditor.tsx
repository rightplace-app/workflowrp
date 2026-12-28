import { useEffect, useRef, useState } from "react";
import { CodeEditor } from "@rightplace/code-editor";

export interface WorkflowEditorProps {
  /** The RobinPath script. */
  script: string;
  onChange(script: string): void;
  readOnly?: boolean;
  /** Names the open script; two open workflows must not have the same one. */
  documentId: string;
}

/** What this file uses of the editor that CodeEditor hands to onMount. */
interface MountedEditor {
  getValue(): string;
  getModel(): { getFullModelRange(): unknown } | null;
  executeEdits(source: string, edits: { range: unknown; text: string }[]): unknown;
  pushUndoStop(): unknown;
}

const lines = (text: string) => text.replace(/\r\n?/g, "\n");

/** The one place that knows how a script is edited. The page around it only gives and takes the text. */
export function WorkflowEditor({ script, onChange, readOnly = false, documentId }: WorkflowEditorProps) {
  const dark = useDark();
  const editor = useRef<MountedEditor | null>(null);
  const applying = useRef(false);

  // CodeEditor's own `value` skips every second change that comes from outside,
  // so the text is given once and later changes are applied here.
  useEffect(() => {
    const mounted = editor.current;
    const range = mounted?.getModel()?.getFullModelRange();
    if (!mounted || !range || lines(mounted.getValue()) === lines(script)) return;
    applying.current = true;
    try {
      mounted.executeEdits("workflow-changed-elsewhere", [{ range, text: script }]);
      mounted.pushUndoStop();
    } finally {
      applying.current = false;
    }
  }, [script]);

  return (
    <div className="comp-workflow-editor">
      <CodeEditor
        key={documentId}
        className="comp-workflow-editor__code"
        defaultValue={script}
        filePath={`workflow/${documentId}/index.rp`}
        language="plaintext"
        theme={dark ? "vs-dark" : "vs"}
        readOnly={readOnly}
        minimap={false}
        hideStatusBar
        onMount={(mounted) => {
          editor.current = mounted as MountedEditor;
        }}
        onChange={(text) => {
          if (!applying.current) onChange(text);
        }}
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
