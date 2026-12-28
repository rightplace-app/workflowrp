/**
 * Single funnel for constructing new AST nodes from user input.
 *
 * Two add-codepaths historically built nodes independently:
 *   - `useNodeEditorAddMode.previewNode` (the live preview shown in the
 *     Add panel while the user is filling the form)
 *   - `NodeEditor.handleAddNode` (the actual mutation that inserts into
 *     the AST when the user clicks Add)
 *
 * They started identical and drifted: the preview never built `think`
 * nodes specially (it always emitted a `command`), so the preview shown
 * to the user didn't match what they were about to get. And new `think`
 * nodes from `handleAddNode` came out with no `model`/`outputType`/
 * `stream` defaults, so the user opened a Configure tab on a fresh
 * node and saw a blank form with no hint that the `default` alias was
 * going to be used.
 *
 * Centralizing here:
 *   - One place to look up "what does a fresh node of type X look like"
 *   - One place to encode defaults
 *   - Preview and real-add produce structurally identical nodes
 *
 * Field writes route through `nodeShape/*` so the parser/emitter
 * field-name divergence stays out of every caller.
 */
import type { ASTNode, ArgValue } from "../../types";
import * as think from "./nodeShape/think";
import type { NodeLike } from "./nodeShape/types";
import { newArg } from "../../utils/astUpdaters";
import { argToCode } from "../../utils/astUtils";

/**
 * Options accepted by `createNode`. Each factory picks the fields it
 * actually needs; ignored fields are harmless. The shape is loose on
 * purpose — the call sites are form bags, not strongly typed values.
 */
export interface CreateNodeOptions {
  // Think
  prompt?: string;
  into?: string; // bare or `$`-prefixed; factory normalizes
  model?: string;
  fallback?: string;
  // Set / assignment
  args?: ArgValue[];
  // Generic command
  module?: string;
  method?: string;
}

/**
 * Build a fresh AST node for the requested type. Throws on unknown
 * types so a caller-side typo can't silently produce a blank node.
 */
export function createNode(type: string, opts: CreateNodeOptions = {}): ASTNode {
  switch (type) {
    case "think":
    case "thinkBlock":
      return createThinkNode(opts);
    case "assignment":
      return createAssignmentNode(opts);
    case "command":
    case "commandCall":
      return createCommandNode(opts);
    default:
      throw new Error(`nodeFactory.createNode: unknown type ${type}`);
  }
}

/**
 * The text of a new step of the language itself, or why there is none yet. The
 * caller parses it, so the step it adds is one the language can read.
 * The language does not read a `for` with no line inside it.
 */
export function coreStepCode(method: string | null, values: Record<string, unknown>): string | null {
  const text = (name: string, missing: string) => {
    const typed = String(values[name] ?? "").trim();
    if (!typed) throw new Error(missing);
    return typed;
  };
  const variable = (missing: string) => {
    const name = text("variable", missing).replace(/^\$/, "");
    // `set $my total as 5` can be read: it gives `$my` the result of a command `total`.
    if (/\s/.test(name)) throw new Error("A name cannot have a space in it.");
    return `$${name}`;
  };
  const value = (name: string, missing: string) => {
    text(name, missing);
    return argToCode(newArg({ dataType: "any" }, values[name], values[`${name}_type`] as string | undefined)!);
  };
  if (method === "log") return `log ${value("message", "Fill in the message first.")}`;
  if (method === "set") return `set ${variable("Give the variable a name first.")} as ${value("value", "Fill in the value first.")}`;
  if (method === "if") return `if ${text("condition", "Fill in the condition first.")}\nendif`;
  if (method === "for") return `for ${variable("Give the item a name first.")} in ${text("list", "Fill in the list first.")}\n\nendfor`;
  return null;
}

/**
 * Create a Think node with explicit defaults.
 *
 * Why explicit defaults: without them, `outputType` and `stream` are
 * `undefined` on a fresh node. The Configure tab's `getOutputType`
 * returns `""` (correct), but the underlying `n.outputType` being
 * `undefined` vs `null` showed up as "field doesn't exist yet" in
 * downstream tooling. Always emit the keys with their canonical empty
 * values so every fresh node has the same shape.
 */
function createThinkNode(opts: CreateNodeOptions): ASTNode {
  const n: NodeLike = { type: "think" };
  think.setPrompt(n, opts.prompt ?? "");
  if (opts.into) think.setInto(n, opts.into);
  if (opts.model) think.setModel(n, opts.model);
  if (opts.fallback) think.setFallback(n, opts.fallback);
  // Explicit defaults so the Configure tab opens against a known empty
  // state, not a "field is undefined" surprise.
  if (n.outputType === undefined) n.outputType = null;
  if (n.stream === undefined) n.stream = false;
  return n as unknown as ASTNode;
}

/**
 * Create an Assignment node from a 2-arg `set` form.
 *
 * Caller passes the parsed args (`args[0]` = var arg, `args[1]` = value
 * arg) the same way the old inline path at NodeEditor.tsx:385-411 did;
 * we just centralize the structural translation.
 */
function createAssignmentNode(opts: CreateNodeOptions): ASTNode {
  const args = opts.args ?? [];
  const varArg = args[0] as
    | { type: string; name?: string; value?: unknown; path?: unknown }
    | undefined;
  const valArg = args[1] as
    | { type: string; name?: string; value?: unknown; args?: ArgValue[] }
    | undefined;

  const newNode: ASTNode = {
    type: "assignment",
    targetName: varArg?.type === "var" ? varArg.name : String(varArg?.value ?? ""),
    isSet: true,
    hasAs: true,
  } as ASTNode;

  if (!valArg) return newNode;

  if (valArg.type === "lastValue") {
    (newNode as { isLastValue?: boolean }).isLastValue = true;
  } else if (
    valArg.type === "command" ||
    valArg.type === "subexpr" ||
    valArg.type === "object" ||
    valArg.type === "array" ||
    valArg.type === "subexpression"
  ) {
    (newNode as { command?: unknown }).command = {
      type: "command",
      name:
        valArg.type === "subexpr"
          ? "_subexpr"
          : valArg.type === "object"
          ? "_object"
          : valArg.type === "array"
          ? "_array"
          : valArg.type === "command"
          ? valArg.name || "_literal"
          : "_literal",
      args: valArg.type === "command" ? valArg.args : [valArg],
    };
  } else {
    (newNode as { literalValue?: unknown; literalValueType?: string }).literalValue = valArg.value;
    (newNode as { literalValue?: unknown; literalValueType?: string }).literalValueType = valArg.type;
  }
  return newNode;
}

/**
 * Create a generic command/commandCall node from module + method + args.
 * `module="core"` collapses to a bare method name (e.g. `log`); other
 * modules emit fully-qualified names (e.g. `post.publish`).
 */
function createCommandNode(opts: CreateNodeOptions): ASTNode {
  const { module = "", method = "", args = [] } = opts;
  return {
    type: "command",
    name: module === "core" ? method : `${module}.${method}`,
    module,
    args,
  } as ASTNode;
}
