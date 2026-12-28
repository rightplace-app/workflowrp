import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import Editor, { type OnMount } from "../../../shims/monaco-react";
import type * as Monaco from "monaco-editor";
import { useAtomValue } from "jotai";
import { monacoThemeAtom } from "../atoms";
import "./ObjectEditor.css";

interface ObjectEditorProps {
  value: any;
  onChange: (newValue: any) => void;
  label?: string;
  placeholder?: string;
}

export const ObjectEditor = React.memo(function ObjectEditor({
  value,
  onChange,
  label,
  placeholder = "Edit JSON object...",
}: ObjectEditorProps) {
  const monacoThemeProp = useAtomValue(monacoThemeAtom);
  const resolvedTheme = monacoThemeProp && typeof monacoThemeProp === 'string' ? monacoThemeProp : monacoThemeProp ? 'rp-host-theme' : 'vs-dark';

  // Helper function to safely convert value to JSON string
  const valueToString = (val: any): string => {
    if (val === null || val === undefined) {
      return "null";
    }
    if (typeof val === "string") {
      try {
        const parsed = JSON.parse(val);
        return JSON.stringify(parsed, null, 2);
      } catch {
        return val;
      }
    }
    try {
      return JSON.stringify(val, null, 2);
    } catch (err) {
      return String(val);
    }
  };

  const safeStringValue = useMemo(() => {
    return valueToString(value);
  }, [value]);

  const [jsonText, setJsonText] = useState<string>(() => safeStringValue);
  const [isValid, setIsValid] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previousValueRef = useRef<string>(safeStringValue);

  // Update jsonText when value prop changes (but only if not currently editing)
  useEffect(() => {
    if (!isEditing) {
      const formatted = safeStringValue;
      if (formatted !== previousValueRef.current) {
        setJsonText(formatted);
        previousValueRef.current = formatted;
        setIsValid(true);
        setErrorMessage(null);
      }
    }
  }, [safeStringValue, isEditing]);

  const validateAndUpdate = useCallback((text: string) => {
    const textStr = typeof text === "string" ? text : String(text);

    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
    }

    setJsonText(textStr);
    previousValueRef.current = textStr;
    setIsEditing(true);

    try {
      const trimmed = textStr.trim();
      let parsed: any;

      if (trimmed === "" || trimmed === "null") {
        parsed = null;
      } else {
        parsed = JSON.parse(textStr);
      }

      setIsValid(true);
      setErrorMessage(null);

      timeoutRef.current = setTimeout(() => {
        onChange(parsed);
        setIsEditing(false);
      }, 500);
    } catch (err) {
      setIsValid(false);
      setErrorMessage(err instanceof Error ? err.message : "Invalid JSON");
      setIsEditing(false);
    }
  }, [onChange]);

  const handleChange = useCallback((newValue: string | undefined) => {
    validateAndUpdate(newValue ?? "");
  }, [validateAndUpdate]);

  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
    };
  }, []);

  const editorValue = useMemo(() => {
    if (typeof jsonText === "string" && jsonText !== "") {
      return jsonText;
    }
    return typeof safeStringValue === "string" ? safeStringValue : "";
  }, [jsonText, safeStringValue]);

  return (
    <div className="comp-rp-object-editor">
      {label && <div className="comp-rp-object-editor__label">{label}</div>}
      <div
        className={`comp-rp-object-editor__wrapper ${
          !isValid ? "invalid" : ""
        }`}
      >
        <Editor
          language="json"
          theme={resolvedTheme}
          value={editorValue}
          onChange={handleChange}
          height="300px"
          options={{
            lineNumbers: "on",
            glyphMargin: false,
            folding: true,
            minimap: { enabled: false },
            scrollBeyondLastLine: false,
            fontSize: 14,
            tabSize: 2,
            automaticLayout: true,
            renderLineHighlight: "line",
          }}
        />
        {!isValid && errorMessage && (
          <div className="comp-rp-object-editor__error">{errorMessage}</div>
        )}
        {isValid && isEditing && (
          <div className="comp-rp-object-editor__status">
            Changes will be applied automatically...
          </div>
        )}
      </div>
    </div>
  );
});
