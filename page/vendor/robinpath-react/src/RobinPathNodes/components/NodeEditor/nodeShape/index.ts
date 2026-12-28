/**
 * nodeShape — single funnel for reading and writing the AST node fields
 * that diverge between the PHP parser and the TS AST-to-code emitter.
 *
 * Import per-node-type modules with namespaced aliases when call sites
 * touch multiple node kinds:
 *
 *   import * as think from "../nodeShape/think";
 *   think.getPrompt(node);
 *   think.setInto(node, "$answer");
 *
 * Or pick a single helper directly:
 *
 *   import { displayVar, parseVar } from "../nodeShape";
 *
 * The barrel re-exports the truly generic helpers (varName, types);
 * per-node-type modules are namespace-imported to avoid collisions
 * (`getInto` exists on both Think and Do; `getEvent` on both On and Emit).
 */

export { displayVar, parseVar } from "./varName";
export type { EmptyConvention, NodeLike } from "./types";

export * as think from "./think";
export * as doBlock from "./doBlock";
export * as forBlock from "./forBlock";
export * as ifBlock from "./ifBlock";
export * as onBlock from "./onBlock";
export * as emit from "./emit";
