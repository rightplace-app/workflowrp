import React, { useEffect, useRef, useCallback, memo } from "react";
import Editor, { loader, type OnMount } from "@monaco-editor/react";
import * as Monaco from "monaco-editor";
import { useAtomValue } from "jotai";
import { monacoThemeAtom, astErrorAtom } from "./RobinPathNodes/atoms";
import { registerRobinPathLanguage, updateRobinPathCompletions } from "./modes/robinpathMonacoLang";
import { findNodeByPosition } from "./RobinPathNodes/utils/astUtils";
import { ASTNode } from "./RobinPathNodes/types";
import type { ModuleLookup } from "./RobinPathNodes/utils/codeExtraction";
import "./RobinPathEditor.css";

// Pin the loader to the bundled monaco-editor (currently 0.45.0). By
// default `@monaco-editor/loader` fetches Monaco from a CDN, which
// resolves to whatever the latest stable is — at the time of writing
// that's a build whose new EditContext input pipeline (`<div
// class="native-edit-context">`) silently swallows Space keypresses
// in our setup. Locking to the package we already depend on gives us
// deterministic input behavior and removes the CDN runtime
// dependency entirely.
loader.config({ monaco: Monaco as unknown as typeof Monaco });

export interface RobinPathEditorProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  height?: string;
  selectedNode?: ASTNode | null;
  ast?: ASTNode[];
  onNodeSelect?: (node: ASTNode | null) => void;
  onFocusChange?: (focused: boolean) => void;
  readOnly?: boolean;
  showGutter?: boolean;
  moduleLookup?: ModuleLookup | null;
}

// Register the RobinPath language once via the loader
let langRegistered = false;
loader.init().then((monaco) => {
  if (!langRegistered) {
    registerRobinPathLanguage(monaco);
    langRegistered = true;
  }
});

