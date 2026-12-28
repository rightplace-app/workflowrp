import React, { useState } from "react";
import { useAtom, useSetAtom } from "jotai";
import type { ASTNode } from "../../types";
import { placementAtom, onSettingChangeAtom } from "../../atoms";
import { NodeEditorHeader } from "./components/NodeEditorHeader";
import { InfoAccordion } from "./components/InfoAccordion";
import { AssignmentNodeForm } from "../assignmentNode/AssignmentNodeForm";
import { useNodeEditorActions } from "./hooks/useNodeEditorActions";
import {
  applyAssignmentFormDataToCommandNode,
  updateAssignmentNodeFromFormData,
} from "../../utils/astUpdaters";
import { VscSymbolVariable } from "react-icons/vsc";

/**
 * Format a single bundled set/assign row's title — `[var] = [value]`.
 * Mirrors the canvas `formatSetRow` so the accordion header reads the
 * same as the row in the SET MULTIPLE node card.
 */
function summarize(n: ASTNode): string {
  const a = n as any;
  let target = "?";
  let value = "—";
  if (a.type === "command" && (a.name === "set" || a.name === "assign")) {
    const args = a.args || [];
    target = args[0]?.name ? `$${args[0].name}` : "?";
    const v = args[1];
    if (v?.type === "lastValue") value = "$";
    else if (v?.type === "string") value = `"${String(v.value ?? "")}"`;
    else if (v?.type === "number" || v?.type === "literal") value = String(v.value ?? "");
    else if (v?.type === "var") value = `$${v.name ?? ""}`;
    else if (v?.type === "subexpr") value = `$(${v.code ?? ""})`;
    else if (v) value = String(v.value ?? v.type ?? "");
  } else {
    target = a.targetName ? `$${a.targetName}` : (a.variable ? `$${a.variable}` : "?");
    if (a.isLastValue) value = "$";
    else if (a.literalValue !== undefined) {
      value = typeof a.literalValue === "string" ? `"${a.literalValue}"` : String(a.literalValue);
    } else if (a.value) {
      const v = a.value;
      if (v.type === "string") value = `"${String(v.value ?? "")}"`;
      else if (v.type === "number" || v.type === "literal") value = String(v.value ?? "");
      else if (v.type === "var") value = `$${v.name ?? ""}`;
      else if (v.type === "subexpr") value = `$(${v.code ?? ""})`;
      else value = String(v.value ?? v.type ?? "");
    } else if (a.command) {
      const cmd = a.command;
      if (cmd.type === "command" && cmd.name === "_subexpr" && cmd.args?.[0]?.code) value = `$(${cmd.args[0].code})`;
      else if (cmd.type === "command" && cmd.name === "_var" && cmd.args?.[0]?.name) value = `$${cmd.args[0].name}`;
      else value = `$(${cmd.name ?? "?"})`;
    }
  }
  if (value.length > 40) value = value.slice(0, 39) + "…";
  return `${target} = ${value}`;
}

interface SetMultipleEditorProps {
  bundle: { children: ASTNode[]; childKeys: string[] };
  bundleKey: string | null;
  script: string | undefined;
  ast: ASTNode[] | undefined;
  fullAst: ASTNode[] | undefined;
  astPrefix?: string;
  onChange?: (script: string, ast: ASTNode[]) => void;
  onClose: () => void;
  availableNodeEditorPosition?: Array<"left" | "bottom" | "right" | "floating" | "mini">;
}

/**
 * Editor for the synthetic SET MULTIPLE bundle. Single Configure tab, no
 * Info tab — each bundled assignment renders inside an accordion (same
 * chrome as Info sections) with the standard AssignmentNodeForm. Saving
 * a row mutates that row's AST node in place and pushes the full AST
 * back through the host's `onAstToCode` pipeline so the script
 * round-trips correctly.
 */
export function SetMultipleEditor({
  bundle,
  script,
  ast,
  fullAst,
  astPrefix = "root",
  onChange,
  onClose,
  availableNodeEditorPosition,
}: SetMultipleEditorProps) {
  const [placement] = useAtom(placementAtom);
  const onSettingChange = useSetAtom(onSettingChangeAtom);
  const [editorError, setEditorError] = useState<string | null>(null);
  const { updateCodeAndNotify } = useNodeEditorActions(script, onChange, setEditorError);

  const titleOverride = `Set Multiple (${bundle.children.length})`;

  return (
    <div
      className={`panel-rp-node-editor placement-${placement}`}
      style={{ height: "100%", width: "100%" }}
    >
      <NodeEditorHeader
        selectedNode={null}
        nodeKey={null}
        metadata={null}
        placement={placement}
        onPlacementChange={onSettingChange}
        onClose={onClose}
        titleOverride={titleOverride}
        availableNodeEditorPosition={availableNodeEditorPosition}
        showPlacementControls={false}
      />

      <div className="panel-rp-node-editor__tabs">
        <button className="panel-rp-node-editor__tab active" type="button">
          Configure
        </button>
      </div>

      {editorError && (
        <div className="panel-rp-node-editor__error" style={{ margin: '0 1.25rem 1rem' }}>
          {editorError}
        </div>
      )}

      <div className="panel-rp-node-editor__content">
        <div className="panel-rp-node-editor__section">
          {bundle.children.map((child, i) => {
            const childKey = bundle.childKeys[i];
            const isAssignCommand =
              child.type === "command" && (child.name === "set" || child.name === "assign");
            return (
              <InfoAccordion
                key={childKey}
                id={childKey}
                label={summarize(child)}
                icon={VscSymbolVariable}
                defaultOpen={i === 0}
              >
                <AssignmentNodeForm
                  node={child}
                  ast={ast}
                  onChange={async (data) => {
                    if (!onChange || !script || !ast) return;
                    if (isAssignCommand) {
                      applyAssignmentFormDataToCommandNode(child, data);
                      await updateCodeAndNotify(fullAst || ast);
                      return;
                    }
                    const updatedAST = updateAssignmentNodeFromFormData(
                      ast,
                      childKey,
                      data,
                      astPrefix
                    );
                    await updateCodeAndNotify(updatedAST);
                  }}
                />
              </InfoAccordion>
            );
          })}
        </div>
      </div>
    </div>
  );
}
