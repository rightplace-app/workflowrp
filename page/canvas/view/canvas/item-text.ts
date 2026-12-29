/**
 * What a step is called when it is read aloud: its sentence, then in words everything the picture says
 * with a border, a colour or a sign, and its place. "Multiply $order.total by 0.1, gives $tax, step 3 of 19".
 */
import { numbersOf } from "../../model/names.ts";
import { countSteps } from "../../model/read.ts";
import { partSentence, sentence, tell } from "../../model/sentence.ts";
import type { Ctx } from "../../model/sentence.ts";
import type { Part, Step } from "../../model/types.ts";
import type { Box, TextLine } from "../../layout/types.ts";
import { NO_FAILURE } from "./item.ts";
import type { Failure } from "./item.ts";
import type { Marked } from "./marks.ts";

const STATES = { "": "", unfinished: "not finished yet", off: "turned off", never: "never reached" };

const written = (lines: readonly TextLine[]): string => lines.flatMap((line) => line.words).map((word) => word.full ?? word.s).join(" ");

const names = (all: string): string => all.trim().split(" ").join(" and ");

/** Its sentence alone, as the step list and other programs name it. */
export function labelOfStep(step: Step, ctx: Ctx): string {
  const said = sentence(step, ctx);
  const title = step.marks.find((mark) => mark.name === "title")?.text;
  return title ? `${title}: ${tell(said)}` : tell(said);
}

export function labelOfBox(box: Box, ctx: Ctx, part: Part): string {
  if (box.kind === "section") return box.full ?? box.text;
  if ((box.kind === "card" || box.kind === "frame" || box.kind === "folded") && box.step) return labelOfStep(box.step, ctx);
  if (box.kind === "card" && box.shape === "start") return tell(partSentence(part, ctx));
  return "lines" in box ? written(box.lines) : "";
}

/** `row`: the step of a "Set" card that is meant. */
export function readAloud(box: Box, ctx: Ctx, part: Part, marked: Marked, row?: { id: string; step: Step; fix: string | null }, { failed, inside, news, unsaved }: Failure = NO_FAILURE): string {
  const parts = [row ? labelOfStep(row.step, ctx) : labelOfBox(box, ctx, part)];
  if (box.kind === "section") return `Heading: ${parts[0]}`;
  if (box.kind === "card" && box.result) parts.push(`gives ${box.result.word.full ?? box.result.word.s}`);
  if (box.kind === "frame" && box.count) parts.push(`${box.count} inside`);
  if (box.kind === "folded") parts.push(`folded, ${box.words.full}`);
  if ("state" in box && box.state) parts.push(STATES[box.state]);
  if (news) parts.push(news.tip);
  if (unsaved) parts.push(unsaved.replace(/\.?\n/g, ", ").replace(/\.$/, ""));
  if (failed) parts.push(`failed in the last run: ${failed.replace(/\.$/, "")}`);
  else if (inside) parts.push("a step inside failed in the last run");
  if (marked.made) parts.push(`makes ${names(marked.made)} for the chosen step`);
  if (marked.read) parts.push(`reads ${names(marked.read)} of the chosen step`);
  const fix = row ? row.fix : "fix" in box ? box.fix?.text : null;
  if (fix) parts.push(`to do: ${fix.replace(/\.$/, "")}`);
  else if ("sign" in box && box.sign) parts.push("something inside needs to be fixed");
  const number = numbersOf(ctx.script).get(row?.id ?? box.id);
  if (number !== undefined) parts.push(`step ${number} of ${countSteps(part)}`);
  return parts.join(", ");
}
