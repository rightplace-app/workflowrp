// What the backend's `outline` has to answer. The backend is Rust and has the
// rules of the canvas's reader once more, so both are held against the same
// scripts. This file asks the reader, and writes its answers down:
//
//   node --experimental-strip-types page/lib/workflow-outline-cases.ts
//     brings the fixtures up to date after a rule of the reader has changed,
//     or a script was added to them. Look at the difference before you keep it.
//
//   node --experimental-strip-types page/lib/workflow-outline-cases.ts <out.json> [<scripts.json>] [<seed>]
//     writes many more, put together by chance and damaged; from the second file
//     every `script`, too. Then, in backend/: OUTLINE_CASES=<out.json> cargo test outline
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { readScript } from "../canvas/model/read.ts";
import { partsOf } from "./workflow-parts.ts";

export const FIXTURES = new URL("../../backend/src/outline-fixtures.json", import.meta.url);

export interface Case { name: string; script: string; parts: { kind: string; name: string; line: number; steps: number }[] }

/** The outline counts under "main" every step of the script, and a function or an event as one more. The page tells the steps of each part. */
export function shown(script: string): Case["parts"] {
  const parts = partsOf(readScript(script));
  const all = parts.reduce((sum, { kind, steps }) => sum + steps! + (kind === "main" ? 0 : 1), 0);
  return parts.map(({ kind, label, line, steps }) => ({ kind, name: kind === "event" ? label.slice("on ".length) : label, line: line!, steps: kind === "main" ? all : steps! }));
}

/** Lines that the reader looks at closely, most of them right and some not. */
const LINES = `
if $a > 1|if $a then|if $a then log 1|if $a then log 1 else log 2|if $a then if $b then log 1 else log 2 else log 3|if $a # why|elseif $b|elseif $b then|elseif $b then log 2
else|else log 3|else if $c|else then log 1|else do|else def inner|endif|endif log 1|endif # done|iftrue log 1|iffalse|iftrue if $a then log 2
for $x in $list|for $x in $list key $i|for $x in $list key|for $i from 1 to 10 by 2|for $i from 1|for $i of $list|for|endfor|while $a < 3|while|endwhile
repeat 3|repeat 3 with $i|repeat ($a + 1) with|repeat 3 into $r|endrepeat|do|do $a $b into $x|do catch $e|do "Title"|do "Title" $a as|do into|do 5|enddo|enddo log
catch $e|catch|catch $e log 1|catch 5|endcatch|together|together now|endtogether|with $x|with|endwith
array.each $list with $x|array.map($list) with $x, $y|array.map $list with $x $i into $out|array.map $list with $x as|$out = array.map $list with $x|set $out as array.map($list) with $x|set $out array.map $list with
set $a [0] f with $x|$a = 5 with $x|log a b, with $x|log a, b with $x|http.get url="u" with $r|$r = http.get url="u" with $r|return f with $x|not f with $x|key.x with $a|key $a with $b|f into $x with $y|f(1 2, $n=3) into $r["a b"] with
f ($a > 1) + 2 with $x|f $a[$b + 1].c with $x|f $a[] with $x|f {a: 1, [$k]: 2} with $x|f {a 1} with $x|f [1, 2][0] with $x|f a.b.c with $x|f g(1).name with $x|f $=5 with $x|f - with $x|f 1e5 -3 with $x|f(1 +) with $x|f not $a with $x
ask "Which?"|ask "Which?" from "Kai" as json like {a: 1} into $answer|ask "Which?" 1 2|ask|ask 5 into $a into $b|approve "Send?"|approve "Send?" "3 invoices"|approve "Send?" 1 2|approve "Save?" "$t" choose "docs" into $d|approve "Save?" choose "docs"|approve "Save?" into $d|endapprove
def greet $name|def greet $name as|define greet|def|def 5|def greet name|def @a/b|def a.b|def $x|enddef|enddef # end|on "order.paid"|on 'user/signed up'|on saved|on user.login|on "a" $b|on ""|on "say \\"hi\\"\\n"|on if|on|endon
think|think into $x|think "Be short"|think.now 5|think = 1|endthink|  Write a def for me, don't (|remember "key"|endremember|unremember "key"|endunremember
$a = 1; $b = 2|$a = 1|$a.b[0] = f 1|set $x 5|var $x|const $c = 3|log "a" \\|log "a|log 'it|log (1 +|log [1,|)|]|$list = [|{|}|$( log 1 )|$(|log \`a\`
@title "First"|@disabled|@author/module.step 1|# note||||---|---cell code id:one---|---cell prompt---|---end---|--- chunk ---|log 1 --- 2|return $a|break|import "prices" as prices|emit "done" $a|\\|한국어 단계|log "값" 값|IF $a THEN|EndIf
`.trim().split(/[|\n]/);
/** What a person or a cut-off copy leaves behind. */
const BITS = ['"', "'", "\`", "(", ")", "[", "]", "{", "}", "#", "\\", "\n", "\r", ";", ",", "=", "$", ".", "@a\n", "\nendif\n", "\nelse\n", " then ", " with ", " else ", "\nthink\n", "\nendthink\n", "\n---\n", " into ", "\uFEFF", "\u00A0", "é", "--"];

