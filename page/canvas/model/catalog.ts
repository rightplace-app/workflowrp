/**
 * Everything a person can add as a step, with its words: the steps and blocks of the language
 * itself, which are described here, and the steps of the modules. What a module step takes and gives
 * comes from the description of the modules; how it is said comes from `words.ts`.
 */
import type { Step } from "./types.ts";
import { isBuiltIn, MODULES, parseTemplate, STEP_WORDS } from "./words.ts";
import type { StepWords, ValueWords } from "./words.ts";
import type { ToolFacts } from "./tool-steps.ts";

export type ValueType = "any" | "text" | "number" | "flag" | "list" | "object" | "name" | "condition" | "date";

export interface CatalogValue {
  /**
   * As `Slot.key`. A name that a step makes is no slot, so it has a key of its own here:
   * `name` for set (`Step.result`), `item` and `key` for a loop (`Step.makes`), `error` for the way "If it fails".
   */
  key: string;
  /** Plain word: "Text", "Start", "List". */
  label: string;
  type: ValueType;
  required: boolean;
  /** It may stay empty, but a new step shows its gap, because most people want to fill it. */
  offered?: true;
  help: string;
  /** The values it can have, without quotes. */
  choices?: string[];
  /** As it could stand in the script: `$orders`, `"paid"`. */
  example?: string;
  /** What is taken when nothing is written; the bare value, as in `choices`. */
  default?: string;
  /** The language takes it as it is written: a text in quotes, or what else its `type` says, but no name and no calculation. */
  written?: true;
  /** It is the id of a Resource of one of these types. With none of them named, of any. */
  resource?: readonly string[];
}

export interface CatalogStep {
  /** `math.add` for a step of a module; `log`, or the `Step.kind`, for the language itself: `if`, `while`, `count`. See `entryOf`. */
  id: string;
  /** Its title in the add list: "Add numbers". */
  name: string;
  /** The bold words of its sentence: "Add". */
  verb: string;
  /** `math`; `core` for the language itself; `own` for a function of this workflow; `applet` for a tool of an installed Applet. */
  module: string;
  /** The heading in the add list. */
  group: string;
  /** The name of a Lucide icon. */
  icon: string;
  help: string;
  /** Other words people type when they look for it. */
  words: string[];
  /** A template; `parseTemplate` in `words.ts` reads it. */
  sentence: string;
  /** In the order of the script. */
  values: CatalogValue[];
  /** It takes any number of values: `min` are needed, `label` is the heading above them. `valueAt` describes each. */
  many?: { key: "arg"; min: number; label: string };
  /** Whether it gives something back that can get a name. */
  gives: boolean;
  /** A proposed name for that, without "$". */
  result?: string;
  /** What it gives back, in words. */
  returns?: string;
  /** It holds other steps. */
  block?: boolean;
  /** Not a step, but something else that is added in the same way. */
  adds?: "heading" | "note" | "function" | "event";
  /** Scripts that have it are read as before, but nobody is offered it any more. */
  isOld?: true;
  /** A second name for this step. The add list offers it only to who asks for it by name. */
  sameAs?: string;
  /** Of a tool of an Applet. */
  tool?: ToolFacts;
}

export interface Catalog {
  steps: CatalogStep[];
  byId: Map<string, CatalogStep>;
  /** For `find`: the steps in the order in which equal hits are shown, with their words cut up. */
  rows: Row[];
  /** What the steps say of the Resources. They are a part of the catalog, for what is drawn with it is drawn anew with another one. */
  resources?: ResourceNames;
}

export interface ResourceNames { nameOf(id: string): string | null; all: readonly { id: string; name: string; type: string }[] }
export const withResources = (catalog: Catalog, resources: ResourceNames): Catalog => ({ ...catalog, resources });

/** The description of the modules, as `nativeModules` of the editor's source has it. */
export type Modules = Record<string, { moduleMetadata?: unknown; functionMetadata?: Record<string, unknown> }>;

