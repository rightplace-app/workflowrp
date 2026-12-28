// Stands in for `@monaco-editor/react`: the part of its `Editor` and `loader`
// that the copied source uses, on top of RightPlace's own code editor, so the
// page carries no second Monaco and loads nothing from a CDN.
import { useEffect, useRef, useState, type ComponentType } from "react";
import type { CodeEditorProps } from "@rightplace/code-editor";

/* eslint-disable @typescript-eslint/no-explicit-any -- Monaco's own types are not installed here. */
type Monaco = any;
type MonacoEditor = any;
export type OnMount = (editor: MonacoEditor, monaco: Monaco) => void;

interface EditorProps {
  language?: string;
  theme?: string;
  value?: string;
  defaultValue?: string;
  height?: string;
  options?: Record<string, any>;
  onChange?: (value: string | undefined) => void;
  onMount?: OnMount;
}

interface Kit {
  CodeEditor: ComponentType<CodeEditorProps>;
  monaco: Monaco | undefined;
}

const page = globalThis as { MonacoEnvironment?: Record<string, unknown>; monaco?: Monaco };
let kit: Kit | undefined;
let started = false;
let arrived: (kit: Kit) => void;
let refused: (error: unknown) => void;
const ready = new Promise<Kit>((resolve, reject) => {
  arrived = resolve;
  refused = reject;
});
ready.catch(() => undefined); // each editor shows it

/** Loads the code editor when the first editor is shown. */
function load(): Promise<Kit> {
  if (!started) {
    started = true;
    // CodeEditor gives the editor but not Monaco itself, which the RobinPath
    // language and theme need. `globalAPI` is Monaco's own setting for that,
    // read once while it loads: hence the dynamic import.
    page.MonacoEnvironment = { ...page.MonacoEnvironment, globalAPI: true };
    import("@rightplace/code-editor").then(({ CodeEditor }) => {
      kit = { CodeEditor, monaco: page.monaco };
      arrived(kit);
    }, refused);
  }
  return ready;
}

export const loader = {
  config: (_options: unknown) => undefined,
  /** Settles when an editor has loaded Monaco; it does not load it by itself. */
  init: () => new Promise<Monaco>((resolve) => void ready.then(({ monaco }) => monaco && resolve(monaco), () => undefined)),
};

let opened = 0;

export default function Editor({ language = "plaintext", theme, value, defaultValue, height = "100%", options = {}, onChange, onMount }: EditorProps) {
  const [loaded, setLoaded] = useState(kit);
  const [error, setError] = useState(false);
  const [name] = useState(() => `robinpath-editor/${++opened}.${language}`); // one model for each editor
  const mounted = useRef<MonacoEditor>(null);
  const applying = useRef(false);

  useEffect(() => {
    if (loaded) return;
    let live = true;
    load().then((next) => live && setLoaded(next), (failed) => {
      console.error("[workflow] the code editor did not load:", failed);
      if (live) setError(true);
    });
    return () => {
      live = false;
    };
  }, [loaded]);

  // A `value` that changes outside is written into the text without `onChange`.
  useEffect(() => {
    const model = mounted.current?.getModel();
    if (value === undefined || !model || model.getValue() === value) return;
    applying.current = true;
    try {
      mounted.current.executeEdits("value", [{ range: model.getFullModelRange(), text: value }]);
      mounted.current.pushUndoStop();
    } finally {
      applying.current = false;
    }
  }, [value]);

  if (error) return <p role="alert">The code editor could not be loaded.</p>;
  if (!loaded) {
    return (
      <div className="comp-workflow-skeleton" role="status" aria-label="Loading" style={{ height }}>
        {["30%", "55%", "45%"].map((width) => <span key={width} className="comp-workflow-skeleton__bar" style={{ width }} />)}
      </div>
    );
  }
  const { CodeEditor, monaco } = loaded;
  // CodeEditor sets these itself after each change; the text size is RightPlace's.
  const { readOnly, lineNumbers, wordWrap, tabSize, minimap: _minimap, fontSize: _fontSize, lineHeight: _lineHeight, automaticLayout: _layout, ...rest } = options;
  return (
    <div style={{ height }}>
      <CodeEditor
        className="h-full"
        filePath={name}
        language={language}
        theme={theme}
        defaultValue={value ?? defaultValue}
        readOnly={readOnly}
        lineNumbers={lineNumbers}
        wordWrap={wordWrap}
        tabSize={tabSize}
        minimap={false}
        hideStatusBar
        onChange={(text) => {
          if (!applying.current) onChange?.(text);
        }}
        onMount={(editor) => {
          mounted.current = editor;
          mounted.current.updateOptions(rest);
          onMount?.(editor, monaco);
        }}
      />
    </div>
  );
}
