/**
 * Tiny façade around `RobinPath.extractScriptManifest()` so host apps can
 * pull the manifest off a script without taking a direct dependency on
 * `@robinpath/core` themselves.
 *
 * Why this exists: hosts like the WP plugin already pin a specific
 * version of `@robinpath/core` (0.39 at the time of writing) that may
 * lag behind what `@robinpath/core-react` carries (0.40+). Importing
 * `extractScriptManifest` directly from `@robinpath/core` then breaks
 * with `Module … has no exported member 'extractScriptManifest'` on the
 * host. Re-exporting through this package pins the manifest API to the
 * version this package was built against, so hosts can run the form
 * pipeline without touching their own core version.
 *
 * One shared instance — `RobinPath` is stateless for parse + manifest
 * extraction, so we don't need a fresh instance per call.
 */

import { RobinPath } from "@robinpath/core";
import type { ScriptManifest } from "@robinpath/core";

const rp = new RobinPath();

/**
 * Extract the script manifest (`@type`, `@section`, `@info`, `@title`,
 * etc.) from a RobinPath source string. Pairs with `<ScriptForm>`:
 *
 *     const manifest = await extractScriptManifest(source);
 *     <ScriptForm manifest={manifest} values={...} onChange={...} />
 */
export function extractScriptManifest(source: string): Promise<ScriptManifest> {
  return rp.extractScriptManifest(source);
}

export type { ScriptManifest, ScriptInput } from "@robinpath/core";
