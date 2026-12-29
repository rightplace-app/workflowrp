import assert from "node:assert/strict";
import { test } from "node:test";
import { catalog } from "../canvas/layout/layout-testing.ts";
import { readScript, walk } from "../canvas/model/read.ts";
import type { Ctx } from "../canvas/model/sentence.ts";
import { chosenSteps } from "./chosen-steps.ts";
import { stepsContext } from "./copy-context.ts";

const TEXT = 'set $total = 5\n\n# What it costs\nmath.add $total 1 into $sum\nif $sum > 3\n  log "much"\nendif\nlog $sum\n';
const script = readScript(TEXT);
const ctx: Ctx = { script, catalog, title: "Prices" };
const idsOf = ({ parts }: typeof script): string[] => {
  const ids: string[] = [];
  walk(parts[0], (step) => void ids.push(step.id));
  return ids;
};
const ids = idsOf(script);
const place = { resourceId: "res", projectId: "pro" };

test("the chosen steps with their numbers, lines and script", () => {
  const chosen = chosenSteps(ctx, "main", [ids[1], ids[2], ids[3]])!;
  assert.equal(chosen.script, '# What it costs\nmath.add $total 1 into $sum\nif $sum > 3\n  log "much"\nendif\n');
  assert.deepEqual(chosen.steps.map(({ number, lines }) => [number, lines.from, lines.to]), [[2, 3, 4], [3, 5, 7]]);
  assert.match(chosen.steps[0].words, /^Add 1 to \$total/);
  assert.equal(chosen.title, "steps 2 and 3");
  assert.equal(chosenSteps(ctx, "main", [ids[0], ids[4]])!.title, "2 steps");
  assert.equal(chosenSteps(ctx, "main", [ids[4]])!.title, "step 5");
  assert.equal(chosenSteps(ctx, "main", ["new-1"]), null);
});

test("a context for steps says which they are and how to change the workflow", () => {
  const made = stepsContext(place, { id: "wf", name: "Prices" }, chosenSteps(ctx, "main", [ids[1]])!);
  assert.equal(made.kind, "workflow.steps");
  assert.equal(made.title, "step 2 of Prices");
  assert.match(made.text, /^A step the person chose in main/);
  assert.match(made.text, /- step 2, lines 3 to 4: Add 1 to \$total/);
  assert.match(made.text, /```\n# What it costs\nmath\.add \$total 1 into \$sum\n```/);
  assert.match(made.text, /workflow\.update --resource res --set-str id=wf --set-file script=<file>/);
});

test("a long script is cut between two lines, and all of it fits into a context", () => {
  const long = readScript(Array.from({ length: 2000 }, (_, at) => `log "한글 ${at}"`).join("\n") + "\n");
  const chosen = chosenSteps({ script: long, catalog, title: "Long" }, "main", idsOf(long))!;
  const { text } = stepsContext(place, { id: "wf", name: "Long" }, chosen);
  assert.ok(new TextEncoder().encode(text).length < 16 * 1024);
  assert.match(text, /- and 1960 more/);
  assert.match(text, /Their script, the beginning of it:/);
  assert.match(text, /log "한글 \d+"\n```/);
  assert.equal(text.includes("\uFFFD"), false);
});