interface StepData {
  title?: string; summary?: string; example?: string; returnType?: string;
  parameters?: { name: string; dataType?: string; required?: boolean; variadic?: boolean; description?: string; default?: unknown; choices?: unknown[] }[];
}

/* -------------------------------------------------------- the language itself */

type Value = Omit<CatalogValue, "required"> & { required?: boolean };
/** A value of a step of the language. It is needed unless something else is said. */
const value = (key: string, label: string, type: ValueType, help: string, more: Partial<Value> = {}): Value => ({ key, label, type, help, ...more });
const maybe = { required: false } as const;
const asked = { required: false, offered: true } as const;
const fixed = { written: true } as const;

const ITEM = "The name the steps inside use for it";

/** Who answers. The names are those of the agents that are connected to these workflows now; see `setAgentNames`. */
let agentNames: string[] = [];
const AGENT: Value = { key: "agent", label: "Answered by", type: "text", required: false, offered: true, written: true, help: "The agent that gets the prompt", example: "\"Kai\"" };
Object.defineProperty(AGENT, "choices", { enumerable: true, get: () => (agentNames.length > 0 ? agentNames : undefined) });
/** The page says which agents there are. */
export const setAgentNames = (names: string[]): void => void (agentNames = names);

/** What is only known later, such as the names of the agents, is asked for each time: a plain copy would keep what it was. */
const needed = (one: Value): CatalogValue => Object.defineProperties({ required: true }, Object.getOwnPropertyDescriptors(one)) as CatalogValue;

type CoreStep = Omit<CatalogStep, "id" | "verb" | "module" | "group" | "words" | "values" | "gives"> & { words: string; values?: Value[] };

