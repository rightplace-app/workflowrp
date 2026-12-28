/**
 * Shared types for the nodeShape normalization layer.
 *
 * The layer exists because the PHP parser and the TS AST-to-code emitter
 * historically agreed on different field names for the same conceptual
 * value on Think/Do/For/If/On/Emit nodes:
 *
 *   parser → prompt, fallbackModel, observeVar, memoryKey, variable
 *   emitter → rawText, fallback,  observe,    memory,    variable | varName
 *
 * Reading + writing through this layer is the only way to ensure a
 * round-trip (edit → emit → re-parse → re-read) preserves user values.
 *
 * Empty-value convention encoded by each setter, not at call sites:
 *   - Optional structural fields (`into`, `guard`)         → null
 *   - Optional string scalars on the emitter path          → null
 *   - Legacy aliases being consolidated away               → delete
 *   - Never `""` as stored state — only as local React draft
 */
export type EmptyConvention = "null" | "delete" | "emptyString";

/**
 * Loose record type used by every accessor. The real ASTNode shape is a
 * permissive index signature anyway (types.ts:35-144); narrowing here
 * would lose us the ability to read legacy field names without casts at
 * every call site. The point of this layer is to be the single allowed
 * place that touches these fields directly.
 */
export type NodeLike = Record<string, unknown> & { type?: string };