function RobinPathEditorComponent({
  value,
  onChange,
  placeholder,
  className = "",
  height = "70vh",
  selectedNode,
  ast,
  onNodeSelect,
  onFocusChange,
  readOnly = false,
  showGutter = true,
  moduleLookup = null,
}: RobinPathEditorProps) {
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null);
  const monacoRef = useRef<typeof Monaco | null>(null);
  const decorationsRef = useRef<Monaco.editor.IEditorDecorationsCollection | null>(null);
  const errorDecorationsRef = useRef<Monaco.editor.IEditorDecorationsCollection | null>(null);
  const astError = useAtomValue(astErrorAtom);
  const isSelectingFromEditorRef = useRef(false);
  const isEditorFocusedRef = useRef(false);
  const previousSelectedNodeRef = useRef<ASTNode | null>(null);
  const isDraggingRef = useRef(false);
  const mouseDownPositionRef = useRef<{ lineNumber: number; column: number } | null>(null);
  // Track internal value to avoid controlled input lag
  const internalValueRef = useRef(value);
  const isInternalChangeRef = useRef(false);

  // Host-injected Monaco theme
  const monacoThemeProp = useAtomValue(monacoThemeAtom);
  const resolvedTheme = monacoThemeProp
    ? (typeof monacoThemeProp === 'string' ? monacoThemeProp : 'rp-host-theme')
    : 'vs-dark';

  // Update module completions when moduleLookup changes
  useEffect(() => {
    if (!moduleLookup) return;
    const modules: Array<{
      shortName: string;
      functions: string[];
      functionMetadata?: Record<string, { description?: string }>;
    }> = [];

    for (const [shortName, meta] of Object.entries(moduleLookup)) {
      if (meta && typeof meta === 'object' && 'functions' in meta) {
        modules.push({
          shortName,
          functions: (meta as any).functions || [],
          functionMetadata: (meta as any).functionMetadata,
        });
      }
    }
    updateRobinPathCompletions(modules);
  }, [moduleLookup]);

  // Apply theme changes after mount
  useEffect(() => {
    const m = monacoRef.current;
    if (!m) return;
    if (monacoThemeProp && typeof monacoThemeProp === 'object') {
      m.editor.defineTheme('rp-host-theme', monacoThemeProp as Monaco.editor.IStandaloneThemeData);
      m.editor.setTheme('rp-host-theme');
    } else if (monacoThemeProp && typeof monacoThemeProp === 'string') {
      m.editor.setTheme(monacoThemeProp);
    }
  }, [monacoThemeProp]);

  // Handle editor mount
  const handleEditorDidMount: OnMount = useCallback((editor, monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;

    // Register and apply host-injected Monaco theme if provided
    if (monacoThemeProp && typeof monacoThemeProp === 'object') {
      monaco.editor.defineTheme('rp-host-theme', monacoThemeProp as Monaco.editor.IStandaloneThemeData);
      monaco.editor.setTheme('rp-host-theme');
    } else if (monacoThemeProp && typeof monacoThemeProp === 'string') {
      monaco.editor.setTheme(monacoThemeProp);
    }

    // Create a decorations collection for node highlighting
    decorationsRef.current = editor.createDecorationsCollection([]);
    errorDecorationsRef.current = editor.createDecorationsCollection([]);

    // Focus/blur handlers
    editor.onDidFocusEditorText(() => {
      isEditorFocusedRef.current = true;
      onFocusChange?.(true);
    });

    editor.onDidBlurEditorText(() => {
      isEditorFocusedRef.current = false;
      onFocusChange?.(false);
    });

    // Mouse tracking for drag detection
    editor.onMouseDown((e) => {
      if (e.target.position) {
        mouseDownPositionRef.current = {
          lineNumber: e.target.position.lineNumber,
          column: e.target.position.column,
        };
        isDraggingRef.current = false;
      }
    });

    editor.onMouseMove(() => {
      if (mouseDownPositionRef.current) {
        const pos = editor.getPosition();
        if (pos) {
          const md = mouseDownPositionRef.current;
          if (pos.lineNumber !== md.lineNumber || pos.column !== md.column) {
            isDraggingRef.current = true;
          }
        }
      }
    });

    editor.onMouseUp(() => {
      setTimeout(() => {
        mouseDownPositionRef.current = null;
        isDraggingRef.current = false;
      }, 10);

      // Click-to-select-node disabled — clicking inside the editor
      // should only position the caret, never reach into the canvas
      // and reassign the selected node. Re-enable later if we want
      // bidirectional sync, but keep the cursor-position logic
      // separate from the canvas selection state.
    });

    // Keyboard cursor changes — update focus node visual only
    editor.onDidChangeCursorPosition(() => {
      // Don't trigger on every keystroke — only care about deliberate navigation
    });
  }, [onFocusChange, onNodeSelect, ast]);

  // Handle click → find AST node at cursor.
  //
  // Clicks in the Monaco editor map to the AST node whose codePos
  // contains the cursor position. Rules:
  //   - Click lands ON a different node → select that node.
  //   - Click lands on whitespace, a comment, a decorator line, or any
  //     position NOT inside any AST node → KEEP the current selection.
  //     (The editor is rendered inside the selected node's own panel;
  //     clicking in it to position the cursor should never drop the
  //     selection and collapse the panel to "Select a node…".)
  //   - Click stays on the same node → no-op.
  const handleNodeSelection = useCallback((editor: Monaco.editor.IStandaloneCodeEditor) => {
    if (!ast || !isEditorFocusedRef.current || !onNodeSelect) return;

    const pos = editor.getPosition();
    if (!pos) return;

    // Monaco uses 1-indexed lines, AST uses 0-indexed
    const row = pos.lineNumber - 1;
    const col = pos.column - 1;

    const found = findNodeByPosition(ast, row, col);
    if (!found) return; // cursor not on any node — preserve selection

    const foundNode = found.node;

    const foundCodePos = foundNode.codePos;
    const selectedCodePos = selectedNode?.codePos;

    const isDifferentNode =
      !selectedCodePos ||
      !foundCodePos ||
      foundCodePos.startRow !== selectedCodePos.startRow ||
      foundCodePos.startCol !== selectedCodePos.startCol ||
      foundCodePos.endRow !== selectedCodePos.endRow ||
      foundCodePos.endCol !== selectedCodePos.endCol ||
      foundNode.type !== selectedNode?.type;

    if (isDifferentNode) {
      isSelectingFromEditorRef.current = true;
      onNodeSelect(foundNode);
      setTimeout(() => {
        isSelectingFromEditorRef.current = false;
      }, 0);
    }
  }, [ast, selectedNode, onNodeSelect]);

  // Highlight selected node with decorations
  useEffect(() => {
    if (!editorRef.current || !decorationsRef.current) return;

    // Skip if selection came from editor click
    if (isSelectingFromEditorRef.current) return;

    if (!selectedNode?.codePos) {
      decorationsRef.current.set([]);
      previousSelectedNodeRef.current = null;
      return;
    }

    const { startRow, startCol, endRow, endCol } = selectedNode.codePos;
    const nodeChanged = previousSelectedNodeRef.current !== selectedNode;
    previousSelectedNodeRef.current = selectedNode;

    // Monaco is 1-indexed
    decorationsRef.current.set([
      {
        range: {
          startLineNumber: startRow + 1,
          startColumn: startCol + 1,
          endLineNumber: endRow + 1,
          endColumn: endCol + 2,
        },
        options: {
          className: "robinpath-selected-node",
          // Highlight the entire row(s) the node spans — Monaco's
          // `isWholeLine` paints across the whole gutter-to-edge band
          // even when the AST range is mid-line. Combined with the
          // subtle no-border style this reads as "this row is the
          // selected node" instead of underlining a code slice.
          isWholeLine: true,
        },
      },
    ]);

    // Scroll to node if it changed and is not visible
    if (nodeChanged && editorRef.current) {
      const editor = editorRef.current;
      const visibleRanges = editor.getVisibleRanges();
      const lineNumber = startRow + 1;
      const isVisible = visibleRanges.some(
        (r) => lineNumber >= r.startLineNumber && lineNumber <= r.endLineNumber
      );

      if (!isVisible) {
        editor.revealLineInCenter(lineNumber);
      }
    }
  }, [selectedNode, ast]);

  // Wrapper for onChange — mark as internal so we don't reset cursor
  const handleChange = useCallback((newValue: string | undefined) => {
    if (newValue !== undefined) {
      isInternalChangeRef.current = true;
      internalValueRef.current = newValue;
      onChange(newValue);
    }
  }, [onChange]);

  // Parse-error highlight. The host sets `astErrorAtom` to the
  // parser's error string (e.g. "Expected function name after '.' at
  // line 15, column 0"). Pull line/col out of that text and paint a
  // whole-row decoration so the user can locate the offending line at
  // a glance. Falls back to clearing the decoration when the error
  // is gone (parse succeeded again) or when the message lacks a
  // recognizable position.
  useEffect(() => {
    if (!errorDecorationsRef.current) return;
    if (!astError) {
      errorDecorationsRef.current.set([]);
      return;
    }
    const m = astError.match(/at\s+line\s+(\d+)(?:\s*,\s*column\s+(\d+))?/i);
    if (!m) {
      errorDecorationsRef.current.set([]);
      return;
    }
    const line = parseInt(m[1], 10);
    if (!Number.isFinite(line) || line < 1) {
      errorDecorationsRef.current.set([]);
      return;
    }
    errorDecorationsRef.current.set([
      {
        range: {
          startLineNumber: line,
          startColumn: 1,
          endLineNumber: line,
          endColumn: 1,
        },
        options: {
          isWholeLine: true,
          className: "robinpath-error-line",
          glyphMarginClassName: "robinpath-error-glyph",
          hoverMessage: { value: astError },
        },
      },
    ]);
  }, [astError]);

  // Sync external value changes into Monaco without disrupting cursor.
  // Compare directly to the live model contents — if they already match
  // (because the value prop is the round-trip from a keystroke we just
  // emitted, or any other parent re-render that didn't actually mutate
  // the script), skip the executeEdits call entirely. Going through
  // executeEdits with identical content was blowing away the cursor /
  // focus whenever an unrelated canvas update re-rendered the editor's
  // parent during typing.
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const model = editor.getModel();
    if (!model) return;
    if (model.getValue() === value) return;
    internalValueRef.current = value;
    isInternalChangeRef.current = false;
    const fullRange = model.getFullModelRange();
    editor.executeEdits('external', [{
      range: fullRange,
      text: value,
    }]);
  }, [value]);

  return (
    <div className={`robinpath-editor-container ${className}`}>
      <Editor
        language="robinpath"
        theme={resolvedTheme}
        defaultValue={value}
        onChange={handleChange}
        onMount={handleEditorDidMount}
        height={height}
        options={{
          readOnly,
          lineNumbers: showGutter ? "on" : "off",
          glyphMargin: false,
          folding: true,
          foldingStrategy: "indentation",
          foldingHighlight: true,
          showFoldingControls: "mouseover",
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          fontSize: 14,
          lineHeight: 22,
          tabSize: 2,
          insertSpaces: true,
          autoIndent: "full",
          formatOnPaste: true,
          wordWrap: "off",
          automaticLayout: true,
          lineDecorationsWidth: showGutter ? undefined : 0,
          lineNumbersMinChars: showGutter ? 3 : 0,
          renderLineHighlight: readOnly ? "none" : "all",
          renderLineHighlightOnlyWhenFocus: true,
          quickSuggestions: true,
          suggestOnTriggerCharacters: true,
          acceptSuggestionOnEnter: "on",
          snippetSuggestions: "top",
          tabCompletion: "on",
          bracketPairColorization: { enabled: true },
          guides: { bracketPairs: true, indentation: true },
          matchBrackets: "always",
          autoClosingBrackets: "always",
          autoClosingQuotes: "always",
          autoSurround: "languageDefined",
          cursorBlinking: "blink",
          cursorSmoothCaretAnimation: "off",
          smoothScrolling: false,
          padding: { top: 8, bottom: 8 },
          suggest: {
            showSnippets: true,
            snippetsPreventQuickSuggestions: false,
            showKeywords: true,
            showFunctions: true,
            showVariables: true,
            showModules: true,
          },
        }}
      />
    </div>
  );
}

const RobinPathEditor = memo(RobinPathEditorComponent);
export default RobinPathEditor;
