/**
 * The steps from far away. Below 70% nobody can read a card that gets smaller with the canvas. So from
 * there on a card is one line: its icon and its sentence at the normal size of the text, as wide as its way
 * has room. The boxes stand where they always do, only closer together.
 *
 * What is drawn here has the same classes and marks for the pointer as the large cards (`press.ts`), so a
 * press, a drag, the box and the menus work on it without knowing. Values are not typed here: one goes to
 * 100% for that.
 */
import { memo } from "react";
import type { CSSProperties } from "react";
import { INSIDE } from "../../../lib/run/words.ts";
import { roomOnScreen, SHORT_PAD, SHORT_SIGN, shortDraft, shortLetters, shortText, shortWidth, shortWords } from "../../layout/far-short.ts";
import type { ShortWords } from "../../layout/far-short.ts";
import { cutText } from "../../layout/wrap.ts";
import type { Box, FoldedBox, FootBox, Layout, SetBox, WayBox } from "../../layout/types.ts";
import { partSentence, say } from "../../model/sentence.ts";
import type { Ctx } from "../../model/sentence.ts";
import type { Part } from "../../model/types.ts";
import type { Unfinished } from "../../state/types.ts";
import { foundInside, hitsInside } from "../hits.ts";
import type { Hits, HitUse } from "../hits.ts";
import { Icon } from "../Icon.tsx";
import { WrongPlace } from "../Problem.tsx";
import type { WrongPlaceProps } from "../Problem.tsx";
import { useZoom } from "./camera-store.ts";
import type { CameraStore } from "./camera-store.ts";
import { useDesk } from "./context.ts";
import { classes, isSameItem, itemOf } from "./item.ts";
import type { Failure, ItemProps } from "./item.ts";
import type { Marked } from "./marks.ts";
import { Bad } from "./Signs.tsx";
import { Add, Section } from "./Small.tsx";

/** What the canvas knows of a step besides its box. */
export type ShortState = Omit<ItemProps<Box>, "box">;

export interface ShortProps {
  boxes: readonly Box[];
  layout: Layout;
  ctx: Ctx;
  part: Part;
  unfinished: readonly Unfinished[];
  camera: CameraStore;
  hits: Hits | null;
  /** `row`: the step of a "Set" card. */
  stateOf(box: Box, row?: SetBox["rows"][number]): ShortState;
  failureOf(id: string, isFolded?: boolean): Failure;
}

const TO_FIX = "Something inside needs to be fixed";

/** No line of text is lower than this. */
const LOW = 20, HEAD = 18;

/** Where something stands, in pixels of the screen, on whole ones: so its text and its border are sharp. */
const placeOf = ({ x, y, w, h }: { x: number; y: number; w: number; h: number }, zoom: number) => {
  const [left, top] = [Math.round(x * zoom), Math.round(y * zoom)];
  return { left, top, width: Math.round((x + w) * zoom) - left, height: Math.round((y + h) * zoom) - top };
};

/** "made", "read", "both": how it is filled. Of words that were looked for it only says that they are there, as "read" does. */
export const lookOfUse = (use: HitUse | undefined): string => (use === "words" ? "read" : use ?? "");
/** Without a search the steps that make what the chosen one reads, and that read what it makes, have a thin line around them: the chosen one is the only one that is filled. */
const useOf = (hits: Hits | null, id: string, { made, read }: Marked): string => (hits ? lookOfUse(hits.uses.get(id)) : made || read ? "near" : "");

/** The frames alone: they lie below the lines. */
export function ShortFrames({ boxes, camera, isLit }: { boxes: readonly Box[]; camera: CameraStore; isLit(id: string): boolean }) {
  const zoom = useZoom(camera);
  return boxes.map((box) => box.kind === "frame" && (
    <div
      key={box.id} className={classes("wf-frame wf-short-frame", box.state && `wf-frame--${box.state}`, isLit(box.id) && "wf-frame--chosen")}
      style={{ ...placeOf(box, zoom), "--wf-depth": box.depth + 1 } as CSSProperties} data-step={box.id} aria-hidden="true"
    />
  ));
}