/** By heading, in the order of the add list. The key of a step is its kind; `default` is a way to write `set`. */
const CORE: readonly [group: string, steps: Record<string, CoreStep>][] = [
  ["Values", {
    set: {
      name: "Set a value", icon: "Variable", sentence: "*Set* {name} to {value}[, or to {fallback} if that is nothing or an empty text]", help: "Gives a name to a value, or a new value to a name.",
      words: "variable name = let var const assign store formula calculate",
      values: [value("name", "Name", "name", "How the other steps call the value", { example: "$total" }), value("value", "Value", "any", "A text, a number, a list, another name or a formula", { example: "0" }), value("fallback", "If empty", "any", "What to take when the value is nothing or an empty text. No, 0 and an empty list are kept", maybe)],
    },
    default: {
      name: "Set, only if empty", icon: "Variable", sentence: "*Set* {name} to {value} if it is nothing or an empty text", help: "Gives a value to a name that has none yet. A name that holds something keeps it, also when that is no, 0 or an empty list.",
      words: "default variable unless missing",
      values: [value("name", "Name", "name", "The name that may be empty", { example: "$rate" }), value("value", "Value", "any", "What it holds when it was empty", { example: "0.1" })],
    },
    remember: {
      name: "Remember", icon: "Bookmark", sentence: "*Remember* {key}[: {text}]", help: "Keeps a text under a name, for the model.", words: "memory store keep save",
      values: [value("key", "Name", "text", "Under which name it is kept", { ...fixed, example: "\"tax rate\"" }), value("text", "Text", "text", "What is kept", { ...asked, ...fixed })],
    },
    forget: { name: "Forget", icon: "Bookmark", sentence: "*Forget* {key}", help: "Removes what was remembered under a name.", words: "unremember memory remove delete", values: [value("key", "Name", "text", "The name it was kept under", { ...fixed, example: "\"tax rate\"" })] },
  }],
  ["Decide", {
    if: {
      name: "If", icon: "GitBranch", sentence: "*If* {cond}", help: "Does steps only when something is true, and other steps when it is not.", block: true,
      words: "else otherwise elseif when then decide choose condition case switch branch check",
      values: [value("cond", "Condition", "condition", "What has to be true. A name alone counts as yes, unless it is no, 0, nothing, an empty text or an empty list", { example: "$count > 0" })],
    },
  }],
  ["Repeat", {
    for: {
      name: "For each", icon: "Repeat", sentence: "*For each* {item} in {list}[, its place is {key}]", help: "Does the same steps for each item of a list.", block: true, words: "foreach loop repeat every all items",
      values: [value("item", "Item", "name", ITEM, { example: "$order" }), value("list", "List", "list", "The list to go through", { example: "$orders" }), value("key", "Place", "name", "A name for the number of the round. The first is 0", { ...maybe, example: "$i" })],
    },
    count: {
      name: "Count from one number to another", icon: "Repeat", sentence: "*Count* {item} from {from} to {to}[, by {by}]", help: "Does the same steps for each number. The last number is one of them.", block: true, words: "for loop repeat range numbers",
      values: [value("item", "Number", "name", ITEM, { example: "$i" }), value("from", "From", "number", "The first number", { example: "1" }), value("to", "To", "number", "The last number", { example: "10" }), value("by", "By", "number", "How far it is from one number to the next. Left empty: 1, or -1 when it counts down", { ...maybe, example: "2" })],
    },
    repeat: {
      name: "Repeat a number of times", icon: "Repeat", sentence: "*Repeat* {times} times/time", help: "Does the same steps several times.", block: true, words: "with loop again for", result: "result", returns: "What the last round gives",
      values: [value("times", "Times", "number", "How many times", { example: "3" })],
    },
    while: {
      name: "Repeat while", icon: "Repeat", sentence: "*Repeat while* {cond}", help: "Does the same steps again and again, as long as something is true.", block: true, words: "loop until as long",
      values: [value("cond", "Condition", "condition", "What has to be true for one more round. A name alone counts as yes, unless it is no, 0, nothing, an empty text or an empty list", { example: "$left > 0" })],
    },
  }],
  ["Together", {
    group: { name: "Do group", icon: "Box", sentence: "*Do group*", help: "Puts steps under one title.", block: true, words: "block box section", result: "result", returns: "What its last step gives, or what it returns" },
    together: { name: "At the same time", icon: "Layers", sentence: "*At the same time*", help: "Every way inside runs, not only one of them.", block: true, words: "together parallel lanes" },
    try: {
      name: "Try", icon: "Box", sentence: "*Try*", help: "When one of its steps fails, the workflow goes on with \"If it fails\".", block: true, words: "catch error fail exception do", result: "result", returns: "What its last step gives, or what it returns",
      values: [value("error", "Error", "name", "The name for what went wrong", { ...maybe, default: "$error", example: "$error" })],
    },
  }],
  ["People and agents", {
    ask: {
      name: "Ask", icon: "Bot", sentence: "*Ask* {question}[, by {agent}][, as {as}]", help: "Gives a prompt to an agent and saves what comes back.", words: "prompt question ai claude codex agent model gpt json generate summarize write think llm", result: "answer", returns: "What came back",
      values: [
        value("question", "Prompt", "text", "What the agent is told. A name such as $mail puts its value in", { ...fixed, example: "\"Write a short reply to this mail: $mail\"" }),
        AGENT,
        value("as", "Comes back as", "text", "The form of the answer: text, JSON, a number, or yes or no", { ...maybe, example: "json" }),
        value("like", "What it looks like", "object", "An example of the JSON. Its names have to come back", { ...maybe, example: "{\"name\": \"Ada\", \"amount\": 120}" }),
      ],
    },
    approve: {
      name: "Wait for approval", icon: "UserCheck", sentence: "*Wait* for approval {question}[: {detail}][, choosing from {choose}]", help: "Waits until a person allows it. The person can also choose where the steps inside work, such as the Docs to save in.", words: "approve allow confirm permission human choose pick select resource",
      values: [value("question", "Question", "text", "What the person allows", { ...fixed, example: "\"Send 3 invoices\"" }), value("detail", "Detail", "text", "What helps to decide", { ...maybe, ...fixed }), value("choose", "The person also chooses", "text", "A Resource of this kind, for the steps inside", { ...maybe, ...fixed, example: "\"docs\"" })],
    },
    think: {
      isOld: true, name: "Ask the model", icon: "Sparkles", sentence: "*Ask* the model[ {model}]: {text}", help: "Gives an instruction to the AI model and takes its answer.", words: "think ai llm prompt claude gpt generate summarize write", result: "answer", returns: "The answer of the model",
      values: [value("text", "Instruction", "text", "What the model should do, in your words", { example: "Write one friendly sentence about the day" }), value("model", "Model", "text", "Left empty: the model that is set for the workflow", { ...maybe, ...fixed, example: "\"fast\"" }), value("memory", "Memory", "text", "The name of a memory the model may use", { ...maybe, ...fixed, example: "\"orders\"" }), value("fallback", "Second model", "text", "The model to take when the first one does not answer", { ...maybe, ...fixed, example: "\"fast\"" }), value("observe", "Save its thinking as", "name", "A name for how the model came to its answer, when it tells it", { ...maybe, example: "$why" })],
    },
  }],
  ["Messages", {
    log: {
      name: "Log", icon: "ScrollText", sentence: "*Log* {each}", help: "Writes a line to the log of the run.", words: "write print say show message output console debug",
      values: [value("arg:0", "Value", "any", "A text, a number or a name", { example: "\"Orders loaded\"" })], many: { key: "arg", min: 1, label: "Values" },
    },
    emit: {
      name: "Send an event", icon: "Zap", sentence: "*Send* the event {event}[ with {all}]", help: "Starts everything that waits for this event.", words: "emit trigger fire signal notify",
      values: [value("event", "Event", "text", "The name of the event", { ...fixed, example: "\"orders.invoiced\"" }), value("arg:0", "Value", "any", "What goes along with the event", { ...maybe, example: "$summary" })], many: { key: "arg", min: 0, label: "Values" },
    },
  }],
  ["Finish", {
    return: { name: "Return", icon: "CornerDownLeft", sentence: "*Return*[ {value}]", help: "Ends here. A function gives the value back to the step that called it.", words: "end stop finish exit result give back", values: [value("value", "Value", "any", "What is given back", { ...asked, example: "$invoice" })] },
    break: { name: "Leave the loop", icon: "LogOut", sentence: "*Leave* the loop", help: "Goes on with the step after the loop.", words: "break stop end exit" },
    continue: { name: "Go to the next round", icon: "SkipForward", sentence: "*Go* to the next round", help: "Leaves out the rest of this round of the loop.", words: "continue skip loop" },
  }],
  ["Notes", {
    heading: { name: "Heading", icon: "Heading", sentence: "*Heading* {text}", help: "Names the steps that follow. It does nothing when the workflow runs.", words: "section title chapter comment #", adds: "heading", values: [value("text", "Text", "text", "What the heading says", { example: "Load the orders" })] },
    note: { name: "Note", icon: "StickyNote", sentence: "*Note* {text}", help: "Says something about one step. It does nothing when the workflow runs.", words: "comment remark explain #", adds: "note", values: [value("text", "Text", "text", "What the note says", { example: "The shop writes this file every night" })] },
  }],
  ["Parts", {
    def: { name: "New function", icon: "SquareFunction", sentence: "*New function* {name}", help: "Steps under one name, to use in several places.", words: "def define part subroutine reuse", adds: "function", values: [value("name", "Name", "name", "Letters, digits and _, no spaces", { example: "makeInvoice" })] },
    on: { name: "New event", icon: "Zap", sentence: "*New event* {event}", help: "Steps that run each time an event is sent.", words: "on when handler listen part happens", adds: "event", values: [value("event", "Event", "text", "The name of the event", { ...fixed, example: "\"orders.invoiced\"" })] },
    import: {
      name: "Use another file", icon: "PackageOpen", sentence: "*Use* {path}[ as {alias}]", help: "Takes in the functions of another file.", words: "import include require module library",
      values: [value("path", "File", "text", "The file to take in", { ...fixed, example: "\"prices\"" }), value("alias", "Name here", "name", "The name in front of its functions", { ...asked, example: "prices" })],
    },
  }],
];

