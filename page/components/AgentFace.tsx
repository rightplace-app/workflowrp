// How an agent looks and what it is called: as the person has it under Connections.
import type { ReactNode } from "react";
import * as RightPlaceUI from "@rightplace/ui";
import type { AppletCtx } from "@rightplace/applet-sdk/v2";

// An older RightPlace has neither, and a page that asks for a name that is not there does not load.
type Known = Partial<Pick<typeof RightPlaceUI, "AgentAvatar">>;
const { AgentAvatar } = RightPlaceUI as Known;

const PROGRAMS: Record<string, string> = { "claude-code": "Claude Code", codex: "Codex", cursor: "Cursor", opencode: "OpenCode", gemini: "Gemini" };
export const programName = (program: string): string => PROGRAMS[program] ?? (program || "Agent");

export function AgentFace({ ctx, connectionId, name, size = 28 }: { ctx: AppletCtx; connectionId: string; name: string; size?: number }): ReactNode {
  if (AgentAvatar) return <AgentAvatar ctx={ctx} agent={{ connectionId, name }} size={size} />;
  return <span aria-hidden="true" className="comp-workflow-agents__letter" style={{ width: size, height: size }}>{(name.trim()[0] ?? "?").toUpperCase()}</span>;
}
