/** The one row above the work: which workflow and part it is, whether it is saved, and how it is looked at. */
import { useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent, ReactNode } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, HeaderTooltip } from "@rightplace/ui";
import { Keyboard } from "lucide-react";
import { CopyContextIcon } from "../../lib/CopyContextIcon.js";
import type { RunDesk } from "../../lib/run/desk.ts";
import { buttonWords, FROM_WHAT, RUN_FROM, STOP, toldWords } from "../../lib/run/words.ts";
import { keysOf, RUN_FROM_KEYS, RUN_KEYS, shown, STOP_KEYS } from "./canvas/keys.ts";
import { Icon } from "./Icon.tsx";
import { pressOf } from "./run-press.ts";
import { stepOfRun, useRun } from "./use-run.ts";
import { KEEP_FOCUS } from "./values/ValueInput.tsx";

/** What is shown: the canvas, the code, or both side by side. */
export type Mode = "edit" | "both" | "code";
/** The two that are used most stand in the header, all three in its settings. */
const MODES: { mode: Mode; label: string; icon: string }[] = [
  { mode: "edit", label: "Steps", icon: "Workflow" },
  { mode: "both", label: "Steps and code", icon: "Columns2" },
  { mode: "code", label: "Code", icon: "Code" },
];

/**
 * What the header says about saving. `isBad`: something is not saved, or cannot be read. `title`: why, or
 * when; a time is worked out when somebody asks for it, for "10:42" is no longer today tomorrow.
 */
export interface Saving { text: string; isBad: boolean; title?: string | (() => string) }

export interface HeaderProps {
  name: string;
  onName(): void;
  part: string;
  saving: Saving;
  mode: Mode;
  onMode(mode: Mode): void;
  list: boolean;
  onList(): void;
  panel: boolean;
  onPanel(): void;
  onCopyContext(): void;
  /** Who answers the questions of the workflow. Without it there is no button. */
  agents?: { isOn: boolean; onToggle(): void };
  /** The runs of this workflow. Without them there is no button. */
  run?: RunDesk;
  onRun(): void;
  /** Runs from the chosen step on. Without one there is no button. */
  runFrom?(): void;
  /** Everything by name, and the window with all keys. */
  onCommand(): void;
  onKeys(): void;
}

export function Header({ name, onName, part, saving, mode, onMode, list, onList, panel, onPanel, onCopyContext, agents, run, onRun, runFrom, onCommand, onKeys }: HeaderProps) {
  return (
    <header className="wf-head">
      <HeadButton label="Step list" isOn={list} onPress={onList}><Icon name="ListTree" /></HeadButton>
      <HeaderTooltip label={name || "Name and description"} description={name ? "Change name and description" : undefined} className="wf-head__name-box">
        <button type="button" className="wf-head__name" onClick={onName} aria-label={`${name || "Without a name"}. Change name and description`}>{name || "Without a name"}</button>
      </HeaderTooltip>
      <span className="wf-head__path"><Icon name="ChevronRight" size={13} /></span>
      <span className="wf-head__part" title={part}>{part}</span>
      {/* It stays the same element whatever it says: that is how a screen reader hears of it. */}
      <span className={`wf-head__saving${saving.isBad ? " wf-head__saving--bad" : ""}`} role="status"><SavingWords saving={saving} /></span>
      <span className="wf-head__space" />
      {run && runFrom && <RunFromButton run={run} onPress={runFrom} />}
      {run && <RunButton run={run} onRun={onRun} />}
      <div className="wf-modes" role="group" aria-label="What is shown">
        <ModeButton label="Edit" title="The steps" isOn={mode !== "code"} onPress={() => onMode("edit")} />
        <ModeButton label="Code" title="The code" isOn={mode === "code"} onPress={() => onMode("code")} />
      </div>
      {agents && <HeadButton label="Agents" isOn={agents.isOn} onPress={agents.onToggle}><Icon name="Bot" /></HeadButton>}
      <HeadButton label="Copy context" onPress={onCopyContext}><CopyContextIcon size={16} /></HeadButton>
      <Settings mode={mode} onMode={onMode} list={list} onList={onList} panel={panel} onPanel={onPanel} onCommand={onCommand} onKeys={onKeys} />
    </header>
  );
}

/** A tooltip is as wide as its longest line. */
const inLines = (text: string): string => text.replace(/(.{1,64})(?:\s+|$)/g, "$1\n").trimEnd();

function SavingWords({ saving: { text, isBad, title = "" } }: { saving: Saving }) {
  const [, look] = useState(0);
  const said = typeof title === "string" ? title : title();
  return (
    <HeaderTooltip label={isBad ? text : said} description={isBad ? inLines(said) : undefined} hidden={text === "" || said === ""}>
      <span className="wf-head__saving-words" onPointerEnter={() => look((times) => times + 1)}>{isBad && <Icon name="TriangleAlert" size={14} />}{text}</span>
    </HeaderTooltip>
  );
}

const ModeButton = ({ label, title, isOn, onPress }: { label: string; title: string; isOn: boolean; onPress(): void }) => (
  <button type="button" className={`wf-modes__one${isOn ? " wf-modes__one--on" : ""}`} aria-pressed={isOn} title={title} {...KEEP_FOCUS} onClick={onPress}>{label}</button>
);

