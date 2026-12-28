/**
 * Full IfBlockEditor with accordion-style condition chain.
 *
 * Surfaces:
 *   - Inline-editable `if` condition.
 *   - Inline-editable `elseif` conditions, each with a remove button.
 *   - "+ Add elseif" to push a new branch onto `elseifBranches`.
 *   - Add / remove `else` branch toggle.
 *   - First-statement preview per branch so the chain reads like an
 *     outline rather than opaque counts.
 *
 * Conditions are stored as `{ type: "subexpr", code: "<raw>" }` on
 * mutation — the host's onAstToCode emits raw `subexpr` straight
 * through, then onParseAST re-parses it into a clean binaryExpr / etc.
 * The user sees their typed text on commit, then a normalized version
 * on the next render.
 */
import { useState, useCallback } from "react";
import type { ASTNode } from "../../../types";
import type { ScriptManifest } from "../../../../utils/scriptManifest";
import { formatExpr } from "../../../utils/nodeUtils";
import { ConditionEditor } from "../ConditionEditor";
import { friendlyConditionText } from "../conditionAst";
import { MiniButton, summarizeStatement, type SimpleEditorProps } from "./shared";

/**
 * Accordion-style branch row used for `if` and each `elseif`.
 *
 * Collapsed: a single line showing keyword + condition summary + body
 * count. Click anywhere on the line to expand. With 5+ branches in a
 * chain, this collapses the editor from a wall of text into a glanceable
 * outline — only the branch you're currently editing shows the
 * structured row + operator dropdown.
 */
function ConditionRow({
  headLabel,
  condition,
  conditionText,
  bodyPreview,
  bodyCount,
  ast,
  formManifest,
  formValues,
  expanded,
  onToggle,
  onChange,
  onRemove,
}: {
  headLabel: string;
  condition: any;
  conditionText: string;
  bodyPreview: string;
  bodyCount: number;
  ast?: ASTNode[];
  formManifest?: ScriptManifest;
  formValues?: Record<string, unknown>;
  expanded: boolean;
  onToggle: () => void;
  onChange: (next: { type: "subexpr"; code: string }) => void;
  onRemove?: () => void;
}) {
  void bodyPreview;
  const bodySummary =
    bodyCount === 0
      ? "no actions yet"
      : `${bodyCount} ${bodyCount === 1 ? "action" : "actions"}`;

  const friendlyText = friendlyConditionText(condition, formManifest, conditionText);
  const displayText = friendlyText.trim() || "";

  const keywordKey = headLabel.trim().toLowerCase();
  const keywordColor =
    keywordKey === "if"
      ? "var(--robinpath-accent-blue, #60a5fa)"
      : "var(--robinpath-text-dim, #71717a)";

  return (
    <div
      className={`cond-branch cond-branch--${keywordKey}${expanded ? " cond-branch--expanded" : ""}`}
    >
      <button
        type="button"
        onClick={onToggle}
        className="cond-branch__head"
      >
        <span
          className="cond-branch__caret"
          aria-hidden
          style={{ transform: expanded ? "rotate(90deg)" : "rotate(0)" }}
        >
          ▶
        </span>
        <span
          className="cond-branch__keyword"
          style={{ color: keywordColor }}
        >
          {headLabel}
        </span>
        <span className="cond-branch__summary">
          {displayText || (
            <span className="cond-branch__placeholder">Pick a field…</span>
          )}
        </span>
        <span className="cond-branch__count" title={bodySummary}>
          {bodySummary}
        </span>
        {onRemove && (
          <span
            role="button"
            tabIndex={0}
            onClick={(e) => { e.stopPropagation(); onRemove(); }}
            onKeyDown={(e) => { if (e.key === "Enter") { e.stopPropagation(); onRemove(); } }}
            title="Remove this branch"
            className="cond-branch__remove"
          >
            ✕
          </span>
        )}
      </button>

      {expanded && (
        <div className="cond-branch__body">
          <ConditionEditor
            condition={condition}
            conditionText={conditionText}
            ast={ast}
            formManifest={formManifest}
            formValues={formValues}
            onChange={onChange}
          />
        </div>
      )}
    </div>
  );
}

/**
 * The else branch has no condition — it's the fallback. Renders as a
 * compact non-collapsible row matching the accordion's collapsed
 * style, so the chain reads as a uniform vertical list.
 */
function ElseRow({
  bodyCount,
  bodyPreview,
  onRemove,
}: {
  bodyCount: number;
  bodyPreview: string;
  onRemove: () => void;
}) {
  void bodyPreview;
  const summary =
    bodyCount === 0
      ? "no actions yet"
      : `${bodyCount} ${bodyCount === 1 ? "action" : "actions"}`;
  return (
    <div className="cond-branch cond-branch--else">
      <div className="cond-branch__head" style={{ cursor: "default" }}>
        <span className="cond-branch__caret" aria-hidden style={{ visibility: "hidden" }}>
          ▶
        </span>
        <span
          className="cond-branch__keyword"
          style={{ color: "var(--robinpath-text-dim, #71717a)" }}
        >
          else
        </span>
        <span
          className="cond-branch__summary cond-branch__placeholder"
          title={summary}
        >
          Otherwise…
        </span>
        <span className="cond-branch__count" title={summary}>{summary}</span>
        <span
          role="button"
          tabIndex={0}
          onClick={onRemove}
          onKeyDown={(e) => { if (e.key === "Enter") onRemove(); }}
          title="Remove else branch"
          className="cond-branch__remove"
          style={{ opacity: 0.6 }}
        >
          ✕
        </span>
      </div>
    </div>
  );
}

