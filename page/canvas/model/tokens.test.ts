import assert from "node:assert/strict";
import { test } from "node:test";
import { plainTokens, tokensOf } from "./tokens.ts";

/** Each piece as `kind text`, without the line ends. */
const pieces = (text: string) => tokensOf(text).filter((t) => t.kind !== "line").map((t) => `${t.kind} ${text.slice(t.from, t.to)}`);

test("a line falls into words, names, texts, numbers and signs", () => {
  assert.deepEqual(pieces(`math.add $order.total -1 'a b' >= # why`), ["word math", "sign .", "word add", "name $order.total", "number -1", "text 'a b'", "sign >=", "comment # why"]);
});

test("words are found in any case, and the text keeps its own", () => {
  const [token] = tokensOf("EndIf");
  assert.equal(token.word, "endif");
  assert.deepEqual([token.from, token.to], [0, 5]);
});

test("a # in a text is no comment, and a quote in a comment opens no text", () => {
  assert.deepEqual(pieces(`log "a # b" # it's "open\nlog 1`), ["word log", `text "a # b"`, `comment # it's "open`, "word log", "number 1"]);
});

test("an opening bracket knows its other half, over lines too", () => {
  const text = "log([1,\n 2])";
  const tokens = tokensOf(text);
  const at = (sign: string) => tokens.findIndex((t) => t.word === sign);
  assert.equal(tokens[at("(")].mate, at(")"));
  assert.equal(tokens[at("[")].mate, at("]"));
});

test("an open quote takes its own line, not the rest of the script", () => {
  const text = `log "it is\nlog "fine"\nlog "also fine"`;
  assert.deepEqual(pieces(text), ["word log", `text "it is`, "word log", `text "fine"`, "word log", `text "also fine"`]);
  assert.deepEqual(tokensOf(text).filter((t) => t.kind === "text").map((t) => t.closed), [false, true, true]);
});

test("a text may go over several lines", () => {
  assert.deepEqual(pieces(`log "a\nb" 1`), ["word log", `text "a\nb"`, "number 1"]);
});

test("an open bracket ends before the next step", () => {
  const tokens = tokensOf("log (1 + 2\nif $a\nendif");
  assert.equal(tokens.find((t) => t.word === "(")!.mate, -1);
});

test("the lines of think are one piece, whatever stands in them", () => {
  const text = `think into $x\n  It's (open # and "so\n\nendthink\nlog 1`;
  assert.deepEqual(pieces(text), ["word think", "word into", "name $x", `lines   It's (open # and "so\n\n`, "word endthink", "word log", "number 1"]);
});

test("trying out where a missing quote belongs leaves nothing behind in the pieces", () => {
  // One try ends the text with line 1. Then `endthink` closes `think`; in the reading that is kept it does not.
  const tokens = tokensOf(`think "abc\n hi\nendthink\nlog "x" ~`);
  assert.equal(tokens.length, 4);
  assert.equal(tokens[0].mate, -1);
});

test("a bracket on the line of think does not close behind endthink", () => {
  const tokens = tokensOf("think as json {\n  hi\nendthink\nlog }");
  assert.equal(tokens.find((t) => t.word === "{")!.mate, -1);
  const around = tokensOf("$(\nthink as json {a: 1}\n  hi\nendthink\n)");
  assert.equal(around[0].mate, around.length - 1);
  assert.equal(around.find((t) => t.word === "{")!.mate, around.findIndex((t) => t.word === "}"));
});

test("a --- block is one piece;without its last line it goes to the end", () => {
  assert.deepEqual(pieces("---\nif $a (\n---\nlog 1"), ["fence ---\nif $a (\n---", "word log", "number 1"]);
  const [open] = tokensOf("---\nlog 1\n\n");
  assert.equal(open.closed, false);
  assert.equal(open.to, "---\nlog 1".length);
});

test("no piece takes a letter of a Windows line end with it", () => {
  const text = "log 1 # a\r\nlog 2\r\n";
  assert.deepEqual(pieces(text), ["word log", "number 1", "comment # a", "word log", "number 2"]);
  assert.deepEqual(tokensOf(text).filter((t) => t.kind === "line").map((t) => t.to), [11, text.length]);
});

test("a part of a text is read with its real places", () => {
  const text = `log "a" $b`;
  assert.deepEqual(plainTokens(text, 8, 10)!.map((t) => [t.kind, t.from, t.to]), [["name", 8, 10]]);
});
