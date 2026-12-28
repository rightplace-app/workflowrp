/**
 * AST mutation helpers used by per-kind NodeEditor forms.
 *
 * Save path: form change -> one of these helpers -> updatedAst ->
 * `useNodeEditorActions.updateCodeAndNotify` (../components/NodeEditor/hooks)
 * -> `onAstToCode(script, updatedAst)` on the host. The host's PatchPlanner +
 * PatchApplier diff the mutated tree against the original source and produce
 * the new script text, so the mutations here DO round-trip when the host
 * wires `onAstToCode`. (Legacy hosts that only provide `onFormatScript` log a
 * warning and lose the mutation — that fallback is intentional.)
 *
 * Some helpers below still write pre-drift schema fields (`targetName`,
 * `literalValue`, `literalValueType`); the editor refactor is unifying these
 * onto the parser's current `variable` / `value` shape via the new
 * `NodeEditor/primitives/` layer. Don't add new schema variants here; thread
 * them through the primitives' TypedValueInput contract instead.
 */

import type { ASTNode, ArgValue } from "../types";
import { cleanTemplateString } from "./nodeUtils";

/**
 * Whether the whole text is one list or object of plain values, variables and
 * `$( )`. `[INFO] done [ok]` is not, and `[완료]` would be read as an empty list.
 */