export function IfBlockSimpleEditor({
  node,
  onCommit,
  ast,
  formManifest,
  formValues,
}: SimpleEditorProps) {
  const n = node as any;

  // Field-name reality: the parser emits `thenBranch / elseifBranches /
  // elseBranch` (verified via rp.getAST round-trip 2026-05-11). Earlier
  // versions of this file assumed `body / elseIfBranches / elseBody` were
  // canonical and wrote to those names — those mutations were silently
  // dropped by the serializer (PatchPlanner walks the parser's field names,
  // not these aliases). All writes below now target the parser's names so
  // toggleElse / addElseif / setElseifCondition actually round-trip.
  const ifCondition = formatExpr(n.condition ?? n.conditionExpr);
  const elseifs = (n.elseifBranches ?? n.elseIfBranches ?? []) as Array<{ condition: any; body: ASTNode[] }>;
  const hasElse = Array.isArray(n.elseBranch ?? n.elseBody);
  const thenBody = (n.thenBranch ?? n.body ?? []) as ASTNode[];
  const elseBody = (n.elseBranch ?? n.elseBody ?? []) as ASTNode[];

  const setIfCondition = useCallback(
    (next: { type: "subexpr"; code: string }) => {
      n.condition = next;
      delete n.conditionExpr; // legacy alias — keep one source of truth
      onCommit();
    },
    [n, onCommit]
  );

  const setElseifCondition = useCallback(
    (idx: number, next: { type: "subexpr"; code: string }) => {
      const arr = n.elseifBranches ?? n.elseIfBranches;
      if (!Array.isArray(arr) || !arr[idx]) return;
      arr[idx].condition = next;
      onCommit();
    },
    [n, onCommit]
  );

  const [expandedKey, setExpandedKey] = useState<string>("if");
  const toggleBranch = useCallback(
    (key: string) => setExpandedKey((prev) => (prev === key ? "" : key)),
    []
  );

  const addElseif = useCallback(() => {
    if (!Array.isArray(n.elseifBranches)) {
      n.elseifBranches = Array.isArray(n.elseIfBranches) ? n.elseIfBranches : [];
      delete n.elseIfBranches;
    }
    const newIdx = n.elseifBranches.length;
    n.elseifBranches.push({
      condition: { type: "subexpr", code: "true" },
      body: [],
    });
    setExpandedKey(`elseif:${newIdx}`);
    onCommit();
  }, [n, onCommit]);

  const removeElseif = useCallback(
    (idx: number) => {
      const arr = n.elseifBranches ?? n.elseIfBranches;
      if (!Array.isArray(arr)) return;
      arr.splice(idx, 1);
      onCommit();
    },
    [n, onCommit]
  );

  const toggleElse = useCallback(() => {
    if (Array.isArray(n.elseBranch) || Array.isArray(n.elseBody)) {
      delete n.elseBranch;
      delete n.elseBody;
    } else {
      n.elseBranch = [{ type: "command", name: "log", args: [] }];
      setExpandedKey("else");
    }
    onCommit();
  }, [n, onCommit]);

  return (
    <div className="panel-rp-node-editor__section">
      <div className="panel-rp-node-editor__label">
        When this runs
      </div>
      <div className="cond-chain">
        <ConditionRow
          headLabel="if"
          condition={n.condition ?? n.conditionExpr}
          conditionText={ifCondition}
          bodyCount={thenBody.length}
          bodyPreview={summarizeStatement(thenBody[0])}
          ast={ast}
          formManifest={formManifest}
          formValues={formValues}
          expanded={expandedKey === "if"}
          onToggle={() => toggleBranch("if")}
          onChange={setIfCondition}
        />

        {elseifs.map((branch, i) => {
          const key = `elseif:${i}`;
          return (
            <ConditionRow
              key={i}
              headLabel="elseif"
              condition={branch.condition}
              conditionText={formatExpr(branch.condition)}
              bodyCount={(branch.body ?? []).length}
              bodyPreview={summarizeStatement((branch.body ?? [])[0])}
              ast={ast}
              formManifest={formManifest}
              formValues={formValues}
              expanded={expandedKey === key}
              onToggle={() => toggleBranch(key)}
              onChange={(next) => setElseifCondition(i, next)}
              onRemove={() => removeElseif(i)}
            />
          );
        })}

        {hasElse && (
          <ElseRow
            bodyCount={elseBody.length}
            bodyPreview={summarizeStatement(elseBody[0])}
            onRemove={toggleElse}
          />
        )}

        <div className="cond-chain__footer">
          <MiniButton label="+ elseif" onClick={addElseif} title="Add an elseif branch" />
          {!hasElse && (
            <MiniButton label="+ else" onClick={toggleElse} title="Add a fallback else branch" />
          )}
        </div>
      </div>
    </div>
  );
}
