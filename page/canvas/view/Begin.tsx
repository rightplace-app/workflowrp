/** Under the first card of an empty workflow: three other ways to begin. */
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@rightplace/ui";
import { Workflow } from "lucide-react";
import { CopyContextIcon } from "../../lib/CopyContextIcon.js";
import { Icon } from "./Icon.tsx";

export interface BeginProps {
  onPaste(): void;
  onCopyContext(): void;
  /** The other workflows of the project, and what to do with the chosen one. */
  others: readonly { id: string; name: string }[];
  onCopyFrom(id: string): void;
}

export function Begin({ onPaste, onCopyContext, others, onCopyFrom }: BeginProps) {
  return (
    <div className="wf-begin">
      <p className="wf-begin__title">Or begin with something else</p>
      <button type="button" className="wf-begin__way" onClick={onPaste}><Icon name="Code" />Paste a script</button>
      <button type="button" className="wf-begin__way" onClick={onCopyContext}><CopyContextIcon size={16} className="wf-icon" />Copy context for an agent, and let it write the first version</button>
      {others.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="wf-begin__way"><Workflow className="wf-icon" size={16} strokeWidth={1.75} aria-hidden />Copy a workflow of this project</button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {others.map(({ id, name }) => <DropdownMenuItem key={id} onSelect={() => onCopyFrom(id)}>{name}</DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}