/** Scripts by chance, the same for the same seed. */
export function byChance(seed: number, count: number, samples: readonly string[]): string[] {
  const pick = (below: number): number => (seed = (seed * 48271) % 2147483647) % below;
  const one = <T>(list: readonly T[]): T => list[pick(list.length)];
  /** Blocks that are mostly closed: a line, its inside, its end. */
  const block = (depth: number): string => {
    let text = "";
    for (let left = 1 + pick(4); left > 0; left--) {
      const line = one(LINES);
      const indent = " ".repeat(pick(12) === 0 ? pick(6) : depth * 2);
      text += `${indent}${line}\n`;
      const word = /^\s*(\w+)/.exec(line)?.[1].toLowerCase() ?? "";
      const opens = / with\b/.test(line) ? "with" : word === "define" ? "def" : word;
      if (depth > 5 || !["if", "for", "while", "repeat", "do", "together", "def", "on", "with", "catch", "approve", "think"].includes(opens) || pick(8) === 0) continue;
      text += block(depth + 1);
      if (opens === "if" && pick(2) === 0) text += `${indent}${one(["else", "elseif $b", "elseif $b then log 2", "else log 3", "else if $c"])}\n${pick(2) === 0 ? block(depth + 1) : ""}`;
      if (opens === "do" && pick(2) === 0) text += `${indent}${one(["catch $e", "catch"])}\n${block(depth + 1)}`;
      if (pick(12) > 0) text += `${indent}end${opens}\n`;
    }
    return text;
  };
  const damaged = (text: string): string => {
    for (let change = pick(4); change >= 0; change--) {
      const at = pick(text.length + 1);
      text = pick(2) === 0 ? text.slice(0, at) + text.slice(at + 1 + pick(30)) : text.slice(0, at) + one(BITS) + text.slice(at);
    }
    return text;
  };
  return Array.from({ length: count }, (_, index) => {
    const text = samples.length > 0 && index % 3 === 0 ? one(samples) : block(0);
    const damage = index % 2 === 0 ? damaged(text) : text;
    return pick(10) === 0 ? damage.replace(/\n/g, "\r\n") : damage;
  });
}

/** Deeper and longer than anybody writes: from some depth on the reader takes a block for text. */
function deepOnes(): string[] {
  const many = (text: string, count: number): string => text.repeat(count);
  const values = (count: number): string[] => [`${many("(", count)}1${many(")", count)}`, `${many("[", count)}1${many("]", count)}`, `${many("$a[", count)}1${many("]", count)}`, `${many("not ", count)}1`, `1${many(" + 1", count)}`, `${many("g ", count)}1`, `${many("g(", count)}1${many(")", count)}`, `${many("{a: ", count)}1${many("}", count)}`];
  return [
    ...[98, 99, 100, 101, 102].flatMap((count) => [["if $a", "endif"], ["together", "endtogether"], ["do", "enddo"], ["def f", "enddef"], ["else if $a then", ""]].map(([open, end]) => `${many(`${open}\n`, count)}log 1\n${many(`${end}\n`, count)}log 2\n`)),
    ...[99, 100, 101].map((count) => `${many("if $a then ", count)}log 1`),
    ...[...Array(8).keys()].flatMap((more) => [...values(114 + more), ...values(296 + more)]).map((value) => `f ${value} with $x\n  log $x\nendwith\nlog 2\n`),
    ...[18, 19, 20, 21].map((count) => `approve "a"\n${many('  approve "b"\n', count)}endapprove\nlog 1\n`),
  ];
}

const casesOf = (scripts: readonly string[], name: string): Case[] => scripts.map((text, index) => {
  const script = Buffer.from(text).toString(); // half an emoji is no text that a file could hold
  return { name: `${name} ${index}`, script, parts: shown(script) };
});

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const fixtures = JSON.parse(readFileSync(FIXTURES, "utf8")) as Case[];
  const [out, more, seed] = process.argv.slice(2);
  if (!out) writeFileSync(FIXTURES, `${JSON.stringify(fixtures.map(({ name, script }) => ({ name, script, parts: shown(script) })), null, 2)}\n`);
  else {
    const samples = more ? (JSON.parse(readFileSync(more, "utf8")) as { script: string }[]).map(({ script }) => script) : [];
    const start = Number(seed ?? 1) || 1;
    writeFileSync(out, JSON.stringify([...casesOf(samples, "sample"), ...casesOf(deepOnes(), "deep"), ...casesOf(byChance(start, 20_000, [...samples, ...fixtures.map(({ script }) => script)]), `seed ${start}, script`)]));
  }
}