/** What most workflows are made of. An empty search shows these first. */
const COMMON = ["set", "if", "for", "repeat", "log", "math.add", "string.concat", "array.length"];

/* ------------------------------------------------------------ the catalog */

export function makeCatalog(modules: Modules): Catalog {
  const steps: CatalogStep[] = CORE.flatMap(([group, part]) => Object.entries(part).map(([id, { words, values = [], ...rest }]): CatalogStep => ({
    id, module: "core", group, verb: verbOf(rest.sentence), words: words.split(" "),
    values: values.map(needed), gives: rest.result !== undefined, ...rest,
  })));
  for (const name of inOrder(Object.keys(modules), Object.keys(MODULES))) {
    const { moduleMetadata, functionMetadata = {} } = modules[name]!;
    const about = MODULES[name] ?? { group: (moduleMetadata as { title?: string } | undefined)?.title ?? name, icon: "Box" };
    const ids = inOrder(Object.keys(functionMetadata).map((word) => `${name}.${word}`), Object.keys(STEP_WORDS));
    for (const id of ids) steps.push(moduleStep(name, id, functionMetadata[id.slice(name.length + 1)] as StepData, about));
  }
  return catalogOf(steps);
}

/** The names in the order of the words; those nobody wrote words for come last. */
function inOrder(names: string[], order: string[]): string[] {
  const place = new Map(order.map((name, at) => [name, at]));
  return names.sort((a, b) => (place.get(a) ?? order.length) - (place.get(b) ?? order.length));
}

