/**
 * Pure source-string operations: delete + reorder.
 *
 * Both operations work on the SCRIPT STRING (not the AST). The script
 * is the source of truth (see `docs/adr/0001-script-as-source-of-truth.md`);
 * the AST is a derived view. Mutating the script and letting the AST
 * re-derive is more robust than mutating the AST and printing — it
 * preserves whitespace, comments, and trailing decorators byte-for-byte
 * outside the affected range.
 *
 * Day 8 extracted these from `useNodeDeletion.ts` and `useNodeDrag.ts`
 * to make them independently testable and reusable.
 *
 * Public API:
 *   - rangeForNode(node, script)      — compute the inclusive line range a node occupies
 *   - deleteRangesFromScript(script, ranges) — splice ranges out of a script
 *   - reorderInScript(...)            — move a line range to a new insertion point
 *
 * All functions are pure: no React, no Jotai, no side effects.
 */

import type { ASTNode } from "../types";

export interface LineRange {
  startRow: number;
  endRow: number;
}

/**
 * Hierarchical and flat block openers/closers. The parser emits some
 * blocks as hierarchical AST nodes (ifBlock → endif) and others as
 * flat command nodes (command `node` → `endnode`). Both need their
 * closing keyword scanned-for when computing the delete range.
 *
 * `source` controls which AST field to look up against:
 *   - "type": match the AST node's `type` field
 *   - "name": match the AST command's `name` field (for flat blocks)
 */
export const BLOCK_OPENER_KEYWORDS: Record<
  string,
  { source: "type" | "name"; opener: string; closer: string }
> = {
  do:               { source: "type", opener: "do",       closer: "enddo" },
  doBlock:          { source: "type", opener: "do",       closer: "enddo" },
  ifBlock:          { source: "type", opener: "if",       closer: "endif" },
  forLoop:          { source: "type", opener: "for",      closer: "endfor" },
  forBlock:         { source: "type", opener: "for",      closer: "endfor" },
  whileLoop:        { source: "type", opener: "while",    closer: "endwhile" },
  whileBlock:       { source: "type", opener: "while",    closer: "endwhile" },
  together:         { source: "type", opener: "together", closer: "endtogether" },
  togetherBlock:    { source: "type", opener: "together", closer: "endtogether" },
  onBlock:          { source: "type", opener: "on",       closer: "endon" },
  define:           { source: "type", opener: "define",   closer: "enddef" },
  defineFunction:   { source: "type", opener: "define",   closer: "enddef" },
  thinkBlock:       { source: "type", opener: "think",    closer: "endthink" },
  askBlock:         { source: "type", opener: "ask",      closer: "endask" },
  withBlock:        { source: "type", opener: "with",     closer: "endwith" },
  node:             { source: "name", opener: "node",     closer: "endnode" },
};

/**
 * Scan `script` from `startRow + 1` for the closing keyword that pairs
 * with `opener`. Handles nested same-kind blocks via depth counter.
 * Returns row index of the closer, or null if not found.
 */
export function findBlockCloser(
  script: string,
  opener: string,
  closer: string,
  startRow: number
): number | null {
  const lines = script.split("\n");
  let depth = 0;
  const openRe = new RegExp(`^\\s*${opener}(\\s|$)`);
  const closeRe = new RegExp(`^\\s*${closer}(\\s|$)`);
  for (let i = startRow + 1; i < lines.length; i++) {
    const line = lines[i];
    if (openRe.test(line)) {
      depth++;
    } else if (closeRe.test(line)) {
      if (depth === 0) return i;
      depth--;
    }
  }
  return null;
}

/**
 * Compute the inclusive line range to remove for a given AST node.
 * Extends startRow upward over decorators and endRow downward to the
 * matching block-closer for block-style nodes. Returns null when the
 * node has no codePos.
 */
