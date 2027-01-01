// The saved runs in RightPlace's right panel, beside whatever the person has open. The page is mounted once more for it,
// without a Resource: the person picks one, and everything below works as on the page of that Resource.
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Button, Input, useToast } from "@rightplace/ui";
import { getAppletUiState, setAppletUiState, type AppletCtx } from "@rightplace/applet-sdk/v2";
import { api, messageOf, type Api } from "../../api.js";
import { Icon } from "../../canvas/view/Icon.tsx";
import { isWorking, useRun } from "../../canvas/view/use-run.ts";
import { deskOf } from "../../lib/run/desk.ts";
import { lineNow, type Spot } from "../../lib/run/spot.ts";
import type { Runner } from "../../lib/run/runner.ts";
import type { Run } from "../../lib/run/types.ts";
import type { Ask } from "../../canvas/model/asks.ts";
import { fieldsFor, keptOf, runKey, typedOf, valueWords, wantedOf, wrongWith, type RunValue, type SavedRun } from "../../lib/saved-runs.ts";
import { useAgents } from "../../lib/use-agents.js";
import { useTools } from "../../lib/use-tools.js";
import { useRunner } from "../../lib/use-runner.js";
import { HistoryList, useHistory, useWhole } from "./HistoryList.js";
import { copiedWords, copyErrorContext } from "../../lib/copy-context.js";
import { ChosenOutcome, LiveOutcome, StateIcon, whenWords, type OnError } from "./RunOutcome.js";
import { ToolPlaces } from "../ToolPlaces.js";
import { readResources, useResources, type ResourceRow, type Resources } from "./use-resources.js";
import { usePress } from "./use-press.js";
import { lookAnew, newerOf, readWorkflow, startRun, useRuns, ValuesWanted, type Runs } from "./use-runs.js";
import { AskField, ResourcePicker, ValueChips, ValueInput } from "./ValueFields.js";

/** Its id in applet.json. */
export const WIDGET_PATH = "panel/workflow-runs";
const TYPE = "rightplace.workflow.collection";
const CHOSEN = "workflow:widget:resource";

type Method = (params: unknown) => Promise<unknown>;

/** The page's `ctx` as the page of this Resource would have it. */
export function boundCtx(ctx: AppletCtx, resourceId: string, projectId: string): AppletCtx {
  const own = (value: unknown): PropertyDescriptor => ({ value, enumerable: true });
  const source = ctx.methods as unknown as Record<string, Method | undefined>;
  const known = new Map<string, Method>();
  const methods = new Proxy({}, {
    get(_target, name) {
      const method = typeof name === "string" ? source[name] : undefined;
      if (typeof name !== "string" || typeof method !== "function") return undefined;
      if (!known.has(name)) known.set(name, (params, ...more: []) => method({ resourceId, ...(params as object | undefined) }, ...more));
      return known.get(name);
    },
  });
  return Object.create(ctx, { resourceId: own(resourceId), projectId: own(projectId), methods: own(methods) }) as AppletCtx;
}

/** RightPlace refuses what a page asks before it has read the page's permissions. Said only when it lasts. */
const QUIET_TRIES = 3;

export function RunWidget({ ctx }: { ctx: AppletCtx }) {
  const [rows, setRows] = useState<ResourceRow[] | null>(null);
  const [kept, setKept] = useState("");
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    let isLive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = (tries: number) => void Promise.all([readResources(ctx, TYPE), getAppletUiState<string>(ctx, CHOSEN, "")]).then(([found, id]) => {
      if (!isLive) return;
      setKept(id);
      setRows(found);
      setError(null);
    }, (failed: unknown) => {
      if (!isLive) return;
      if (tries >= QUIET_TRIES) setError(failed);
      timer = setTimeout(() => look(tries + 1), Math.min(1_000 * 2 ** tries, 30_000));
    });
    look(0);
    return () => {
      isLive = false;
      clearTimeout(timer);
    };
  }, [ctx]);
  const choices = useMemo<Resources>(() => ({
    all: rows,
    nameOf: (id) => rows?.find((row) => row.id === id)?.name ?? null,
    again: () => void readResources(ctx, TYPE).then(setRows, () => undefined),
  }), [ctx, rows]);
  const choose = (id: string) => {
    setKept(id);
    void setAppletUiState(ctx, CHOSEN, id).catch(() => undefined);
  };
  const chosen = rows?.find((row) => row.id === kept) ?? rows?.[0];
  // The first one stays the one that is shown, also when another one comes before it later.
  const first = chosen?.id;
  useEffect(() => {
    if (first) setKept(first);
  }, [first]);
  /** Those in which something runs. They stay when another one is chosen: a run ends with the view it began in. */
  const [busy, setBusy] = useState<readonly string[]>([]);
  const onBusy = useCallback((id: string, isBusy: boolean) => setBusy((now) => (now.includes(id) === isBusy ? now : isBusy ? [...now, id] : now.filter((one) => one !== id))), []);
  if (chosen) {
    return rows!.filter((row) => row.id === chosen.id || busy.includes(row.id)).map((row) => (
      <div key={row.id} className="comp-workflow-run-widget__resource" hidden={row.id !== chosen.id}>
        <Bound plain={ctx} row={row} choices={choices} onChoose={choose} onBusy={onBusy} />
      </div>
    ));
  }
  return (
    <section className="comp-workflow-run-widget" aria-label="Runs">
      <header className="comp-workflow-run-widget__bar"><b>Runs</b></header>
      {error ? <p className="comp-workflow-run-widget__note" role="alert">The Workflow Resources could not be read: {messageOf(error)}</p>
        : rows ? <p className="comp-workflow-run-widget__note">No Workflow Resource yet. Add one to a project first.</p>
        : <Bars />}
    </section>
  );
}