/** The catalog together with the functions of this workflow. Their values have the names the function gives them, and their `id` begins with "own:", for a function may be called `count` or `group`. Of two with one name the later one counts, and one with the name of a step of the language can not be called. */
export function withFunctions(catalog: Catalog, functions: readonly { name: string; params: readonly string[]; help?: string }[]): Catalog {
  const reached = functions.filter(({ name }, at) => !isBuiltIn(name) && functions.findLastIndex((one) => one.name === name) === at);
  const own = reached.map(({ name, params, help }): CatalogStep => ({
    id: `own:${name}`, name, verb: name, module: "own", group: "Your functions", icon: "SquareFunction", help: help || "A function of this workflow.", words: ["function"],
    sentence: [`*${name}*`, ...params.map((_, i) => `{${i}}`)].join(" "), gives: true, result: "result",
    values: params.map((param, i) => ({ key: `arg:${i}`, label: param.replace(/^\$/, ""), type: "any", required: true, help: "" })),
  }));
  const from = (core: boolean) => catalog.steps.filter((step) => step.module !== "own" && (step.module === "core") === core);
  return { ...catalogOf([...from(true), ...own, ...from(false)]), ...(catalog.resources ? { resources: catalog.resources } : {}) };
}

/** The catalog with these tools of Applets in the place of those it had. */
export const withTools = (catalog: Catalog, tools: readonly CatalogStep[]): Catalog => catalogOf([...catalog.steps.filter((step) => step.module !== "applet"), ...tools]);

/** The entry for a step of a script; null when there is none, and the step has to be shown with its own words. */
export function entryOf(catalog: Catalog, step: Pick<Step, "kind" | "name" | "form">): CatalogStep | null {
  if (step.kind !== "call") return catalog.byId.get(step.kind === "set" && step.form === "default" ? "default" : step.kind) ?? null;
  const own = catalog.byId.get(`own:${step.name}`);
  // `count 3` calls something, and is not the block that counts: of the language itself only `log` is a call.
  return own ?? (step.name === "log" || step.name.includes(".") ? catalog.byId.get(step.name) : undefined) ?? null;
}

