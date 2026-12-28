/**
 * Hook that returns a `ScriptManifest` with its `inputs` filtered through
 * a host-supplied visibility resolver. Used by `ScriptForm` to support
 * `showIf`-style conditional inputs without baking the evaluator into
 * the renderer itself.
 *
 * If no resolver is provided, the manifest is returned unchanged (referentially
 * stable). When a resolver IS provided, the result is memoised against
 * `(manifest, values, visibilityResolver)` so downstream consumers can rely
 * on stable identity until inputs visibility actually changes.
 */

import { useMemo } from "react";
import type { ScriptManifest, ScriptInput } from "@robinpath/core";

export function useFilteredManifest(
  manifest: ScriptManifest,
  values: Record<string, unknown>,
  visibilityResolver?: (input: ScriptInput, values: Record<string, unknown>) => boolean,
): ScriptManifest {
  return useMemo(() => {
    if (!visibilityResolver) return manifest;
    return {
      ...manifest,
      inputs: manifest.inputs.filter((i) => visibilityResolver(i, values)),
    };
  }, [manifest, values, visibilityResolver]);
}