const Bars = () => <div className="comp-workflow-skeleton" aria-label="Loading">{[70, 85, 60].map((width) => <div key={width} className="comp-workflow-skeleton__bar" style={{ width: `${width}%` }} />)}</div>;

function Bound({ plain, row: { id: chosen, projectId }, choices, onChoose, onBusy }: { /** The `ctx` of the widget itself. */ plain: AppletCtx; row: ResourceRow; choices: Resources; onChoose(id: string): void; onBusy(id: string, isBusy: boolean): void }) {
  const ctx = useMemo(() => boundCtx(plain, chosen, projectId), [plain, chosen, projectId]);
  const methods = useMemo(() => api(ctx), [ctx]);
  const runs = useRuns(methods);
  const resources = useResources(ctx);
  const names = useCallback((_workflow: string, saved: string | null) => runs.all?.find((run) => run.id === saved)?.name, [runs.all]);
  const tools = useTools(methods, resources);
  const runner = useRunner(ctx, { nameOf: names, isOnlySaved: true, look: () => lookAnew(methods, runs), isReady: runs.all !== undefined, onEnd: runs.onEnd, tools: { factsOf: (name) => tools.catalog.byId.get(name)?.tool, nameOf: resources.nameOf } });
  const isBusy = useSyncExternalStore(runner.subscribe, () => runs.all?.some((run) => goesOnAlone(runner.get(runKey(run.workflow, run.id)))) === true);
  useEffect(() => onBusy(chosen, isBusy), [onBusy, chosen, isBusy]);
  const agents = useAgents(methods);
  const [openId, setOpenId] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [failed, setFailed] = useState("");
  /** The run that could not begin because something is not filled in, and how often that was. */
  const [lacks, setLacks] = useState<{ run: string; count: number } | null>(null);
  const ways = useMemo(() => {
    const { setup } = plain.sdk;
    return { look: methods.program, ...(setup ? { setup: () => setup.open() } : {}) };
  }, [plain, methods]);
  const goTo = (item: string) => void Promise.resolve(plain.sdk.openExternal?.(`https://rightplace.app/open#/resource/${chosen}?item=${item}`)).catch((error: unknown) => console.warn("[workflow] it did not open:", error));
  const toast = useToast();
  /** Where that line stands now, and whether that is sure: the page that opens knows only the number. */
  const goToSpot = async (workflow: string, spot: Spot) => {
    try {
      if (!(await methods.list()).some((one) => one.id === workflow)) return setFailed("Its workflow was deleted.");
      const { line, isSure } = lineNow({ text: (await methods.get(workflow)).script }, spot);
      goTo(`at:${workflow}:${line}${isSure ? "" : ":changed"}`);
    } catch (error) {
      setFailed(messageOf(error));
    }
  };
  const copyError = async (saved: SavedRun, run: Run) => {
    try {
      const row = (await methods.list()).find((one) => one.id === saved.workflow);
      toast(copiedWords(await copyErrorContext(ctx, row ?? { id: saved.workflow, name: saved.name }, run, saved.name), true));
    } catch (error) {
      toast({ title: "Not copied", message: messageOf(error), severity: "error" });
    }
  };
  const start = async (run: SavedRun, values: readonly RunValue[] | null) => {
    setFailed("");
    try {
      await startRun(methods, runner, run, values, resources, "widget");
    } catch (error) {
      setFailed(messageOf(error));
      // Its fields say what is asked for.
      if (error instanceof ValuesWanted) {
        setLacks((was) => ({ run: run.id, count: (was?.count ?? 0) + 1 }));
        setOpenId(run.id);
      }
    }
  };
  const open = runs.all?.find((run) => run.id === openId);
  if (open) {
    return (
      <ToolPlaces tools={tools} resources={resources}>
      <Detail
        key={`${open.id} ${JSON.stringify(open.values)}`} run={open} lacks={lacks?.run === open.id ? lacks.count : 0} methods={methods} runs={runs} runner={runner} resources={resources} failed={failed} agents={agents.agents.filter((agent) => agent.isAllowed).map((agent) => agent.name)}
        onError={{
          onSpot: (spot) => void goToSpot(open.workflow, spot),
          onCopy: (run) => void copyError(open, run),
        }}
        ways={ways} onStart={(values) => void start(open, values)} onBack={() => (setOpenId(null), setFailed(""), setLacks(null))} onOpen={() => goTo(`run:${open.id}`)}
      />
      </ToolPlaces>
    );
  }
  const words = typed.trim().toLowerCase();
  const shown = runs.all?.filter((run) => words === "" || [run.name, ...run.values.map((one) => valueWords(one, resources.nameOf))].some((text) => text.toLowerCase().includes(words)));
  return (
    <section className="comp-workflow-run-widget" aria-label="Runs">
      <header className="comp-workflow-run-widget__bar">
        <ResourcePicker resources={choices} value={chosen} label="Workflow Resource" onValue={onChoose} />
        <span className="comp-workflow-runs__space" />
        <button type="button" className="comp-workflow-run-button" title="New run, in Workflow" aria-label="New run, in Workflow" onClick={() => goTo("run:new")}><Icon name="Plus" /></button>
      </header>
      {runs.all && runs.all.length > 5 && <div className="comp-workflow-run-widget__find"><Input aria-label="Find a run" placeholder="Find a run" value={typed} onChange={(event) => setTyped(event.target.value)} /></div>}
      {failed && <p className="comp-workflow-run-widget__note" role="alert">{failed}</p>}
      {!runs.all ? (runs.error ? <p className="comp-workflow-run-widget__note" role="alert">The runs could not be read: {messageOf(runs.error)}</p> : <Bars />)
        : runs.all.length === 0 ? <div className="comp-workflow-run-widget__note"><p>No saved runs yet. A saved run is a workflow with its values, ready to start from here.</p><Button variant="outline" size="sm" className="comp-workflow-runs__again" onClick={() => goTo("run:new")}>New run</Button></div>
        : (
          <ul className="comp-workflow-run-widget__items">
            {shown!.map((run) => <Item key={run.id} run={run} runs={runs} runner={runner} resources={resources} onOpen={() => setOpenId(run.id)} onStart={() => void start(run, null)} />)}
            {shown!.length === 0 && <li className="comp-workflow-run-widget__note">No run has this.</li>}
          </ul>
        )}
    </section>
  );
}