/** Where the script goes wrong. The words keep their size, as all words do here. In a block that got smaller they would cover its last step, so they always stand below it. */
export function ShortWrong({ area, camera, ...wrong }: WrongPlaceProps & { camera: CameraStore }) {
  const zoom = useZoom(camera);
  const { left, top, width, height } = placeOf(area, zoom);
  return <WrongPlace {...wrong} hasFoot area={{ x: left, y: top, w: width, h: height }} />;
}

export function Short({ boxes, layout, ctx, part, unfinished, camera, hits, stateOf, failureOf }: ShortProps) {
  const zoom = useZoom(camera);
  const { measure } = useDesk();

  /** A line with an icon: as wide as its words, as far as there is room, in the middle of where it stands. `id`: the step that says them. */
  const cardOf = (box: Box, words: ShortWords, pad: number, whole: boolean, id = box.id) => {
    // Only what has the name that is looked for may end with it.
    const find = hits?.uses.has(id) ? hits.name : null;
    const place = placeOf(box, zoom);
    const width = Math.round(shortWidth(layout, box, words.text, pad, zoom, whole, measure));
    return { text: shortText(words, find, width - pad, measure), place: { ...place, left: Math.round(place.left + (place.width - width) / 2), width, height: Math.max(LOW, place.height) } };
  };
  const draftOf = (id: string) => unfinished.find((one) => one.id === id);

  return boxes.map((box) => {
    const key = `${box.kind} ${box.id}`;
    switch (box.kind) {
      case "card": case "folded": case "frame": {
        if (box.kind === "folded" && box.way) return <ShortWayFolded key={key} box={box} {...cardOf(box, { text: box.words.full, icon: "Box", result: null }, SHORT_PAD + COUNT + SHORT_SIGN, false)} count={box.step ? hitsInside(box.step, box.way.id, hits) : 0} {...failureOf(box.id, true)} />;
        const draft = box.step ? undefined : draftOf(box.id);
        const isStart = box.kind === "card" && box.shape === "start";
        const words: ShortWords = box.step ? shortWords(box.step, ctx) : draft ? shortDraft(draft, ctx) : isStart ? { text: say(partSentence(part, ctx).atoms), icon: box.icon, result: null } : { text: "", icon: box.icon, result: null };
        const state = stateOf(box);
        const count = box.kind === "folded" && box.step ? hitsInside(box.step, null, hits) : 0;
        const fix = box.fix?.text ?? (box.kind !== "card" && box.sign ? TO_FIX : "");
        const pad = SHORT_PAD + signsOf(state, fix) * SHORT_SIGN + (count > 0 ? COUNT : 0) + (box.kind === "card" ? 0 : FOLD);
        const head = headOf(placeOf(box, zoom), Math.max(HEAD, Math.round(box.kind === "frame" ? box.head * zoom : 0)));
        const { text, place } = box.kind === "frame" ? { text: shortLetters(words.text, head.width - pad + 4, measure), place: head } : cardOf(box, words, pad, state.chosen && hits !== null);
        return (
          <ShortCard
            key={key} id={box.id} kind={box.kind === "card" ? box.shape : box.kind} icon={words.icon} text={text} place={place} depth={box.depth} look={box.state}
            use={useOf(hits, box.id, state.marked)} state={state} fix={fix} count={count}
          />
        );
      }
      case "set": {
        const rows = box.rows.map((row) => {
          const state = stateOf(box, row);
          return { id: row.id, ...state, use: useOf(hits, row.id, state.marked) };
        });
        // Of several steps on one card the one that is chosen, or the only one that is found, says its own sentence.
        const only = rows.filter((row) => row.chosen);
        const found = hits ? rows.filter((row) => row.use !== "") : [];
        const said = (only.length === 1 ? only : found.length === 1 ? found : []).at(0)?.id;
        const row = box.rows.find((one) => one.id === said);
        const words = row ? shortWords(row.step, ctx) : { text: box.title, icon: "Variable", result: null };
        const fix = box.rows.find((one) => one.fix)?.fix ?? "";
        // One sign for all rows: the tooltip of the row says which it is.
        const state = { failed: rows.find((one) => one.failed)?.failed ?? "", inside: false, unsaved: rows.find((one) => one.unsaved)?.unsaved ?? "", news: rows.find((one) => one.news)?.news ?? null };
        const { text, place } = cardOf(box, words, SHORT_PAD + signsOf(state, fix) * SHORT_SIGN, only.length === 1 && hits !== null, said);
        return <ShortSet key={key} text={text} place={place} depth={box.depth} look={box.state} rows={rows} use={rows.find((one) => one.id === said)?.use || rows.find((one) => one.use !== "")?.use || ""} fix={fix} state={state} />;
      }
      case "way": case "foot": {
        const text = (box.kind === "way" && box.full) || say(box.lines.flatMap((line) => line.words));
        const room = Math.min(150, (box.kind === "way" ? box.room : 300) * zoom - 2);
        const width = Math.round(Math.min(room, Math.ceil(measure(text, false)) + 16));
        const { left, top, width: wide, height } = placeOf(box, zoom);
        return <ShortWay key={key} box={box} text={text} place={{ left: Math.round(left + (wide - width) / 2), top: Math.round(top + height / 2 - 9), width, height: 18 }} />;
      }
      case "section": {
        const { chosen, aloud } = stateOf(box);
        const all = box.full ?? box.text;
        // Nothing stands beside a heading in no block. It is as long as at 100%, where all of it is in sight.
        const most = box.depth === 0 ? box.text : all;
        // As at 100% it ends where its way ends. There the next way has a heading, too.
        const room = Math.max(24, roomOnScreen(layout, box, zoom) - 20);
        const text = measure(most, true) > room ? cutText(all, room, true, measure) : most;
        const [middle, width] = [(box.x + box.w / 2) * zoom, Math.ceil(measure(text, true)) + 8];
        return <Section key={key} box={{ ...box, text, full: all, x: Math.round(middle - width / 2), y: Math.round((box.y + box.h / 2) * zoom) - 11, w: width }} chosen={chosen} aloud={aloud} />;
      }
      case "add": {
        const { left, top, width, height } = placeOf(box, zoom);
        return <Add key={key} box={{ ...box, x: left, y: top, w: width, h: Math.max(HEAD, height), text: width > measure(box.text, false) + 34 ? box.text : "" }} />;
      }
      // Beside a chosen block there is no room for a word, and a new step is written at 100%.
      default: return null;
    }
  });
}

