/**
 * Editor for `think ... endthink` AI blocks.
 *
 * Surfaced: the four modifiers every user touches every time — prompt
 * body, capture target, model alias, output format — plus stream and
 * fallback below. Tools / guard / memory / observe stay on code mode
 * (rarely edited, structurally complex).
 *
 * All field reads/writes route through `nodeShape/think` so the
 * parser/emitter field-name divergence (`prompt`/`rawText`,
 * `fallback`/`fallbackModel`, `observe`/`observeVar`, `memory`/`memoryKey`)
 * is invisible here.
 */
import { useCallback } from "react";
import { Field, VariableInput } from "../primitives";
import * as think from "../nodeShape/think";
import { HintLine, TextField, type SimpleEditorProps } from "./shared";

export function ThinkBlockSimpleEditor({ node, onCommit }: SimpleEditorProps) {
  const n = node as any;
  const model = think.getModel(n);
  const intoVar = think.getInto(n);
  const outputType = think.getOutputType(n);
  const fallback = think.getFallback(n);
  const stream = think.getStream(n);
  const promptBody = think.getPrompt(n);

  const setModel = useCallback(
    (next: string) => { think.setModel(n, next); onCommit(); },
    [n, onCommit]
  );
  const setInto = useCallback(
    (next: string) => { think.setInto(n, next); onCommit(); },
    [n, onCommit]
  );
  const setOutputType = useCallback(
    (next: string) => { think.setOutputType(n, next); onCommit(); },
    [n, onCommit]
  );
  const setFallback = useCallback(
    (next: string) => { think.setFallback(n, next); onCommit(); },
    [n, onCommit]
  );
  const setStream = useCallback(
    (next: boolean) => { think.setStream(n, next); onCommit(); },
    [n, onCommit]
  );
  const setPromptBody = useCallback(
    (next: string) => { think.setPrompt(n, next); onCommit(); },
    [n, onCommit]
  );

  return (
    <div className="panel-rp-node-editor__section">
      <TextField
        label="Prompt"
        value={promptBody}
        placeholder="What should the AI think about? Multi-line OK."
        onChange={setPromptBody}
        textarea
        rows={5}
      />
      <VariableInput
        label="into"
        value={intoVar}
        placeholder="$answer"
        onChange={setInto}
        optional
      />
      <TextField
        label="Model"
        value={model}
        placeholder="default"
        onChange={setModel}
        optional
      />
      <Field label="Output format" help="How to coerce the model's response.">
        <select
          value={outputType}
          onChange={(e) => setOutputType(e.target.value)}
          style={{
            width: "100%",
            padding: "6px 8px",
            fontSize: "var(--robinpath-font-size-sm)",
            background: "var(--robinpath-bg-input)",
            color: "var(--robinpath-text-main)",
            border: "1px solid var(--robinpath-bg-active)",
            borderRadius: "var(--robinpath-radius-sm)",
          }}
        >
          <option value="">text (default)</option>
          <option value="json">json</option>
          <option value="number">number</option>
          <option value="boolean">boolean</option>
        </select>
      </Field>
      <TextField
        label="Fallback model"
        value={fallback}
        placeholder="fast"
        onChange={setFallback}
        optional
      />
      <Field label="Stream" help="Stream tokens as they arrive. Disabled providers fall back to a single chunk.">
        <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
          <input type="checkbox" checked={stream} onChange={(e) => setStream(e.target.checked)} />
          <span style={{ fontSize: "var(--robinpath-font-size-sm)" }}>
            {stream ? "on" : "off"}
          </span>
        </label>
      </Field>
      <HintLine>
        Leave Model blank to use the `default` alias set in Settings → AI
        Providers. For one-off routing, type an alias name or a literal
        `slug::model` token. Tools, guards, and memory are edited in code
        mode.
      </HintLine>
    </div>
  );
}
