/** Who answers a question: chosen from the agents that are connected, with how each can be reached now. */
import { createContext, useContext } from "react";
import type { ReactNode } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@rightplace/ui";
import { Icon } from "../Icon.tsx";

export interface AgentChoice { name: string; program: string; face: ReactNode; /** How it can be reached now, as a small sign with words. */ state: ReactNode }
export interface AgentChoices {
  agents: readonly AgentChoice[];
  /** Opens the window that connects one, and the list of all. */
  onConnect(): void;
  onManage(): void;
}

/** Without it the name is typed, as any other text. */
export const AgentChoicesContext = createContext<AgentChoices | null>(null);
export const useAgentChoices = (): AgentChoices | null => useContext(AgentChoicesContext);

export function AgentPicker({ choices: { agents, onConnect, onManage }, name, onChoose }: { choices: AgentChoices; /** "" when nobody is chosen. */ name: string; onChoose(name: string): void }) {
  const now = agents.find((agent) => agent.name === name);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="wf-agent" aria-label={`Who answers: ${name || "nobody chosen"}`}>
          {now ? now.face : <Icon name="Bot" size={18} />}
          <span className="wf-agent__name">{name || <span className="wf-value-quiet">Choose who answers</span>}</span>
          {now ? now.state : name !== "" && <span className="wf-agent__none">No agent has this name here</span>}
          <Icon name="ChevronDown" size={14} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="wf-menu wf-agent__menu">
        {agents.map((agent) => (
          <DropdownMenuItem key={agent.name} className="wf-menu__row" role="menuitemradio" aria-checked={agent.name === name} onSelect={() => onChoose(agent.name)}>
            {agent.face}
            <span className="wf-agent__who"><b>{agent.name}</b><span>{agent.program}</span></span>
            {agent.state}
          </DropdownMenuItem>
        ))}
        {agents.length > 0 && <DropdownMenuSeparator />}
        <DropdownMenuItem className="wf-menu__row" onSelect={onConnect}><Icon name="Plus" size={16} /><span className="wf-menu__words">Connect an agent …</span></DropdownMenuItem>
        <DropdownMenuItem className="wf-menu__row" onSelect={onManage}><Icon name="Bot" size={16} /><span className="wf-menu__words">Manage agents</span></DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