function isListOrObject(text: string): boolean {
  let rest = text
    .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/gs, '"')
    .replace(/\$\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)/g, "0")
    .replace(/\$\w+(?:\.\w+|\[(?:\d+|"|\$\w+)\])*/g, "0")
    .replace(/\b(?:true|false|null)\b|-?\b\d+(?:\.\d+)?\b/g, "0");
  for (let before = ""; before !== rest; ) {
    before = rest;
    rest = rest
      .replace(/\[\s*(?:["0]\s*,\s*)*(?:["0]\s*)?\]/g, "0")
      .replace(/\{\s*(?:(?:"|[A-Za-z_]\w*)\s*:\s*["0]\s*,\s*)*(?:(?:"|[A-Za-z_]\w*)\s*:\s*["0]\s*)?\}/g, "0");
  }
  return rest === "0";
}

/**
 * Converts form values to AST argument nodes
 */
/**
 * The value of a new step's field. The form gives a parameter without a widget
 * of its own as text; a number typed for one that takes numbers is a number,
 * and `""` is an empty text. Text in brackets is a list or an object only when
 * it is one from end to end. `false` for one that takes anything is not a text:
 * an `if` takes the text "false" as true.
 */
export function newArg(param: { dataType?: string; formInputType?: string }, value: unknown, type?: string): ArgValue | null {
  const typed = typeof value === "string" ? value.trim() : "";
  if (typed === '""') return { type: "string", value: "" };
  // Spaces around a variable or `$( )` are not meant; in a text (` $5 off`) they may be.
  if (/^\$(\S*|\(.*\))$/s.test(typed)) value = typed;
  const text = !type || type === "string";
  if (text && param.dataType === "any" && !param.formInputType && /^(true|false|null)$/.test(typed)) return { type: "literal", value: JSON.parse(typed) };
  const takesText = ["any", "string"].includes(param.dataType ?? "") && param.formInputType !== "json";
  if (text && takesText && /^(\[.*\]|\{.*\})$/s.test(typed) && !isListOrObject(typed)) return { type: "string", value };
  const takesNumbers = !param.formInputType && ["number", "int", "any"].includes(param.dataType ?? "");
  const isNumber = text && takesNumbers && typeof value === "string" && /^\s*-?\d+(\.\d+)?\s*$/.test(value);
  return formValueToArg(value, isNumber ? "number" : type || param.formInputType || "string");
}

export function formValueToArg(value: unknown, formInputType: string, _originalArg?: unknown): ArgValue | null {
  console.log('[formValueToArg] input:', { value, formInputType, _originalArg });
  if (value === null || value === undefined) return null;

  let actualValue = value;
  let actualType = formInputType;

  if (typeof value === "object" && value !== null && "type" in value && "value" in value) {
    const typedValue = value as { type: string; value: unknown };
    actualType = typedValue.type;
    actualValue = typedValue.value;
    console.log('[formValueToArg] extracted from object:', { actualType, actualValue });
  }

  if (actualType === "lastValue") return { type: "lastValue" };

  if (typeof actualValue === "string") {
    if (actualValue.startsWith("$")) {
      if (actualValue === "$") return { type: "lastValue" };
      if (actualValue.startsWith("$(") && actualValue.endsWith(")")) {
        return { type: "subexpr", code: actualValue.substring(2, actualValue.length - 1) };
      }
      return { type: "var", name: actualValue.substring(1) };
    }
    const trimmed = actualValue.trim();
    if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
      return { type: "object", code: trimmed.slice(1, -1) };
    }
    if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
      return { type: "array", code: trimmed.slice(1, -1) };
    }
  }

  switch (actualType) {
    case "number": return { type: "number", value: Number(actualValue) };
    case "checkbox": return { type: "literal", value: Boolean(actualValue) };
    case "object": return { type: "object", code: String(actualValue) };
    case "array": return { type: "array", code: String(actualValue) };
    case "subexpr": return { type: "subexpr", code: String(actualValue) };
    case "var": return { type: "var", name: String(actualValue) };
    default: return { type: "string", value: cleanTemplateString(String(actualValue)) };
  }
}

interface FunctionMetadataParam {
  name: string;
  children?: { formInputType: string };
  formInputType?: string;
}

interface FunctionMetadata {
  parameters?: FunctionMetadataParam[];
}

/**
 * Updates a command node with form data based on function metadata
 */
export function updateNodeFromFormData(
  ast: ASTNode[],
  nodeKey: string,
  _node: ASTNode,
  formData: Record<string, unknown>,
  functionMetadata: FunctionMetadata | null,
  astPrefix: string = "root"
): ASTNode[] {
  const updatedAST = JSON.parse(JSON.stringify(ast));
  let normalizedKey = nodeKey;

  if (nodeKey.startsWith("func-")) {
    const parts = nodeKey.split("-");
    if (parts.length >= 3) normalizedKey = `root-${parts.slice(2).join("-")}`;
  }

  const updateNode = (nodes: ASTNode[], key: string, parentKey: string = astPrefix): boolean => {
    for (let i = 0; i < nodes.length; i++) {
      const currentKey = `${parentKey}-${i}`;
      if (currentKey === key) {
        if ((nodes[i].type === "command" || nodes[i].type === "commandCall") && functionMetadata?.parameters) {
          const cmdNode = nodes[i];
          const collectedArgs: { arg: ArgValue | null; param: any }[] = [];
          functionMetadata.parameters.forEach((param) => {
            const formValue = formData[param.name];
            if (param.children) {
              if (Array.isArray(formValue)) {
                formValue.forEach((val: unknown) => {
                  const arg = formValueToArg(val, param.children!.formInputType);
                  if (arg) collectedArgs.push({ arg, param });
                });
              }
            } else {
              const arg = formValueToArg(formValue, (formData[`${param.name}_type`] as string) || param.formInputType || "");
              collectedArgs.push({ arg, param });
            }
          });

          // Trim trailing empty optional args (don't emit "" for unfilled optional params)
          while (collectedArgs.length > 0) {
            const last = collectedArgs[collectedArgs.length - 1];
            const isEmpty = !last.arg ||
              (last.arg.type === 'string' && (last.arg as any).value === '') ||
              (last.arg.type === 'literal' && (last.arg as any).value === '') ||
              (last.arg.type === 'number' && (last.arg as any).value === '');
            const isOptional = last.param.required === false;
            if (isEmpty && isOptional) {
              collectedArgs.pop();
            } else {
              break;
            }
          }

          cmdNode.args = collectedArgs.filter(c => c.arg !== null).map(c => c.arg!) as ArgValue[];
        }
        return true;
      }
      const currentNode = nodes[i];
      if (currentNode.type === "define" && currentNode.body) {
        if (updateNode(currentNode.body, key, currentKey)) return true;
      }
      if (currentNode.type === "forLoop" && currentNode.body) {
        if (updateNode(currentNode.body, key, currentKey)) return true;
      }
      if ((currentNode.type === "do" || currentNode.type === "node") && currentNode.body) {
        if (updateNode(currentNode.body, key, currentKey)) return true;
      }
      if (currentNode.type === "onBlock" && currentNode.body) {
        if (updateNode(currentNode.body, key, currentKey)) return true;
      }
      if (currentNode.type === "ifBlock") {
        if (currentNode.thenBranch && updateNode(currentNode.thenBranch, key, `${currentKey}-then`)) return true;
        if (currentNode.elseBranch && updateNode(currentNode.elseBranch, key, `${currentKey}-else`)) return true;
        if (currentNode.elseifBranches) {
          for (let j = 0; j < currentNode.elseifBranches.length; j++) {
            if (updateNode(currentNode.elseifBranches[j].body, key, `${currentKey}-elseif-${j}`)) return true;
          }
        }
      }
    }
    return false;
  };

  updateNode(updatedAST, normalizedKey);
  return updatedAST;
}

/**
 * Updates an assignment node with form data
 */
export function updateAssignmentNodeFromFormData(
  ast: ASTNode[],
  nodeKey: string,
  formData: Record<string, unknown>,
  astPrefix: string = "root"
): ASTNode[] {
  const updatedAST = JSON.parse(JSON.stringify(ast));

  const updateNode = (nodes: ASTNode[], key: string, parentKey: string = astPrefix): boolean => {
    for (let i = 0; i < nodes.length; i++) {
      const currentKey = `${parentKey}-${i}`;
      if (currentKey === key) {
        const assignmentNode = nodes[i];
        if (assignmentNode.type === "assignment") {
          if (formData.targetName !== undefined) assignmentNode.targetName = formData.targetName as string;
          if (formData.isLastValue === undefined) return true; // only the name changed
          assignmentNode.isLastValue = !!formData.isLastValue;
          delete assignmentNode.command;
          delete assignmentNode.literalValue;
          delete assignmentNode.literalValueType;
          if (formData.literalValue !== undefined) {
            assignmentNode.literalValue = formData.literalValue;
            assignmentNode.literalValueType = formData.literalValueType as string;
          } else if (formData.commandResult !== undefined) {
            assignmentNode.command = { type: "command", name: "_subexpr", args: [{ type: "subexpr", code: String(formData.commandResult || "") }] };
          } else if (formData.variableName) {
            assignmentNode.command = { type: "command", name: "_var", args: [{ type: "var", name: String(formData.variableName) }] };
          }
        }
        return true;
      }
      const currentNode = nodes[i];
      if (currentNode.type === "define" && currentNode.body) {
        if (updateNode(currentNode.body, key, currentKey)) return true;
      }
      if (currentNode.type === "forLoop" && currentNode.body) {
        if (updateNode(currentNode.body, key, currentKey)) return true;
      }
      if ((currentNode.type === "do" || currentNode.type === "node") && currentNode.body) {
        if (updateNode(currentNode.body, key, currentKey)) return true;
      }
      if (currentNode.type === "onBlock" && currentNode.body) {
        if (updateNode(currentNode.body, key, currentKey)) return true;
      }
      if (currentNode.type === "ifBlock") {
        if (currentNode.thenBranch && updateNode(currentNode.thenBranch, key, `${currentKey}-then`)) return true;
        if (currentNode.elseBranch && updateNode(currentNode.elseBranch, key, `${currentKey}-else`)) return true;
        if (currentNode.elseifBranches) {
          for (let j = 0; j < currentNode.elseifBranches.length; j++) {
            if (updateNode(currentNode.elseifBranches[j].body, key, `${currentKey}-elseif-${j}`)) return true;
          }
        }
      }
    }
    return false;
  };

  updateNode(updatedAST, nodeKey);
  return updatedAST;
}

/**
 * Mutate an assign/set command node's args from form data in place.
 * Used when the caller already holds a live reference to the node
 * (so mutations propagate to the canonical full AST without cloning
 * or path-walking).
 */
export function applyAssignmentFormDataToCommandNode(
  cmdNode: ASTNode,
  formData: Record<string, unknown>
): void {
  if (cmdNode.type !== "command" || (cmdNode.name !== "assign" && cmdNode.name !== "set")) return;
  const newArgs: ArgValue[] = [];
  if (formData.targetName !== undefined) {
    newArgs.push({
      type: "var",
      name: String(formData.targetName),
      path: (formData.targetPath || []) as Array<{ type: string; name?: string; index?: number }>,
    });
  } else if (cmdNode.args && cmdNode.args.length > 0) {
    newArgs.push(cmdNode.args[0]);
  }

  if (formData.assignmentType === "lastValue") {
    newArgs.push({ type: "lastValue" });
  } else if (formData.assignmentType === "literal" && formData.literalValue !== undefined) {
    newArgs.push({ type: "literal", value: formData.literalValue });
  } else if (formData.assignmentType === "commandResult" && formData.commandResult) {
    newArgs.push({ type: "subexpr", code: String(formData.commandResult) });
  } else if (formData.assignmentType === "variable" && formData.variableName) {
    newArgs.push({ type: "var", name: String(formData.variableName) });
  } else if (cmdNode.args && cmdNode.args.length > 1) {
    newArgs.push(cmdNode.args[1]);
  }

  cmdNode.args = newArgs;
}

/**
 * Updates an assign/set command node with form data
 */
export function updateAssignCommandFromFormData(
  ast: ASTNode[],
  nodeKey: string,
  formData: Record<string, unknown>,
  astPrefix: string = "root"
): ASTNode[] {
  const updatedAST = JSON.parse(JSON.stringify(ast));

  const updateNode = (nodes: ASTNode[], key: string, parentKey: string = astPrefix): boolean => {
    for (let i = 0; i < nodes.length; i++) {
      const currentKey = `${parentKey}-${i}`;
      if (currentKey === key) {
        const cmdNode = nodes[i];
        if (cmdNode.type === "command" && (cmdNode.name === "assign" || cmdNode.name === "set")) {
          const newArgs: ArgValue[] = [];
          if (formData.targetName !== undefined) {
            newArgs.push({ type: "var", name: String(formData.targetName), path: (formData.targetPath || []) as Array<{ type: string; name?: string; index?: number }> });
          } else if (cmdNode.args && cmdNode.args.length > 0) {
            newArgs.push(cmdNode.args[0]);
          }

          if (formData.assignmentType === "lastValue") {
            newArgs.push({ type: "lastValue" });
          } else if (formData.assignmentType === "literal" && formData.literalValue !== undefined) {
            newArgs.push({ type: "literal", value: formData.literalValue });
          } else if (formData.assignmentType === "commandResult" && formData.commandResult) {
            newArgs.push({ type: "subexpr", code: String(formData.commandResult) });
          } else if (formData.assignmentType === "variable" && formData.variableName) {
            newArgs.push({ type: "var", name: String(formData.variableName) });
          } else if (cmdNode.args && cmdNode.args.length > 1) {
            newArgs.push(cmdNode.args[1]);
          }
          cmdNode.args = newArgs;
        }
        return true;
      }
      const currentNode = nodes[i];
      if (currentNode.type === "define" && currentNode.body) {
        if (updateNode(currentNode.body, key, currentKey)) return true;
      }
      if (currentNode.type === "forLoop" && currentNode.body) {
        if (updateNode(currentNode.body, key, currentKey)) return true;
      }
      if ((currentNode.type === "do" || currentNode.type === "node") && currentNode.body) {
        if (updateNode(currentNode.body, key, currentKey)) return true;
      }
      if (currentNode.type === "onBlock" && currentNode.body) {
        if (updateNode(currentNode.body, key, currentKey)) return true;
      }
      if (currentNode.type === "ifBlock") {
        if (currentNode.thenBranch && updateNode(currentNode.thenBranch, key, `${currentKey}-then`)) return true;
        if (currentNode.elseBranch && updateNode(currentNode.elseBranch, key, `${currentKey}-else`)) return true;
        if (currentNode.elseifBranches) {
          for (let j = 0; j < currentNode.elseifBranches.length; j++) {
            if (updateNode(currentNode.elseifBranches[j].body, key, `${currentKey}-elseif-${j}`)) return true;
          }
        }
      }
    }
    return false;
  };

  updateNode(updatedAST, nodeKey);
  return updatedAST;
}

/**
 * Updates a forLoop node with form data
 */
export function updateForLoopNodeFromFormData(
  ast: ASTNode[],
  nodeKey: string,
  formData: Record<string, unknown>,
  astPrefix: string = "root"
): ASTNode[] {
  const updatedAST = JSON.parse(JSON.stringify(ast));

  const updateNode = (nodes: ASTNode[], key: string, parentKey: string = astPrefix): boolean => {
    for (let i = 0; i < nodes.length; i++) {
      const currentKey = `${parentKey}-${i}`;
      if (currentKey === key) {
        const forLoopNode = nodes[i];
        if (forLoopNode.type === "forLoop") {
          if (formData.varName !== undefined) forLoopNode.varName = formData.varName as string;

          // Parse a free-form range input back into an Expression. Plain
          // numbers become NumberExpression, `$foo` becomes VarExpression,
          // anything else is treated as a literal so the user's text
          // round-trips intact.
          const stringToExpr = (raw: unknown): any | undefined => {
            if (raw == null) return undefined;
            const s = String(raw).trim();
            if (s === "") return undefined;
            if (/^-?\d+(\.\d+)?$/.test(s)) return { type: "number", value: Number(s) };
            if (s.startsWith("$")) return { type: "var", name: s.slice(1) };
            return { type: "literal", value: s };
          };

          // Pick the loop shape — explicit `loopType` wins, otherwise
          // infer from which fields the form sent. Each branch wipes
          // the OTHER shape's fields so an array→range switch (or
          // vice-versa) doesn't leave dangling iterable/from/to/step.
          const loopType = (formData.loopType as string | undefined)
            ?? (formData.elements !== undefined ? "array"
              : (formData.iterableVar !== undefined ? "variable"
                : (formData.rangeFrom !== undefined || formData.rangeTo !== undefined ? "range"
                  : undefined)));

          if (loopType === "array") {
            const elements = (formData.elements ?? []) as Array<{ type: string; value: unknown }>;
            const arrayLiteral = {
              type: "arrayLiteral",
              elements: elements.map((el) => ({ type: el.type, value: el.value })),
            };
            forLoopNode.iterable = arrayLiteral;
            forLoopNode.iterableExpr = arrayLiteral;
            delete (forLoopNode as any).from;
            delete (forLoopNode as any).to;
            delete (forLoopNode as any).step;
          } else if (loopType === "variable") {
            const name = String(formData.iterableVar ?? "").replace(/^\$/, "");
            const varExpr = { type: "var", name };
            forLoopNode.iterable = varExpr;
            forLoopNode.iterableExpr = varExpr;
            delete (forLoopNode as any).from;
            delete (forLoopNode as any).to;
            delete (forLoopNode as any).step;
          } else if (loopType === "range") {
            delete (forLoopNode as any).iterable;
            delete (forLoopNode as any).iterableExpr;
            const fromExpr = stringToExpr(formData.rangeFrom);
            const toExpr = stringToExpr(formData.rangeTo);
            const stepExpr = stringToExpr(formData.rangeStep);
            if (fromExpr) (forLoopNode as any).from = fromExpr; else delete (forLoopNode as any).from;
            if (toExpr) (forLoopNode as any).to = toExpr; else delete (forLoopNode as any).to;
            if (stepExpr) (forLoopNode as any).step = stepExpr; else delete (forLoopNode as any).step;
          }
        }
        return true;
      }
      const currentNode = nodes[i];
      if (currentNode.type === "define" && currentNode.body) {
        if (updateNode(currentNode.body, key, currentKey)) return true;
      }
      if (currentNode.type === "forLoop" && currentNode.body) {
        if (updateNode(currentNode.body, key, currentKey)) return true;
      }
      if ((currentNode.type === "do" || currentNode.type === "node") && currentNode.body) {
        if (updateNode(currentNode.body, key, currentKey)) return true;
      }
      if (currentNode.type === "onBlock" && currentNode.body) {
        if (updateNode(currentNode.body, key, currentKey)) return true;
      }
      if (currentNode.type === "ifBlock") {
        if (currentNode.thenBranch && updateNode(currentNode.thenBranch, key, `${currentKey}-then`)) return true;
        if (currentNode.elseBranch && updateNode(currentNode.elseBranch, key, `${currentKey}-else`)) return true;
        if (currentNode.elseifBranches) {
          for (let j = 0; j < currentNode.elseifBranches.length; j++) {
            if (updateNode(currentNode.elseifBranches[j].body, key, `${currentKey}-elseif-${j}`)) return true;
          }
        }
      }
    }
    return false;
  };

  updateNode(updatedAST, nodeKey);
  return updatedAST;
}

/**
 * Updates the rawText of a prompt_block node found by its hierarchical key.
 */
export function updatePromptBlockText(
  ast: ASTNode[],
  nodeKey: string,
  rawText: string,
  astPrefix: string = "root"
): ASTNode[] {
  const updatedAST = JSON.parse(JSON.stringify(ast));

  const walk = (nodes: ASTNode[], key: string, parentKey: string = astPrefix): boolean => {
    for (let i = 0; i < nodes.length; i++) {
      const currentKey = `${parentKey}-${i}`;
      if (currentKey === key) {
        nodes[i].rawText = rawText;
        return true;
      }
      const currentNode = nodes[i];
      if (currentNode.type === "define" && currentNode.body) {
        if (walk(currentNode.body, key, currentKey)) return true;
      }
      if (currentNode.type === "forLoop" && currentNode.body) {
        if (walk(currentNode.body, key, currentKey)) return true;
      }
      if ((currentNode.type === "do" || currentNode.type === "node") && currentNode.body) {
        if (walk(currentNode.body, key, currentKey)) return true;
      }
      if (currentNode.type === "onBlock" && currentNode.body) {
        if (walk(currentNode.body, key, currentKey)) return true;
      }
      if (currentNode.type === "ifBlock") {
        if (currentNode.thenBranch && walk(currentNode.thenBranch, key, `${currentKey}-then`)) return true;
        if (currentNode.elseBranch && walk(currentNode.elseBranch, key, `${currentKey}-else`)) return true;
        if (currentNode.elseifBranches) {
          for (let j = 0; j < currentNode.elseifBranches.length; j++) {
            if (walk(currentNode.elseifBranches[j].body, key, `${currentKey}-elseif-${j}`)) return true;
          }
        }
      }
    }
    return false;
  };

  walk(updatedAST, nodeKey);
  return updatedAST;
}

/**
 * Updates label and icon for a node block
 */
export function updateNodeBlockFromFormData(
  ast: ASTNode[],
  nodeKey: string,
  formData: { label?: string; icon?: string },
  astPrefix: string = "root"
): ASTNode[] {
  const updatedAST = JSON.parse(JSON.stringify(ast));

  const updateNode = (nodes: ASTNode[], key: string, parentKey: string = astPrefix): boolean => {
    for (let i = 0; i < nodes.length; i++) {
      const currentKey = `${parentKey}-${i}`;
      if (currentKey === key) {
        const nodeBlock = nodes[i];
        if (nodeBlock.type === "node") {
          if (formData.label !== undefined) {
            nodeBlock.label = formData.label || undefined;
          }
          if (formData.icon !== undefined) {
            nodeBlock.icon = formData.icon || undefined;
          }
        }
        return true;
      }
      const currentNode = nodes[i];
      if (currentNode.type === "define" && currentNode.body) {
        if (updateNode(currentNode.body, key, currentKey)) return true;
      }
      if (currentNode.type === "forLoop" && currentNode.body) {
        if (updateNode(currentNode.body, key, currentKey)) return true;
      }
      if ((currentNode.type === "do" || currentNode.type === "node") && currentNode.body) {
        if (updateNode(currentNode.body, key, currentKey)) return true;
      }
      if (currentNode.type === "onBlock" && currentNode.body) {
        if (updateNode(currentNode.body, key, currentKey)) return true;
      }
      if (currentNode.type === "ifBlock") {
        if (currentNode.thenBranch) { if (updateNode(currentNode.thenBranch, key, `${currentKey}-then`)) return true; }
        if (currentNode.elseifBranches) {
          for (let j = 0; j < currentNode.elseifBranches.length; j++) {
            const branch = currentNode.elseifBranches[j];
            if (branch && branch.body) { if (updateNode(branch.body, key, `${currentKey}-elseif-${j}`)) return true; }
          }
        }
        if (currentNode.elseBranch) { if (updateNode(currentNode.elseBranch, key, `${currentKey}-else`)) return true; }
      }
      if (currentNode.type === "together" && currentNode.blocks) {
        for (let j = 0; j < currentNode.blocks.length; j++) {
          const doBlock = currentNode.blocks[j];
          if (doBlock && doBlock.body) { if (updateNode(doBlock.body, key, `${currentKey}-do-${j}`)) return true; }
        }
      }
    }
    return false;
  };

  updateNode(updatedAST, nodeKey);
  return updatedAST;
}