/** The arrow that folds, and the number of hits inside. */
const FOLD = 20, COUNT = 26;

type Place = { left: number; top: number; width: number; height: number };
const headOf = ({ left, top, width }: Place, height: number): Place => ({ left, top, width, height });

/** So many signs stand at its right end. */
const signsOf = ({ failed, inside, unsaved, news }: Failure, fix: string): number => (failed || inside || unsaved || fix ? 1 : 0) + (news ? 1 : 0);

interface CardProps {
  id: string;
  kind: string;
  icon: string;
  text: string;
  place: Place;
  depth: number;
  /** Not finished, turned off, never reached. */
  look: string;
  /** What it has to do with the name that is looked for. */
  use: string;
  /** Not "step": of a thing with this name `isSameItem` compares only the id. */
  state: ShortState;
  fix: string;
  /** So many hits stand inside, where nobody sees them. */
  count: number;
}

const ShortCard = memo(function ShortCard({ id, kind, icon, text, place, depth, look, use, state, fix, count }: CardProps) {
  const isHead = kind === "frame";
  const isFolded = kind === "folded";
  const { chosen, ghost, label, aloud, marked, failed, inside, unsaved, news } = state;
  const tip = [marked.tip ?? label, news?.tip, unsaved, failed || (inside && INSIDE), fix].filter(Boolean).join("\n");
  return (
    <>
      {isFolded && <div className="wf-edge" style={{ left: place.left + 5, top: place.top + place.height, width: place.width - 10 }} aria-hidden="true" />}
      <div
        className={classes(isHead ? "wf-frame__head wf-short wf-short--head" : "wf-card wf-short", kind === "start" && "wf-card--start", look && `wf-card--${look}`, use && `wf-short--${use}`, failed && "wf-card--failed", chosen && (isHead ? "wf-frame__head--chosen" : "wf-card--chosen"), ghost && "wf-card--ghost")}
        style={place} {...itemOf(id, { chosen, label, aloud: count > 0 ? `${aloud}, ${foundInside(count)}` : aloud, depth })} title={tip} aria-expanded={isHead ? true : isFolded ? false : undefined}
      >
        <Icon name={icon} size={13} />
        <span className="wf-short__text">{text}</span>
        {count > 0 && <Count count={count} />}
        <SignsOf state={state} fix={fix} />
        {(isHead || isFolded) && <Fold id={id} folded={isFolded} />}
      </div>
    </>
  );
}, isSameItem);

