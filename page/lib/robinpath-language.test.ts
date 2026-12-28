// node --experimental-strip-types --test page/lib/robinpath-language.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { parse, print } from "./robinpath-language.ts";

const SCRIPT = `# Add up
$orders = [120, 80, 45]
$cfg = {a: 1, "b": [1, 2]}
$mixed = [1, $orders, "x"]
$sum = $a + $b * 2

set $x as [1, 2]
$c = math.add(1 + 2, $b)

# each order
for $amount in $orders
  $list = ["in",   "side"]

  # keep this
  $total = math.add($total, $amount)
endfor
if $total >= 200 && $flag then
  $other = {k: "v"}
  log "Goal met: " + $total
  # last words
elseif $total > 10 then
  log "some" # note
else
  log "none"
endif
@title "Fetch"
http.get "https://x" {headers: {a: "b"}} into $r
@title "Last"
if $r then
  log $r
endif
# the end
`;
const read = async (script = SCRIPT) => (await parse(script)) as any[];
const block = (tree: any[]) => tree.find((node) => node.type === "ifBlock");

test("an unchanged tree writes the very same text", async () => {
  assert.equal(await print(SCRIPT, await read()), SCRIPT);
});

test("a changed step changes its own line only", async () => {
  const tree = await read();
  block(tree).elseifBranches[0].body[0].args[0].value = "a few";
  assert.equal(await print(SCRIPT, tree), SCRIPT.replace('log "some" # note', 'log "a few" # note'));
  const again = await read();
  again.find((node) => node.type === "forLoop").body[1].targetName = "sum2";
  assert.equal(await print(SCRIPT, again), SCRIPT.replace("$total = math.add($total, $amount)", "$sum2 = math.add($total, $amount)"));
});

test("a changed condition keeps the steps inside", async () => {
  const tree = await read();
  for (const key of ["condition", "conditionExpr"]) block(tree)[key].left.right.value = 300;
  assert.equal(await print(SCRIPT, tree), SCRIPT.replace(">= 200", ">= 300"));
});

test("what cannot be put in place is written by the package", async () => {
  const text = "if $a > 1 then\n  $x = [1,   2]\n  # why\n  log 1\nendif\n";
  const tree = await read(text);
  for (const key of ["condition", "conditionExpr"]) tree[0][key].operator = ">=";
  assert.equal(await print(text, tree), text.replace("> 1", ">= 1"));
  const more = await read(text);
  more[0].thenBranch[1].args.push({ type: "string", value: "two" });
  assert.equal(await print(text, more), text.replace("log 1", 'log 1 "two"'));
});

test("arguments as the editor's forms write them", async () => {
  const text = 'log "Goal met: " + $order.total\nlog $a.b[0] $c\n';
  const tree = await read(text);
  tree[0].args = [{ value: "Reached: ", type: "string" }, { type: "var", name: "order.total" }];
  tree[1].args = [{ type: "var", name: "a.b[1]" }, { type: "var", name: "c" }];
  assert.equal(await print(text, tree), 'log "Reached: " + $order.total\nlog $a.b[1] $c\n');
});

test("steps can be added, removed and moved", async () => {
  const tree = await read();
  const step = { type: "command", name: "log", module: null, args: [{ type: "string", value: "new" }] };
  tree.splice(1, 0, step);
  assert.equal(await print(SCRIPT, tree), SCRIPT.replace("45]\n", '45]\nlog "new"\n'));
  const fewer = await read();
  fewer.splice(1, 1);
  assert.equal(await print(SCRIPT, fewer), SCRIPT.replace('$cfg = {a: 1, "b": [1, 2]}\n', ""));
  const moved = (await parse("log 1\nlog 2\n")).reverse();
  assert.equal(await print("log 1\nlog 2\n", moved), "log 2\nlog 1\n");
});

test("the steps of one block alone change that block only", async () => {
  const tree = await read();
  const body = tree.find((node) => node.type === "forLoop").body;
  body[1].targetName = "sum2";
  assert.equal(await print(SCRIPT, body), SCRIPT.replace("$total = math.add($total, $amount)", "$sum2 = math.add($total, $amount)"));
  const other = (await read()).find((node) => node.type === "forLoop").body.slice(0, 1);
  assert.equal(await print(SCRIPT, other), SCRIPT.replace("\n\n  # keep this\n  $total = math.add($total, $amount)", ""));
  await assert.rejects(print(SCRIPT, []), /losing/);
  await assert.rejects(print(SCRIPT, (await read()).slice(0, 2)), /losing/);
});

test("a renamed loop variable keeps the loop", async () => {
  const text = "for $amount in $orders\n  $total = math.add($total, $amount)\n\n  log 1\nendfor\nlog 2\n";
  const tree = await read(text);
  tree[0].varName = "price";
  assert.equal(await print(text, tree), text.replace("for $amount", "for $price"));
});

test("a list shows as a value and can be changed", async () => {
  const tree = await read();
  assert.deepEqual(tree[0].literalValue, [120, 80, 45]);
  tree[0].literalValue = [1, 2, 3];
  assert.equal(await print(SCRIPT, tree), SCRIPT.replace("[120, 80, 45]", "[1, 2, 3]"));
});

test("a calculation can be given to another variable", async () => {
  const tree = await read();
  tree[3].targetName = "sum2";
  assert.equal(await print(SCRIPT, tree), SCRIPT.replace("$sum =", "$sum2 ="));
  tree[3].isSet = tree[3].hasAs = true;
  assert.equal(await print(SCRIPT, tree), SCRIPT.replace("$sum =", "set $sum2 as"));
});

test("a decorator can be added and changed", async () => {
  const tree = await read();
  const title = tree.findLast((node) => node.type === "ifBlock").decorators.find((mark: any) => mark.args[0].value === "Last");
  title.args[0].value = "End";
  assert.equal(await print(SCRIPT, tree), SCRIPT.replace('"Last"', '"End"'));
});

test("a change that would lose something is refused", async () => {
  const tree = await read();
  tree[5].command.args.push({ type: "number", value: 9 }); // $c = math.add(1 + 2, $b): the package leaves `1 + 2` out
  await assert.rejects(print(SCRIPT, tree), /losing/);
  const total = '$n = post.query({ type: "post" }).total\n'; // and `.total`
  const query = await read(total);
  query[0].command.args.push({ type: "number", value: 9 });
  await assert.rejects(print(total, query), /losing/);
  const renamed = await read(total);
  renamed[0].targetName = "m";
  assert.equal(await print(total, renamed), total.replace("$n", "$m"));
});