/** What is known about the value with this key, also for the seventh number of an "Add". */
export function valueAt(step: CatalogStep, key: string): CatalogValue | null {
  const exact = step.values.find((one) => one.key === key);
  if (exact || !step.many || !/^arg:\d+$/.test(key)) return exact ?? null;
  const { default: _, example: __, offered: ___, ...last } = step.values.findLast((one) => one.key.startsWith("arg:"))!;
  return { ...last, key, required: false };
}

/** The keys of the values a new step shows a gap for: what it needs, and what most people want to fill. */
export const gapsOf = (step: CatalogStep): string[] => step.values.filter((one) => one.required || one.offered).map((one) => one.key);

/* ------------------------------------------------------- a step of a module */

function moduleStep(module: string, id: string, data: StepData, { group, icon }: { group: string; icon: string }): CatalogStep {
  const said = STEP_WORDS[id] ?? plainWords(data, id.slice(module.length + 1));
  const parameters = data.parameters ?? [];
  const examples = splitValues((data.example ?? "").replace(/^\S+\s*/, ""));
  const values = parameters.flatMap((parameter, at): CatalogValue[] => {
    const [label, help, more] = said.values[at] ?? [plainLabel(parameter.name), parameter.description ?? ""];
    // A step for any number of values gets as many fields as it needs, and one to begin with.
    const times = parameter.variadic ? Math.max(said.many?.min ?? 1, 1) : 1;
    return Array.from({ length: times }, (_, i) => ({
      key: `arg:${at + i}`, label, type: typeOf(parameter.dataType), required: parameter.required === true, help,
      ...(parameter.choices ? { choices: parameter.choices.map(String) } : {}),
      ...(examples[at + i] !== undefined ? { example: examples[at + i] } : {}),
      ...(parameter.default !== undefined ? { default: String(parameter.default) } : {}),
      ...more,
    }));
  });
  const variadic = parameters.some((parameter) => parameter.variadic);
  const gives = data.returnType !== "null";
  return {
    id, name: said.name, verb: verbOf(said.sentence), module, group, icon, help: said.help, words: said.words.split(" ").filter(Boolean), sentence: said.sentence, values,
    ...(variadic ? { many: { key: "arg" as const, ...(said.many ?? { min: 1, label: "Values" }) } } : {}),
    gives, ...(gives ? { result: said.result ?? "result", returns: said.returns ?? RETURNS[typeOf(data.returnType)] } : {}),
    ...(said.sameAs ? { sameAs: said.sameAs } : {}),
  };
}

/** For a step that came later than these words: its title, then its values as they are. True, if not nice. */
function plainWords(data: StepData, word: string): StepWords {
  const name = (data.title ?? "").replace(/[[\](){}*|/]/g, " ").replace(/\s+/g, " ").trim() || plainLabel(word);
  const values = data.parameters ?? [];
  const places = values.map((one, at) => (one.variadic ? "{each}" : one.required ? `{${at}}` : `[{${at}}]`));
  return { name, sentence: [`*${name}*`, ...places].join(" "), help: data.summary ?? "", values: values.map((one): ValueWords => [plainLabel(one.name), one.description ?? ""]), words: "" };
}

/** `expectedType` as "Expected type". */
export const plainLabel = (name: string): string => {
  const words = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/_/g, " ").toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const verbOf = (sentence: string): string => { const first = parseTemplate(sentence)[0]; return first?.kind === "verb" ? first.text : ""; };

const RETURNS: Record<ValueType, string> = { text: "A text", number: "A number", flag: "Yes or no", list: "A list", object: "An object", any: "A value", name: "A name", condition: "Yes or no", date: "A date" };

function typeOf(dataType = "any"): ValueType {
  if (dataType === "array" || dataType.endsWith("[]")) return "list";
  return ({ string: "text", int: "number", number: "number", bool: "flag", boolean: "flag", object: "object" } as Record<string, ValueType>)[dataType] ?? "any";
}