const Count = ({ count }: { count: number }) => <span className="wf-short__count" title={foundInside(count)}>{count}</span>;

const SignsOf = ({ state: { failed, inside, unsaved, news }, fix }: { state: Failure; fix: string }) => (
  <>
    {news && <span className="wf-short__news"><Icon name="Bot" size={13} /></span>}
    {failed || inside || unsaved ? <Bad failed={failed} inside={inside ? INSIDE : ""} unsaved={unsaved} /> : fix && <span className="wf-warn"><Icon name="TriangleAlert" size={14} /></span>}
  </>
);

function Fold({ id, folded }: { id: string; folded: boolean }) {
  const { editor, hold } = useDesk();
  const press = () => {
    hold(id);
    if (folded) editor.unfold(id);
    else editor.fold(id);
  };
  return <button type="button" className="wf-short__fold" tabIndex={-1} title={folded ? "Open" : "Fold"} aria-label={folded ? "Open" : "Fold"} data-own onClick={press}><Icon name={folded ? "ChevronRight" : "ChevronDown"} size={13} /></button>;
}

/** Each step of the card has its part of it for the pointer, though only one line is written. */
const ShortSet = memo(function ShortSet({ text, place, depth, look, rows, use, fix, state }: Pick<CardProps, "text" | "place" | "depth" | "look" | "use" | "fix"> & { rows: (ShortState & { id: string })[]; state: Failure }) {
  const high = (place.height - 2) / rows.length;
  return (
    <div className={classes("wf-card wf-short", look && `wf-card--${look}`, use && `wf-short--${use}`, state.failed && "wf-card--failed")} style={place} role="none">
      {rows.map(({ id, chosen, ghost, label, aloud, failed, unsaved, news }, index) => (
        <div key={id} className={classes("wf-set__row wf-short__row", chosen && "wf-set__row--chosen", ghost && "wf-set__row--ghost")} style={{ top: index * high, height: high }} {...itemOf(id, { chosen, label, aloud, depth })} title={[label, news?.tip, unsaved, failed].filter(Boolean).join("\n")} />
      ))}
      <Icon name="Variable" size={13} />
      <span className="wf-short__text">{text}</span>
      <SignsOf state={state} fix={fix} />
    </div>
  );
}, isSameItem);

/** The label of a way. A press folds it, as at 100%. */
const ShortWay = memo(function ShortWay({ box, text, place }: { box: WayBox | FootBox; text: string; place: Place }) {
  const { editor, hold } = useDesk();
  if (box.kind === "foot") return <div className="wf-way wf-way--foot wf-short-way" style={place} title={text} aria-hidden="true">{text}</div>;
  const press = () => {
    hold(box.id);
    if (box.folded) editor.unfold(box.id);
    else editor.fold(box.id);
  };
  const title = `${box.folded ? "Open" : "Fold"} this way`;
  return <div className="wf-way wf-short-way" style={place} title={`${text}\n${title}`} role="button" aria-expanded={!box.folded} aria-label={`${title}: ${text}`} data-way={box.id} onClick={press}>{text}</div>;
}, isSameItem);

const ShortWayFolded = memo(function ShortWayFolded({ box, text, place, count, ...state }: { box: FoldedBox; text: string; place: Place; count: number } & Failure) {
  const { editor, hold } = useDesk();
  const open = () => {
    hold(box.id);
    editor.unfold(box.id);
  };
  return (
    <button type="button" className="wf-card wf-card--way wf-short" style={place} tabIndex={-1} data-own data-way={box.id} title={[box.words.full, state.news?.tip, state.unsaved, "Open this way"].filter(Boolean).join("\n")} aria-label={[`Open this way: ${box.words.full}`, count > 0 && foundInside(count), state.news?.tip, state.unsaved, state.inside && INSIDE, box.sign && TO_FIX].filter(Boolean).join(", ")} onClick={open}>
      <span className="wf-short__text">{text}</span>
      {count > 0 && <Count count={count} />}
      <SignsOf state={state} fix={box.sign ? TO_FIX : ""} />
      <Icon name="ChevronRight" size={13} />
    </button>
  );
}, isSameItem);