/** Beside "Run again", as long as there is a last run to go on from. */
function RunFromButton({ run, onPress }: { run: RunDesk; onPress(): void }) {
  // While a short run goes on, the button stays.
  const was = useRef(false);
  const canBegin = useRun(run.seen, (seen) => (seen?.id === run.get()?.id ? run.canBegin() : was.current));
  useLayoutEffect(() => void (was.current = canBegin), [canBegin]);
  if (!canBegin) return null;
  return (
    <HeaderTooltip label={RUN_FROM} description={FROM_WHAT} shortcut={shown(RUN_FROM_KEYS)}>
      <button type="button" className="wf-run wf-run--from" aria-label={RUN_FROM} {...KEEP_FOCUS} onClick={onPress}>
        <Icon name="ListStart" size={14} />
        <span className="wf-run__words">{RUN_FROM}</span>
      </button>
    </HeaderTooltip>
  );
}

/** One button for all of it: Run, then Stop, then Run again. */
function RunButton({ run, onRun }: { run: RunDesk; onRun(): void }) {
  const words = useRun(run.seen, buttonWords);
  const told = useRun(run.seen, stepOfRun);
  const isStop = words === STOP;
  const isStopping = told.endsWith(" stopping");
  const turnedAt = useRef(-Infinity);
  useLayoutEffect(() => {
    if (isStop) return () => void (turnedAt.current = performance.now());
  }, [isStop]);
  const press = ({ detail, timeStamp }: MouseEvent) => {
    const what = pressOf({ isStop, isStopping, count: detail, at: timeStamp, turnedAt: turnedAt.current });
    if (what === "stop") run.stop();
    else if (what === "run") onRun();
  };
  // Enter that is held down presses a button again and again.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.repeat && event.key === "Enter") event.preventDefault();
  };
  return (
    <>
      <HeaderTooltip label={words} shortcut={shown(isStop ? STOP_KEYS : RUN_KEYS)}>
        {/* The cursor stays in its field: what is typed there is taken first, or the field says why it can not be. */}
        <button type="button" className="wf-run" aria-label={words} aria-disabled={isStopping || undefined} {...KEEP_FOCUS} onClick={press} onKeyDown={onKeyDown}>
          <Icon name={isStop ? "Square" : "Play"} size={13} />
          <span className="wf-run__words">{words}</span>
        </button>
      </HeaderTooltip>
      <span className="wf-run__told" role="status">{toldWords(run.seen.get())}</span>
    </>
  );
}

/** Everything that changes how the workflow is looked at. A panel that was closed comes back from here, too. */
function Settings({ mode, onMode, list, onList, panel, onPanel, onCommand, onKeys }: Pick<HeaderProps, "mode" | "onMode" | "list" | "onList" | "panel" | "onPanel" | "onCommand" | "onKeys">) {
  // A window that opens from here has the cursor. The menu would give it to its button when it goes.
  const isLeaving = useRef(false);
  const row = (label: string, icon: string, isOn: boolean, onSelect: () => void) => (
    <DropdownMenuItem key={label} className="wf-menu__row" role="menuitemcheckbox" aria-checked={isOn} onSelect={onSelect}>
      <Icon name={icon} size={15} />
      <span className="wf-menu__words">{label}</span>
      {isOn && <Icon name="Check" size={15} />}
    </DropdownMenuItem>
  );
  const open = (label: string, icon: ReactNode, keys: string, onSelect: () => void) => (
    <DropdownMenuItem className="wf-menu__row" onSelect={() => { isLeaving.current = true; onSelect(); }}>
      {icon}
      <span className="wf-menu__words">{label}</span>
      <span className="wf-menu__keys">{keys}</span>
    </DropdownMenuItem>
  );
  return (
    <DropdownMenu>
      <HeaderTooltip label="Settings">
        <DropdownMenuTrigger asChild><button type="button" className="wf-head__button" aria-label="Settings"><Icon name="Settings2" /></button></DropdownMenuTrigger>
      </HeaderTooltip>
      <DropdownMenuContent
        align="end" className="wf-menu"
        onCloseAutoFocus={(event) => {
          if (isLeaving.current) event.preventDefault();
          isLeaving.current = false;
        }}
      >
        <div className="wf-menu__title">View</div>
        {MODES.map((one) => row(one.label, one.icon, one.mode === mode, () => onMode(one.mode)))}
        <DropdownMenuSeparator />
        {row("Step list", "ListTree", list, onList)}
        {row("Panel", "PanelRight", panel, onPanel)}
        <DropdownMenuSeparator />
        {open("Everything by name", <Icon name="Search" size={15} />, keysOf("everything"), onCommand)}
        {open("Keys", <Keyboard className="wf-icon" size={15} strokeWidth={1.75} aria-hidden="true" />, keysOf("keys"), onKeys)}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function HeadButton({ label, isOn, onPress, children }: { label: string; isOn?: boolean; onPress(): void; children: ReactNode }) {
  return (
    <HeaderTooltip label={label}>
      <button type="button" className={`wf-head__button${isOn ? " wf-head__button--on" : ""}`} aria-label={label} aria-pressed={isOn} {...KEEP_FOCUS} onClick={onPress}>{children}</button>
    </HeaderTooltip>
  );
}