/** The values of an example, as they stand in the script: cut at the spaces that are not inside of quotes or brackets. */
function splitValues(text: string): string[] {
  const out: string[] = [];
  let word = "", depth = 0, quote = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === " " && !quote && depth === 0) { if (word) out.push(word); word = ""; continue; }
    word += c;
    if (quote) { if (c === "\\") word += text[++i] ?? ""; else if (c === quote) quote = ""; }
    else if (c === "\"" || c === "'") quote = c;
    else if ("[{(".includes(c)) depth++;
    else if ("]})".includes(c)) depth--;
  }
  return word ? [...out, word] : out;
}

/* ----------------------------------------------------------------- finding */

interface Row { step: CatalogStep; title: string; /** What each word of the step is worth as a hit: less is better. */ whole: Map<string, number>; begins: [string, number][] }

function catalogOf(steps: CatalogStep[]): Catalog {
  const byId = new Map(steps.map((step) => [step.id, step]));
  const first = COMMON.flatMap((id) => byId.get(id) ?? []);
  return { steps, byId, rows: [...first, ...steps.filter((step) => !first.includes(step))].map(rowOf) };
}

const cut = (text: string): string[] => text.toLowerCase().split(/[\s,:()]+/).filter(Boolean);

function rowOf(step: CatalogStep): Row {
  const whole = new Map<string, number>();
  const begins = new Map<string, number>();
  const put = (words: string[], exact: number, begin: number) => {
    for (const word of words) {
      whole.set(word, Math.min(whole.get(word) ?? 99, exact));
      begins.set(word, Math.min(begins.get(word) ?? 99, begin));
    }
  };
  const [head, ...rest] = cut(step.name);
  put([head!], 1, 3);
  put(rest, 2, 4);
  const code = step.id.toLowerCase();
  if (code.includes(".")) put([code], 0, 5);
  // The word of the language itself counts as much as the first word of the name: `together`.
  put([code.slice(code.search(/[.:]/) + 1)], step.module === "core" ? 1 : 2, 5);
  put(step.words.map((word) => word.toLowerCase()), 2, 6);
  // The sentence without its signs: `{0}` and brackets are not words.
  put(cut(step.sentence.replace(/\{[^}]*\}|[*[\]|/]/g, " ")), 4, 6);
  put([step.module, ...cut(step.group)], 7, 8);
  return { step, title: step.name.toLowerCase(), whole, begins: [...begins] };
}

/**
 * The steps for what was typed, the best first. Every word of it has to be, or to begin, a word of
 * the step: of its name, its sentence, its other words, its group or its name in the script.
 * Nothing typed gives everything, the common steps first.
 */
export function find(catalog: Catalog, query: string): CatalogStep[] {
  const text = query.trim().toLowerCase().replace(/\s+/g, " ");
  const words = text ? text.split(" ") : [];
  const hits = catalog.rows.flatMap((row, at) => {
    if (row.step.isOld) return [];
    let worth = 0;
    for (const word of words) worth += costOf(row, word);
    return worth === Infinity ? [] : [{ step: row.step, at, worth: row.title === text ? -1 : worth }];
  });
  if (words.length) hits.sort((a, b) => a.worth - b.worth || a.at - b.at);
  // Two rows that say the same thing leave a person guessing; the second name is there for who types it.
  const shown = new Set(hits.map((hit) => hit.step.id));
  return hits.filter(({ step }) => !step.sameAs || !shown.has(step.sameAs)).map((hit) => hit.step);
}

function costOf(row: Row, word: string): number {
  let best = row.whole.get(word) ?? Infinity;
  for (const [begin, worth] of row.begins) if (worth < best && begin.startsWith(word)) best = worth;
  return best;
}

/** The steps an empty add list begins with. */
export const common = (catalog: Catalog): CatalogStep[] => COMMON.flatMap((id) => catalog.byId.get(id) ?? []);
