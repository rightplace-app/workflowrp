import assert from "node:assert/strict";
import { test } from "node:test";
import { plain } from "./plain.ts";

test("a script that can not be run: what is wrong with its line, without the names of the language's reader", () => {
  for (const [message, said] of [
    ["Unexpected token: EOF at line 3", "The line ends too early."],
    ["Unexpected token: NEWLINE at line 1", "The line ends too early."],
    ["Unexpected token in function argument: NEWLINE at line 1", "The line ends too early."],
    ["Unexpected token: RPAREN at line 1", "“)” can not stand here."],
    ["Unexpected token: ASSIGN at line 1", "“=” can not stand here."],
    ["Unexpected token: ENDIF at line 1", "“endif” can not stand here."],
    ["Unexpected token: NUMBER at line 1", "A number can not stand here."],
    ["Unexpected character: ; at line 2, column 6", "“;” can not stand here."],
    ["Expected ENDCATCH, got EOF at line 4", "“endcatch” is missing here."],
    ["Expected RPAREN, got NEWLINE at line 1", "“)” is missing here."],
    ["Expected COLON, got NUMBER at line 1", "“:” is missing here."],
    ["Expected IN, got NEWLINE at line 1", "“in” is missing here."],
    ["Expected VARIABLE, got AS at line 1", "A name that begins with “$” is missing here."],
    ["Expected IDENTIFIER, got NEWLINE at line 1", "A name is missing here."],
    ["Expected STRING, got NEWLINE at line 1", "A text in quotes is missing here."],
    ["Expected event name (IDENTIFIER or STRING), got NUMBER at line 1", "The name of the event is missing here."],
    ["Expected method name after '.', got EOF at line 1", "A name is missing after the dot."],
    ["Expected property name after '.', got DOT at line 1", "A name is missing after the dot."],
    ["Maximum nesting depth exceeded", "Too many brackets or blocks stand inside each other."],
  ]) assert.equal(plain(message), said, message);
});

test("a step that does not exist, with what may have been meant", () => {
  assert.equal(plain("Unknown command: nosuch"), "There is no step or function with the name “nosuch”.");
  assert.equal(plain("Unknown function: math.ad"), "There is no step or function with the name “math.ad”.");
  assert.equal(plain("Unknown command: lgo. Did you mean: log?"), "There is no step or function with the name “lgo”. Did you mean “log”?");
  assert.equal(plain("Unknown command: a. Did you mean: b, c, d?"), "There is no step or function with the name “a”. Did you mean “b”, “c” or “d”?");
});

test("the rest is said as it is", () => {
  for (const message of ["Division by zero", "Expected a list", "break it", "file.read is not available when a workflow runs here yet"]) assert.equal(plain(message), message);
  assert.match(plain("break"), /stands in no loop/);
});