/** It works, or an agent has its question: the answer comes in only while this view is there. For the person it can wait anywhere. */
const goesOnAlone = (run: Run | null) => isWorking(run) || Boolean(run?.question?.to);
const NONE: readonly RunValue[] = [];
const valuesOf = (run: Run | null) => run?.values;

function Item({ run, runs, runner, resources, onOpen, onStart }: { run: SavedRun; runs: Runs; runner: Runner; resources: Resources; onOpen(): void; onStart(): void }) {
  const desk = useMemo(() => deskOf(runner, runKey(run.workflow, run.id)), [runner, run.workflow, run.id]);
  const last = runs.last.get(run.id);
  const state = useRun(desk.seen, (now) => newerOf(now, last)?.state ?? null);
  const { isOn, press } = usePress(desk, onStart);
  const values = run.values.map((one) => valueWords(one, resources.nameOf)).join(", ");
  const now = isOn ? "" : last ? whenWords(last.startedAt, Date.now(), true) : "";
  return (
    <li className={`comp-workflow-run-widget__item${state === "waiting" ? " comp-workflow-run-widget__item--waits" : ""}`} data-rp-id={run.id} data-rp-type="workflow.savedRun" data-rp-label={run.name}>
      <button type="button" className="comp-workflow-run-widget__open" title={values ? `${run.name}\n${values}` : run.name} onClick={onOpen}>
        <StateIcon state={state} />
        <span className="comp-workflow-run-widget__words"><b className="comp-workflow-run-cut">{run.name}</b>{values && <span className="comp-workflow-run-cut">{values}</span>}</span>
        <span className="comp-workflow-run-quiet">{now}</span>
      </button>
      <button type="button" className="comp-workflow-run-button" title={isOn ? "Stop" : "Run"} aria-label={`${isOn ? "Stop" : "Run"} ${run.name}`} onClick={press}><Icon name={isOn ? "Square" : "Play"} size={15} /></button>
    </li>
  );
}

