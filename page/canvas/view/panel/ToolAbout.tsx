/** Whose tool it is, in facts. */
import type { ToolFacts } from "../../model/tool-steps.ts";

/** Said of every Applet that RightPlace did not make, quietly and never hidden. */
export const NOT_OURS = "Not made or checked by RightPlace";

export function ToolAbout({ tool: { applet, access } }: { tool: ToolFacts }) {
  return (
    <div className="wf-value-field__help">
      A tool of {applet.name}.{access === "read" && " It says that it only reads."} RightPlace asks you once before this workflow uses it.
      {!applet.isOurs && <div>{applet.id}. {NOT_OURS}.</div>}
    </div>
  );
}
