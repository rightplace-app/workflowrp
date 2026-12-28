import React, { useRef, useEffect } from "react";
import Editor, { type OnMount } from "../../../shims/monaco-react";
import type * as Monaco from "monaco-editor";
import { useAtomValue } from "jotai";
import { monacoThemeAtom } from "../atoms";
import "./EditorPreview.css";

interface EditorPreviewProps {
  variables: Record<string, string>;
}

// Example robinpath script for preview
const EXAMPLE_SCRIPT = `# 1. command
log "Hello World" "world"

math.add 5 3 6

# 2. assignment
$name = "Robin"


# 3. ifBlock
$score = 85
if $score >= 90
  log "Grade: A"
elseif $score >= 80
  log "Grade: B"
elseif $score >= 70
  log "Grade: C"
else
  log "Grade: F"
endif

# 5. forLoop
for $i in [1, 2, 3, 4, 5]
  log $i
endfor

# 6. define
def greet $name
  log "Hello" $name
enddef

greet "Bob"

# 7. together
together
  do
    log "Task 1"
  enddo
  do
    log "Task 2"
  enddo
endtogether

# 8. onBlock
on "click"
  log "Button clicked"
endon

# 9. prompt_block
---
  find longest way
---

# 10. comment
# This is a comment
log "This is code" "wonder"`;

export function EditorPreview({ variables }: EditorPreviewProps) {
  const monacoThemeProp = useAtomValue(monacoThemeAtom);
  const resolvedTheme = monacoThemeProp && typeof monacoThemeProp === 'string' ? monacoThemeProp : monacoThemeProp ? 'rp-host-theme' : 'vs-dark';
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null);
  const decorationsRef = useRef<Monaco.editor.IEditorDecorationsCollection | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const handleMount: OnMount = (editor, monaco) => {
    editorRef.current = editor;

    // Create decorations for the selected-node demo
    decorationsRef.current = editor.createDecorationsCollection([
      {
        // Highlight the ifBlock section: lines 12-20 (1-indexed)
        range: new monaco.Range(12, 1, 20, 6),
        options: {
          className: "robinpath-selected-node",
          isWholeLine: false,
        },
      },
    ]);

    // Set selection for code-selection demo (line 2: log "Hello World" "world")
    editor.setSelection(new monaco.Range(2, 1, 2, 28));
  };

  // Apply CSS variables to editor container
  useEffect(() => {
    if (containerRef.current) {
      Object.entries(variables).forEach(([key, value]) => {
        containerRef.current?.style.setProperty(key, value);
      });
    }
  }, [variables]);

  return (
    <div className="comp-rp-editor__preview-container">
      <div ref={containerRef} className="comp-rp-editor__container">
        <Editor
          language="robinpath"
          theme={resolvedTheme}
          value={EXAMPLE_SCRIPT}
          height="500px"
          options={{
            readOnly: true,
            lineNumbers: "on",
            glyphMargin: false,
            folding: false,
            minimap: { enabled: false },
            scrollBeyondLastLine: false,
            fontSize: 14,
            tabSize: 2,
            renderLineHighlight: "none",
            automaticLayout: true,
          }}
          onMount={handleMount}
        />
      </div>
    </div>
  );
}
