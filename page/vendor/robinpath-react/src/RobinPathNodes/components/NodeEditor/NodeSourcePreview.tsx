/**
 * NodeSourcePreview — renders the source code slice for a single AST node.
 *
 * Reads `script` + `node.codePos` and emits the corresponding line range
 * as a syntax-uncoloured `<pre>` block. Used in the Configure panel's
 * Debug tab so users can answer "what code does this block contain?"
 * without dropping back to the full code editor.
 *
 * Truncates at 40 lines with a "shown N of M lines" footer to avoid
 * making the panel unusable when previewing huge block bodies. Future
 * work could wire this through Monaco for syntax highlighting; for now
 * monospace `<pre>` is enough to be useful.
 *
 * Day 10 deliverable. See plan/PLAN_DAY_10.md.
 */

import React from "react";
import type { ASTNode } from "../../types";

interface NodeSourcePreviewProps {
  node: ASTNode | null | undefined;
  script: string;
  /** Max number of lines to render before truncating. Default 40. */
  maxLines?: number;
}

const PREVIEW_DEFAULTS = { maxLines: 40 };

export function NodeSourcePreview({
  node,
  script,
  maxLines = PREVIEW_DEFAULTS.maxLines,
}: NodeSourcePreviewProps) {
  if (!node) {
    return (
      <div className="comp-rp-node-source-preview comp-rp-node-source-preview--empty">
        No node selected.
      </div>
    );
  }
  const cp = (node as unknown as { codePos?: { startRow: number; endRow: number } })
    .codePos;
  if (!cp || typeof cp.startRow !== "number" || typeof cp.endRow !== "number") {
    return (
      <div className="comp-rp-node-source-preview comp-rp-node-source-preview--empty">
        This node has no source position (likely synthetic or freshly inserted).
      </div>
    );
  }
  const allLines = script.split("\n");
  const startRow = Math.max(0, cp.startRow);
  const endRow = Math.min(allLines.length - 1, cp.endRow);
  const totalLines = endRow - startRow + 1;
  const sliced = allLines.slice(startRow, endRow + 1);
  const truncated = sliced.length > maxLines;
  const visible = truncated ? sliced.slice(0, maxLines) : sliced;

  return (
    <div className="comp-rp-node-source-preview">
      <div className="comp-rp-node-source-preview__header">
        <span className="comp-rp-node-source-preview__range">
          lines {startRow + 1}–{endRow + 1} ({totalLines} {totalLines === 1 ? "line" : "lines"})
        </span>
      </div>
      <pre className="comp-rp-node-source-preview__code">
        <code>{visible.join("\n")}</code>
      </pre>
      {truncated && (
        <div className="comp-rp-node-source-preview__footer">
          Showing {maxLines} of {totalLines} lines. Open the full source in
          the code editor to see the rest.
        </div>
      )}
    </div>
  );
}