export function rangeForNode(node: ASTNode, script: string): LineRange | null {
  if (!node.codePos) return null;
  let startRow = node.codePos.startRow;
  let endRow = node.codePos.endRow;

  const cmdName =
    (node.type === "command" || node.type === "commandCall")
      ? (node as unknown as { name?: string; command?: string }).command
        ?? (node as unknown as { name?: string }).name
      : undefined;
  const opener =
    BLOCK_OPENER_KEYWORDS[node.type]
    ?? (cmdName ? BLOCK_OPENER_KEYWORDS[cmdName] : undefined);

  if (opener) {
    // Some parser versions emit `codePos.startRow` pointing at the
    // first decorator line, not the opener keyword. Scan downward
    // for the actual opener row before searching for its closer.
    const lines = script.split("\n");
    const openRe = new RegExp(`^\\s*${opener.opener}(\\s|$)`);
    let openerRow = startRow;
    for (let i = startRow; i < lines.length; i++) {
      if (openRe.test(lines[i])) {
        openerRow = i;
        break;
      }
    }
    const closerRow = findBlockCloser(script, opener.opener, opener.closer, openerRow);
    if (closerRow != null && closerRow > endRow) {
      endRow = closerRow;
    }
  }

  // Extend upward over decorators attached above the node.
  const decs = (node as unknown as {
    decorators?: Array<{ codePos?: { startRow?: number } }>;
  }).decorators;
  const hasDecorators = Array.isArray(decs) && decs.length > 0;
  if (Array.isArray(decs)) {
    for (const d of decs) {
      const r = d?.codePos?.startRow;
      if (typeof r === "number" && r < startRow) startRow = r;
    }
  }

  const fullPos = (node as unknown as { fullCodePos?: { startRow?: number } })
    .fullCodePos;
  if (fullPos && typeof fullPos.startRow === "number" && fullPos.startRow < startRow) {
    startRow = fullPos.startRow;
  }

  // Textual fallback: when decorators come back without codePos (some
  // parser versions emit `position: null` for them) and no fullCodePos
  // is set, scan upward for consecutive `@decorator` lines + leading
  // `# comment` lines attached to the node. Allow blank-line gaps
  // between them. Stop at any line that isn't a decorator, comment, or
  // blank — that's where the previous statement ends.
  const lines = script.split("\n");
  let probe = startRow - 1;
  // First, eat any blanks immediately above us (the gap between the
  // node and its decorator/comment header).
  let topCandidate = startRow;
  let sawAttachedContent = hasDecorators;
  while (probe >= 0) {
    const line = lines[probe] ?? "";
    const trimmed = line.trim();
    if (trimmed === "") {
      probe--;
      continue;
    }
    if (/^@\w/.test(trimmed) || /^#/.test(trimmed)) {
      // Decorator or leading comment — claim it. Reset topCandidate
      // to here and keep scanning upward for more.
      topCandidate = probe;
      sawAttachedContent = true;
      probe--;
      continue;
    }
    // Any other content: previous statement boundary. Stop.
    break;
  }
  if (sawAttachedContent && topCandidate < startRow) {
    startRow = topCandidate;
  }

  return { startRow, endRow };
}

/**
 * Splice deletion ranges out of a script. Overlapping ranges (parent
 * and child both selected) are merged so the same line never gets
 * dropped twice. Applied bottom-up so earlier indices don't shift.
 */
export function deleteRangesFromScript(script: string, ranges: LineRange[]): string {
  if (ranges.length === 0) return script;

  const sorted = [...ranges].sort((a, b) => a.startRow - b.startRow);
  const merged: LineRange[] = [];
  for (const r of sorted) {
    const last = merged[merged.length - 1];
    if (last && r.startRow <= last.endRow + 1) {
      last.endRow = Math.max(last.endRow, r.endRow);
    } else {
      merged.push({ ...r });
    }
  }

  const lines = script.split("\n");
  for (let i = merged.length - 1; i >= 0; i--) {
    const range = merged[i];
    lines.splice(range.startRow, range.endRow - range.startRow + 1);
  }
  return lines.join("\n");
}

/**
 * One-shot helper: compute the range and splice. Returns the new
 * script (unchanged if the node has no codePos).
 */
export function deleteNodeFromScript(script: string, node: ASTNode): string {
  const range = rangeForNode(node, script);
  if (!range) return script;
  return deleteRangesFromScript(script, [range]);
}

/**
 * Reorder: move `dragRange` to before/after `targetRange` in `script`.
 *
 * Same-parent ordering is the caller's responsibility — this function
 * trusts that both ranges are siblings (the drag-handlers in
 * `useNodeDrag` enforce this by comparing parent prefixes of nodeKeys
 * before calling here).
 *
 * Returns the rearranged script. If dragRange and targetRange identify
 * the same lines (dragging onto self) the original script is returned.
 */
export function reorderInScript(
  script: string,
  dragRange: LineRange,
  targetRange: LineRange,
  position: "before" | "after"
): string {
  if (dragRange.startRow === targetRange.startRow) return script;

  const lines = script.split("\n");
  const draggedLines = lines.slice(dragRange.startRow, dragRange.endRow + 1);

  // Remove dragged lines from the original position.
  const withoutDragged = [
    ...lines.slice(0, dragRange.startRow),
    ...lines.slice(dragRange.endRow + 1),
  ];

  // Compute insert index in the modified (post-removal) array. If the
  // dragged block was ABOVE the target, every target index shifts up
  // by the number of removed lines.
  const removedAbove = dragRange.startRow < targetRange.startRow;
  let insertAt: number;
  if (position === "before") {
    insertAt = removedAbove
      ? targetRange.startRow - draggedLines.length
      : targetRange.startRow;
  } else {
    insertAt = removedAbove
      ? targetRange.endRow + 1 - draggedLines.length
      : targetRange.endRow + 1;
  }
  insertAt = Math.max(0, Math.min(insertAt, withoutDragged.length));

  return [
    ...withoutDragged.slice(0, insertAt),
    ...draggedLines,
    ...withoutDragged.slice(insertAt),
  ].join("\n");
}
