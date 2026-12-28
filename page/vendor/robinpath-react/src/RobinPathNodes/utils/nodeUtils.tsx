import React from "react";
import {
  VscSymbolMethod,
  VscLayers,
  VscSymbolEvent,
  VscComment,
  VscSymbolField,
  VscTerminal,
  VscSymbolVariable,
} from "react-icons/vsc";
import type { ASTNode } from "../types";

import { GoGitBranch } from "react-icons/go";
import { LuRepeat, LuBrainCircuit } from "react-icons/lu";
import { TbBracketsContain } from "react-icons/tb";
import { BsChatSquareText } from "react-icons/bs";

/**
 * Helper to remove the internal \0TEMPLATE\0 prefix from strings.
 * It also handles cases where the null characters might have been stripped.
 */
export const cleanTemplateString = (val: any): any => {
  if (typeof val !== "string") return val;
  // Remove \0TEMPLATE\0 or just TEMPLATE at the beginning of the string
  return val.replace(/^(\0TEMPLATE\0|TEMPLATE(?=[{\[`]))/, "");
};

export const formatValue = (value: any): string => {
  if (value === null) return "null";
  if (value === undefined) return "undefined";
  if (typeof value === "string") {
    return cleanTemplateString(value);
  }
  if (typeof value === "object") {
    try {
      // Recursively strip TEMPLATE prefix from object values
      const cleanValue = JSON.parse(
        JSON.stringify(value, (key, val) => {
          if (typeof val === "string") {
            return cleanTemplateString(val);
          }
          return val;
        })
      );
      return JSON.stringify(cleanValue, null, 2);
    } catch {
      return String(value);
    }
  }
  return String(value);
};

const formatLiteralValue = (
  value: any,
  valueType?: "string" | "number" | "boolean" | "null" | "object" | "array"
): string => {
  if (valueType === "null" || value === null) {
    return "null";
  }
  if (valueType === "string") {
    return `"${cleanTemplateString(value)}"`;
  }
  if (valueType === "number") {
    return String(value);
  }
  if (valueType === "boolean") {
    return String(value);
  }
  if (valueType === "object" || valueType === "array") {
    try {
      const cleanValue = JSON.parse(
        JSON.stringify(value, (key, val) => {
          if (typeof val === "string") {
            return cleanTemplateString(val);
          }
          return val;
        })
      );
      return JSON.stringify(cleanValue);
    } catch {
      return String(value);
    }
  }
  // Fallback: try to infer type
  if (value === null) return "null";
  if (typeof value === "string") {
    return `"${cleanTemplateString(value)}"`;
  }
  if (typeof value === "object") {
    try {
      const cleanValue = JSON.parse(
        JSON.stringify(value, (key, val) => {
          if (typeof val === "string") {
            return cleanTemplateString(val);
          }
          return val;
        })
      );
      return JSON.stringify(cleanValue);
    } catch {
      return String(value);
    }
  }
  return String(value);
};

/**
 * Render an AST expression node as short RobinPath source text.
 *
 * Handles every `Arg` subclass the PHP parser can emit (see
 * lib/robinpath-php/Types/Ast.php). Legacy type aliases (`binary`,
 * `var`, `arrayLiteral`, …) are accepted so pre-drift scripts still
 * render if they ever come through.
 */
export const formatExpr = (expr: any): string => {
  if (expr == null) return "";
  if (typeof expr === "string") return cleanTemplateString(expr);
  if (typeof expr === "number" || typeof expr === "boolean") return String(expr);
  if (typeof expr !== "object") return String(expr);

  switch (expr.type) {
    case "variable":
    case "var":
      return `$${expr.name ?? ""}`;
    case "string":
      return `"${cleanTemplateString(expr.value ?? "")}"`;
    case "number":
      return String(expr.value ?? "");
    case "boolean":
      return String(expr.value ?? "");
    case "null":
      return "null";
    case "expression":
    case "binaryExpr":
    case "binary": {
      const left = formatExpr(expr.left);
      const right = formatExpr(expr.right);
      return `${left} ${expr.operator ?? ""} ${right}`;
    }
    case "unaryExpression":
    case "unaryExpr":
    case "unary": {
      return `${expr.operator ?? ""}${formatExpr(expr.operand)}`;
    }
    case "functionCall": {
      const rawN: string = expr.name ?? "";
      const cleanN = expr.module && rawN.startsWith(`${expr.module}.`)
        ? rawN.slice(String(expr.module).length + 1)
        : rawN;
      const name = expr.module ? `${expr.module}.${cleanN}` : cleanN;
      const args = Array.isArray(expr.args) ? expr.args : [];
      if (args.length === 0) return String(name ?? "");
      // Preview only: keep short so it fits in a node card.
      const preview = args.slice(0, 3).map(formatExpr).join(", ");
      const suffix = args.length > 3 ? ", …" : "";
      return `${name}(${preview}${suffix})`;
    }
    case "propertyAccess":
      return `${formatExpr(expr.object)}.${expr.property ?? ""}`;
    case "indexAccess":
      return `${formatExpr(expr.object)}[${formatExpr(expr.index)}]`;
    case "subexpression":
    case "subexpr":
      return `(${expr.code ?? formatExpr(expr.expr) ?? ""})`;
    case "namedArg":
      return `${expr.name ?? ""}: ${formatExpr(expr.value)}`;
    case "array":
    case "arrayLiteral": {
      const elements = Array.isArray(expr.elements) ? expr.elements : [];
      if (elements.length === 0) return "[]";
      const preview = elements.slice(0, 4).map(formatExpr).join(", ");
      return `[${preview}${elements.length > 4 ? ", …" : ""}]`;
    }
    case "object": {
      const props = expr.properties;
      if (!props || typeof props !== "object") return "{}";
      const keys = Object.keys(props);
      if (keys.length === 0) return "{}";
      const preview = keys.slice(0, 3).join(", ");
      return `{${preview}${keys.length > 3 ? ", …" : ""}}`;
    }
    case "lastValue":
      return "$";
  }

  // Unknown/legacy shapes: try common field fallbacks before giving up.
  if (expr.value !== undefined) return cleanTemplateString(String(expr.value));
  if (expr.name !== undefined) return String(expr.name);
  return expr.type ?? "";
};

export const getNodeIcon = (type: string, _node: ASTNode) => {
  switch (type) {
    case "commandCall":
    case "command":
    case "expressionStatement":
      return <VscTerminal />;
    case "assignment":
      return <VscSymbolVariable />;
    case "ifBlock":
    case "inlineIf":
      return <GoGitBranch />;
    case "forBlock":
    case "forLoop":
    case "whileBlock":
      return <LuRepeat />;
    case "defineFunction":
    case "define":
      return <VscSymbolMethod />;
    case "togetherBlock":
    case "together":
      return <VscLayers />;
    case "onBlock":
    case "emit":
      return <VscSymbolEvent />;
    case "askBlock":
    case "prompt_block":
      return <BsChatSquareText />;
    case "thinkBlock":
    case "think":
      return <LuBrainCircuit />;
    case "comment":
      return <VscComment />;
    case "doBlock":
    case "do":
    case "node":
      return <TbBracketsContain />;
    default:
      return null;
  }
};

export const getNodeTypeLabel = (type: string) => {
  switch (type) {
    case "commandCall":
    case "command":
      return "Command";
    case "expressionStatement":
      return "EXPR";
    case "assignment":
      return "SET";
    case "ifBlock":
      return "IF";
    case "inlineIf":
      return "IF";
    case "forBlock":
    case "forLoop":
      return "FOR";
    case "whileBlock":
      return "WHILE";
    case "doBlock":
    case "do":
      return "DO";
    case "defineFunction":
    case "define":
      return "FUNCTION";
    case "togetherBlock":
    case "together":
      return "TOGETHER";
    case "onBlock":
      return "EVENT";
    case "emit":
      return "EMIT";
    case "askBlock":
    case "prompt_block":
      return "PROMPT";
    case "thinkBlock":
    case "think":
      return "THINK";
    case "comment":
      return "#";
    case "return":
      return "RETURN";
    case "break":
      return "BREAK";
    case "continue":
      return "CONTINUE";
    case "node":
      return "NODE";
    default:
      return type.toUpperCase();
  }
};

export const getDecoratorValue = (
  node: ASTNode,
  decoratorName: string
): string | undefined => {
  if (!node.decorators || !Array.isArray(node.decorators))
    return undefined;
  const decorator = node.decorators.find(
    (d) => d.name === decoratorName
  );
  if (!decorator) return undefined;

  // Check for value property (newer format)
  if (decorator.value !== undefined) return String(decorator.value);

  // Check for args array (older format)
  const decoratorWithArgs = decorator as { args?: Array<{ type: string; value?: unknown }> };
  if (!decoratorWithArgs.args || decoratorWithArgs.args.length === 0)
    return undefined;

  const arg = decoratorWithArgs.args[0];
  if (arg.type === "string" || arg.type === "literal") return String(arg.value);
  return undefined;
};

/**
 * Shape the card title for a node. Reads the current PHP AST schema
 * (see lib/robinpath-php/Types/Ast.php). Legacy field names kept as
 * fallbacks so any stale AST from cached sessions still renders.
 */
export const getNodeLabel = (node: ASTNode): string => {
  const title = getDecoratorValue(node, "title");
  if (title) return title;

  const n = node as any;
  switch (n.type) {
    case "commandCall":
    case "command": {
      const rawName: string = n.command ?? n.name ?? "";
      // Strip the leading `${module}.` if the parser already baked it
      // into the name field — otherwise the title reads as
      // `fetch.fetch.get` instead of `fetch.get`.
      const cleanName = n.module && rawName.startsWith(`${n.module}.`)
        ? rawName.slice(String(n.module).length + 1)
        : rawName;
      return n.module ? `${n.module}.${cleanName}` : (cleanName || "command");
    }
    case "expressionStatement":
      return formatExpr(n.expression ?? n.value) || "expression";
    case "assignment": {
      const variable = n.variable ?? n.targetName ?? "?";
      return `$${variable}`;
    }
    case "ifBlock":
      return "if block";
    case "inlineIf":
      return "if … then";
    case "forBlock":
    case "forLoop": {
      const v = n.variable ?? n.varName ?? "item";
      if (n.isRange) return `for $${v} in range`;
      const iter = n.iterable ? formatExpr(n.iterable) : "";
      return iter ? `for $${v} in ${iter}` : `for $${v}`;
    }
    case "whileBlock":
      return "while";
    case "doBlock":
    case "do":
      return "do";
    case "togetherBlock":
    case "together":
      return "together";
    case "defineFunction":
    case "define":
      return `def ${n.name ?? ""}`;
    case "onBlock":
      return `on "${n.event ?? n.eventName ?? "event"}"`;
    case "emit":
      return `emit "${n.event ?? ""}"`;
    case "return":
      return "return";
    case "break":
      return "break";
    case "continue":
      return "continue";
    case "thinkBlock":
    case "think": {
      const parts: string[] = ["think"];
      if (n.model) parts.push(`"${n.model}"`);
      if (n.into?.targetName) parts.push(`into $${n.into.targetName}`);
      if (n.outputType) parts.push(`as ${n.outputType}`);
      return parts.join(" ");
    }
    case "askBlock":
    case "prompt_block":
      return "prompt";
    case "comment": {
      const text: string = n.text ?? (Array.isArray(n.comments) ? n.comments[0] : "") ?? "";
      const first = text.split("\n")[0];
      return `# ${first}${text.includes("\n") ? " …" : ""}`;
    }
    case "node":
      return "node";
    default:
      return n.type ?? "node";
  }
};

/** The name of a block opened on its own, the same when it is opened and when the script is read again. */
export function tabLabel(node: ASTNode): string {
  const title = getDecoratorValue(node, "title");
  switch (node.type) {
    case "define":
    case "defineFunction":
      return `def ${node.name || "function"}`;
    case "ifBlock":
      return title || `if ${formatExpr(node.conditionExpr || node.condition) || "condition"}`;
    case "do":
    case "doBlock":
      return title ? `do:${title}` : "do";
    case "node":
      return title ? `node:${title}` : node.label || "node";
    default:
      return getNodeLabel(node);
  }
}

/** Render the into-target path used by command/do/think/node. */
function formatIntoTarget(into: any): string {
  if (!into) return "";
  let out = `$${into.targetName ?? ""}`;
  if (Array.isArray(into.targetPath)) {
    for (const seg of into.targetPath) {
      if (typeof seg === "string") out += `.${seg}`;
      else if (seg?.type === "property") out += `.${seg.name}`;
      else if (seg?.type === "index") out += `[${seg.index}]`;
    }
  }
  return out;
}

/**
 * Shape the body detail line under the node title.
 *
 * Reads the current PHP AST schema. Each `case` block mirrors one AST
 * class in lib/robinpath-php/Types/Ast.php.
 */
export const getNodeDetails = (node: ASTNode): string => {
  const details: string[] = [];
  const desc = getDecoratorValue(node, "desc") || getDecoratorValue(node, "description");
  if (desc) details.push(desc);

  const n = node as any;
  switch (n.type) {
    case "commandCall":
    case "command": {
      const args = Array.isArray(n.args) ? n.args : [];
      if (args.length > 0) {
        // Cap each formatted arg so a single long one (e.g. an
        // email.sendHtml body of concatenated HTML) can't blow the
        // node card up to full-screen height. Object args already
        // collapse to `{a, b, …}` via formatExpr; this gives string
        // concatenations the same compact treatment. Same `…` ellipsis
        // convention used elsewhere in the editor.
        const MAX_ARG = 56;
        const fmtArg = (a: unknown): string => {
          const s = formatExpr(a);
          return s.length > MAX_ARG ? `${s.slice(0, MAX_ARG - 1)}…` : s;
        };
        const argsStr = args.slice(0, 4).map(fmtArg).join(", ");
        details.push(args.length > 4 ? `${argsStr}, …` : argsStr);
      }
      if (n.into) details.push(`into: ${formatIntoTarget(n.into)}`);
      break;
    }

    case "expressionStatement": {
      // The label already shows the expression; details stays empty
      // unless the expression is too long — in which case show type.
      const expr = n.expression ?? n.value;
      if (expr && typeof expr === "object" && expr.type) {
        // Skip details for simple variable refs (label is enough).
        if (expr.type !== "variable" && expr.type !== "var") {
          details.push(expr.type);
        }
      }
      break;
    }

    case "assignment": {
      const variable = n.variable ?? n.targetName;
      if (!variable) break;
      const op = n.hasAs ? "as" : "=";
      const value = n.value ?? n.command;
      const rhs = value ? formatExpr(value) : "";
      if (rhs) details.push(`${op} ${rhs}`);
      if (n.fallback) details.push(`fallback: ${formatExpr(n.fallback)}`);
      break;
    }

    case "ifBlock": {
      const cond = n.condition ?? n.conditionExpr;
      if (cond) details.push(`if ${formatExpr(cond)}`);
      break;
    }

    case "whileBlock": {
      if (n.condition) details.push(`while ${formatExpr(n.condition)}`);
      break;
    }

    case "forBlock":
    case "forLoop": {
      const v = n.variable ?? n.varName;
      if (n.isRange) {
        const parts: string[] = [];
        if (n.from != null) parts.push(`from ${formatExpr(n.from)}`);
        if (n.to != null) parts.push(`to ${formatExpr(n.to)}`);
        if (n.step != null) parts.push(`step ${formatExpr(n.step)}`);
        if (v) parts.unshift(`$${v}`);
        details.push(parts.join(" "));
      } else {
        const iterable = n.iterable ?? n.iterableExpr;
        if (iterable && v) details.push(`$${v} in ${formatExpr(iterable)}`);
        else if (v) details.push(`$${v}`);
      }
      if (n.keyVariable) details.push(`key: $${n.keyVariable}`);
      break;
    }

    case "doBlock":
    case "do": {
      if (Array.isArray(n.params) && n.params.length > 0) {
        details.push(`params: ${n.params.map((p: string) => `$${p}`).join(", ")}`);
      }
      if (n.into) details.push(`into: ${formatIntoTarget(n.into)}`);
      if (n.catchVar) details.push(`catch: $${n.catchVar}`);
      break;
    }

    case "defineFunction":
    case "define": {
      if (Array.isArray(n.params) && n.params.length > 0) {
        details.push(`(${n.params.map((p: string) => `$${p}`).join(", ")})`);
      }
      break;
    }

    case "onBlock": {
      if (n.event) details.push(`"${n.event}"`);
      break;
    }

    case "emit": {
      const args = Array.isArray(n.args) ? n.args : [];
      if (args.length > 0) details.push(args.map(formatExpr).join(", "));
      break;
    }

    case "return": {
      if (n.value) details.push(formatExpr(n.value));
      break;
    }

    case "thinkBlock":
    case "think": {
      if (n.model) details.push(`model: ${n.model}`);
      if (n.into) details.push(`into: ${formatIntoTarget(n.into)}`);
      if (n.outputType) details.push(`as ${n.outputType}`);
      if (n.stream) details.push("stream");
      if (n.guard) {
        const g = n.guard;
        if (g.type === "values" && Array.isArray(g.values)) details.push(`guard: [${g.values.join(", ")}]`);
        else if (g.type === "range") details.push(`guard: ${g.min}-${g.max}`);
        else if (g.type === "match") details.push(`guard: match "${g.pattern}"`);
      }
      const prompt: string = n.prompt ?? n.rawText ?? "";
      if (prompt) {
        const first = prompt.split("\n")[0].trim();
        details.push(first.length > 60 ? first.slice(0, 60) + "…" : first);
      }
      break;
    }

    case "askBlock":
    case "prompt_block": {
      const text: string = n.prompt ?? n.rawText ?? "";
      if (text) {
        const first = text.split("\n")[0];
        details.push(first.length > 80 ? first.slice(0, 80) + "…" : first);
      }
      break;
    }

    case "comment": {
      // Label already covers the first line; skip details.
      break;
    }

    case "node": {
      if (n.label) details.push(n.label);
      if (n.into) details.push(`into: ${formatIntoTarget(n.into)}`);
      break;
    }
  }

  return details.join(" | ");
};
