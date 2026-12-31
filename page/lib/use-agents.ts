// The agents that answer the questions of these workflows, as they are now.
import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentsNow, Api } from "../api.js";
import { setAgentNames } from "../canvas/model/catalog.ts";

const NOBODY: AgentsNow = { agents: [], questions: [] };
/** The list itself looks more often while it is open. */
const LOOK_MS = 15_000;

export interface Agents extends AgentsNow {
  /** Why they could not be read; "" when they could. */
  error: string;
  again(): Promise<void>;
}

export function useAgents(methods: Api): Agents {
  const [now, setNow] = useState<AgentsNow>(NOBODY);
  const [error, setError] = useState("");
  const last = useRef("");
  const again = useCallback(async () => {
    try {
      const found = await methods.agents();
      setError("");
      const text = JSON.stringify(found);
      if (text === last.current) return;
      last.current = text;
      setAgentNames(found.agents.filter((agent) => agent.isAllowed).map((agent) => agent.name));
      setNow(found);
    } catch (failed) {
      setError(failed instanceof Error ? failed.message : String((failed as { message?: unknown } | null)?.message ?? failed));
    }
  }, [methods]);
  useEffect(() => {
    const look = () => void (document.visibilityState === "hidden" || again());
    look();
    const timer = setInterval(look, LOOK_MS);
    return () => clearInterval(timer);
  }, [again]);
  return { ...now, error, again };
}