function Detail({ run, lacks, methods, runs, runner, resources, agents, ways, failed, onError, onStart, onBack, onOpen }: {
  run: SavedRun; /** Goes up when it could not begin because something is not filled in. */ lacks: number; methods: Api; runs: Runs; runner: Runner; resources: Resources; agents: readonly string[]; ways: Parameters<typeof LiveOutcome>[0]["ways"]; failed: string; onError: OnError;
  onStart(values: readonly RunValue[]): void; onBack(): void; onOpen(): void;
}) {
  const desk = useMemo(() => deskOf(runner, runKey(run.workflow, run.id)), [runner, run.workflow, run.id]);
  const last = runs.last.get(run.id);
  const live = useRun(desk.seen, (now) => (now && newerOf(now, last) === now ? now.id : null));
  const now = useRun(desk.seen, valuesOf);
  // Changed here they count for the next run only. The saved ones are changed in Workflow.
  const [values, setValues] = useState(() => run.values.map(typedOf));
  const [asks, setAsks] = useState<readonly Ask[]>([]);
  useEffect(() => {
    let isLive = true;
    // What is wrong with the script is said when it is run.
    readWorkflow(methods, run.workflow).then((script) => isLive && (setAsks(script.asks), setValues((had) => fieldsFor(wantedOf(script), had, script.asks))), () => undefined);
    return () => void (isLive = false);
  }, [methods, run.workflow, lacks]);
  const askOf = (name: string) => asks.find((ask) => ask.name === name);
  const [isChecked, setChecked] = useState(lacks > 0);
  useEffect(() => void (lacks > 0 && setChecked(true)), [lacks]);
  const all = useHistory(runs, run.id);
  // One that was chosen stays until a new run is shown.
  const [chosen, setChosen] = useState<{ id: string; live: string | null } | null>(null);
  const asked = chosen?.live === live ? chosen.id : null;
  const past = useWhole(runs, asked);
  const wrong = values.map((one) => wrongWith(one, values, askOf(one.name)));
  const start = () => {
    setChecked(true);
    if (wrong.some(Boolean)) return;
    onStart(keptOf(values, asks));
  };
  const { isOn, press } = usePress(desk, start);
  return (
    <section className="comp-workflow-run-widget" aria-label={run.name}>
      <header className="comp-workflow-run-widget__bar">
        <button type="button" className="comp-workflow-run-button" title="All runs" aria-label="All runs" onClick={onBack}><Icon name="ArrowLeft" /></button>
        <b className="comp-workflow-run-cut" title={run.name}>{run.name}</b>
        <span className="comp-workflow-runs__space" />
        <button type="button" className="comp-workflow-run-button" title="Open in Workflow" aria-label="Open in Workflow" onClick={onOpen}><Icon name="ExternalLink" size={14} /></button>
      </header>
      <div className="comp-workflow-run-widget__body">
        <div className="comp-workflow-run-widget__fields">
          {isOn && <ValueChips values={now ?? NONE} resources={resources} />}
          {!isOn && values.map((one, at) => {
            const ask = askOf(one.name);
            const field = { typed: one, resources, wrong: isChecked ? wrong[at] : "", onText: (text: string) => setValues(values.map((other, index) => (index === at ? { ...other, text } : other))), onEnter: start };
            if (ask) return <AskField key={one.name} ask={ask} {...field} />;
            return (
              <div key={one.name} className="comp-workflow-run-widget__field">
                <span className="comp-workflow-run-value__chip" title={`$${one.name}`}>${one.name}</span>
                <ValueInput {...field} />
                {field.wrong && <span className="comp-workflow-run-value__wrong">{field.wrong}</span>}
              </div>
            );
          })}
          {isOn ? <Button variant="outline" onClick={press}><Icon name="Square" size={13} />Stop</Button> : <Button onClick={press}><Icon name="Play" size={14} />Run</Button>}
          {failed && <span className="comp-workflow-run-value__wrong" role="alert">{failed}</span>}
        </div>
        {asked === null ? live !== null && <LiveOutcome desk={desk} agents={agents} ways={ways} onError={onError} onAgain={start} /> : past && <ChosenOutcome chosen={past} onError={onError} />}
        <div className="comp-workflow-run-widget__history">
          <h3 className="comp-workflow-runs__title">History</h3>
          <HistoryList all={all} chosen={asked} resources={resources} isNarrow onChoose={(id) => setChosen(asked === id ? null : { id, live })} />
        </div>
      </div>
    </section>
  );
}
