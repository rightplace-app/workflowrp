// Writes index.html beside it: `node docs/mockups/runs/make.mjs` in the folder of the Applet.
import { writeFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as lucide from "lucide-react";

const i = (name, size = 15, more = "") => renderToStaticMarkup(createElement(lucide[name], { size, strokeWidth: 1.75 })).replace("<svg", `<svg style="${more}"`);
const face = (name, color) => `<span class="face" style="background:${color}">${name[0]}</span>`;
const pick = (inside, more = "") => `<div class="field ${more}">${inside}<span class="grow"></span>${i("ChevronDown", 14)}</div>`;
const doc = `<span class="tile">${i("FileText", 13)}</span>`;

const side = (on, runs) => `<nav>
  <div class="top"><b>Orders &amp; docs</b></div>
  <div class="group">Runs<span class="grow"></span>${i("Plus", 15)}</div>
  ${runs.map(([name, state]) => `<div class="row ${on === name ? "on" : ""}">${i("Play", 14)}<span class="cut">${name}</span><span class="grow"></span>${state}</div>`).join("")}
  <div class="line"></div>
  <div class="row">${i("UserCheck", 14)}Approvals<span class="grow"></span><span class="badge">1</span></div>
  <div class="row">${i("Bot", 14)}Agents</div>
  <div class="line"></div>
  <div class="group">Workflows<span class="grow"></span>${i("Plus", 15)}</div>
  ${["Write a doc about a topic", "Check the invoices", "Tidy up a doc"].map((name) => `<div class="row">${i("Workflow", 14)}<span class="cut">${name}</span></div>`).join("")}
</nav>`;
const ok = `<span class="s ok">${i("CircleCheck", 14)}</span>`, bad = `<span class="s bad">${i("CircleX", 14)}</span>`, wait = `<span class="s wait">${i("UserCheck", 14)}</span>`;

const value = (name, kind, icon, field, note = "", more = "") => `<div class="value ${more}"><div class="name"><q>$${name}</q><span class="kind">${i(icon, 13)}${kind}${i("ChevronDown", 12)}</span></div><div class="set">${field}${note && `<small>${note}</small>`}</div></div>`;
const input = (text) => `<div class="field">${text}</div>`;

const resources = `<div class="menu"><div class="find">${i("Search", 14)}<span class="quiet">Search</span></div>
  <div class="opt head">${i("ChevronDown", 13)}Orders &amp; docs<span class="grow"></span><span class="quiet">3</span></div>
  <div class="opt sub on">${doc}Team docs<span class="grow"></span>${i("Check", 14)}</div>
  <div class="opt sub">${doc}Meeting notes</div>
  <div class="opt sub"><span class="tile">${i("Rss", 13)}</span>News feeds</div>
  <div class="opt head">${i("ChevronRight", 13)}My Defaults<span class="grow"></span><span class="quiet">2</span></div></div>`;

const frame = (title, says, inside, width = 1080) => `<section><h2>${title}</h2><p>${says}</p><div class="shot" style="width:${width}px">${inside}</div></section>`;

const make = `${side("New run", [["New run", ""], ["Invoice check", bad]])}
<main><header><b>New run</b><span class="grow"></span><span class="button quiet-b">Cancel</span><span class="button">Save</span><span class="button main">${i("Play", 13)}Run</span></header>
<div class="form">
  <label>Workflow</label>${pick(`${i("Workflow", 14)}Write a doc about a topic`)}
  <label>Name</label>${input("Weekly topic doc")}
  <div class="sect"><b>Values</b><small>Set at the top when it runs. The workflow itself stays as it is.</small></div>
  ${value("docs", "Resource", "Box", `${pick(`${doc}Team docs <span class="quiet">Orders &amp; docs</span>`, "focus")}${resources}`)}
  <div style="height:178px"></div>
  ${value("topic", "Text", "Type", input("Small language models"))}
  ${value("words", "Number", "Hash", input("800"))}
  <div class="add">${i("Plus", 14)}Add a value</div>
</div></main>`;

const hist = (state, when, by, what, took, on = "") => `<div class="h ${on}">${state}<span class="when">${when}</span><span class="cut what">${what}</span><span class="grow"></span><span class="quiet">${by}</span><span class="took">${took}</span></div>`;
const shown = `${side("Weekly topic doc", [["Weekly topic doc", ok], ["Invoice check", bad]])}
<main><header><b>Weekly topic doc</b><span class="quiet">Write a doc about a topic</span><span class="link">Open${i("ArrowUpRight", 13)}</span><span class="grow"></span><span class="button">${i("Pencil", 13)}Edit</span><span class="button main">${i("Play", 13)}Run</span><span class="icon">${i("Ellipsis", 16)}</span></header>
<div class="two"><div class="left">
  <div class="chips"><span><q>$docs</q>${doc}Team docs</span><span><q>$topic</q>Small language models</span><span><q>$words</q>800</span></div>
  <div class="sect"><b>History</b></div>
  ${hist(ok, "Today 14:20", "You", "Small language models", "38 s", "on")}
  ${hist(ok, "Today 09:00", "Widget", "Small language models", "41 s")}
  ${hist(`<span class="s">${i("Square", 13)}</span>`, "Yesterday 17:12", "You", "Local agents", "Stopped")}
  ${hist(bad, "Yesterday 17:05", "You", "Local agents", "3 s")}
  ${hist(ok, "Mon 09:00", "You", "Vector search", "52 s")}
</div><div class="right">
  <div class="rhead">${ok}<b>Done</b><span class="quiet">Today 14:20, 38 s</span><span class="grow"></span>${i("Maximize2", 14)}</div>
  <h4>Values of this run</h4><div class="chips small"><span><q>$docs</q>${doc}Team docs</span><span><q>$topic</q>Small language models</span><span><q>$words</q>800</span></div>
  <h4>Result</h4><div class="box">Saved “Small language models.md” in Team docs</div>
  <h4>Log of the run</h4><div class="box log"><div>Kai found 6 sources</div><div>Document has 790 words</div><div>Approved: save in Team docs</div><div>Saved</div></div>
  <div class="again"><span class="button">${i("RotateCcw", 13)}Run again with these values</span></div>
</div></div></main>`;

const widget = (inside) => `<div class="widget"><div class="wtabs"><span class="icon on">${i("Play", 15)}</span><span class="icon">${i("GalleryVerticalEnd", 15)}</span><span class="icon">${i("NotebookText", 15)}</span></div>${inside}</div>`;
const wtop = `<div class="whead"><span class="res">Orders &amp; docs${i("ChevronDown", 13)}</span><span class="grow"></span><span class="icon">${i("Plus", 15)}</span></div>`;
const wback = (name) => `<div class="whead"><span class="icon">${i("ChevronLeft", 16)}</span><b class="cut">${name}</b><span class="grow"></span><span class="icon" title="Open in Workflow">${i("ExternalLink", 14)}</span></div>`;
const item = (state, name, values, when, more = "", end = i("Play", 15)) => `<div class="item ${more}">${state}<div class="it"><b class="cut">${name}</b><span class="quiet cut">${values}</span></div><span class="quiet when2">${when}</span><span class="play">${end}</span></div>`;
const wvalue = (name, inside) => `<div class="wv"><q>$${name}</q>${inside}</div>`;
const wvalues = `${wvalue("docs", pick(`${doc}<span class="cut">Team docs</span>`))}${wvalue("topic", input("Small language models"))}${wvalue("words", input("800"))}`;
const none = `<span class="s">${i("Circle", 13)}</span>`, spin = `<span class="s go">${i("LoaderCircle", 14)}</span>`;
const list = widget(`${wtop}<div class="find2">${i("Search", 14)}<span class="quiet">Find a run</span></div><div class="items">
  ${item(wait, "Weekly topic doc", "Team docs, Small language models", "now", "needs", i("Square", 13))}
  ${item(spin, "Tidy meeting notes", "Meeting notes", "12 s", "", i("Square", 13))}
  ${item(ok, "Morning news", "News feeds, 10", "09:00")}
  ${item(bad, "Invoice check", "2026-12", "Yesterday")}
  ${item(none, "Translate a doc", "Team docs, Korean", "")}</div>`);
const ready = widget(`${wback("Weekly topic doc")}<div class="wbody">${wvalues}<div class="button main wide">${i("Play", 14)}Run</div>
  <h4>History</h4>${hist(ok, "14:20", "", "", "38 s")}${hist(ok, "09:00", "", "", "41 s")}${hist(bad, "Yesterday", "", "", "3 s")}</div>`);
const going = widget(`${wback("Weekly topic doc")}<div class="wbody"><div class="fold">${i("ChevronRight", 14)}Values<span class="grow"></span><span class="quiet cut">Team docs, Small language …</span></div>
  <div class="button wide">${i("Square", 13)}Stop</div>
  <div class="askbox"><div class="quiet">${wait} Waiting for your approval</div><b>Save this document in Team docs?</b><div>“Small language models”, 790 words</div><div class="btns"><span class="button main">Approve</span><span class="button">Refuse</span></div></div>
  <h4>Log of the run</h4><div class="box log"><div>Kai found 6 sources</div><div>Document has 790 words</div></div></div>`);

const css = `*{box-sizing:border-box}body{margin:0;padding:28px 32px;background:#dfe1e5;color:#17181a;font:13px/18px -apple-system,"Apple SD Gothic Neo",sans-serif}section{margin-bottom:38px}h2{margin:0;font-size:19px;line-height:26px}p{margin:2px 0 12px;color:#45484d;font-size:14px}h4{margin:14px 0 6px;font-size:13px;font-weight:600}
svg{flex:none}b{font-weight:600}q{quotes:none;padding:1px 6px;border-radius:4px;background:#e8e9ec}small{color:#5e6268;font-size:12.5px}.grow{flex:1}.quiet{color:#686c72}.cut{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.shot{display:flex;border:.5px solid #a9acb2;border-radius:9px;overflow:hidden;background:#fff;box-shadow:0 8px 26px #0002}
nav{flex:none;width:216px;padding:0 8px 14px;background:#f3f4f5;border-right:.5px solid #cfd1d5}.top{height:34px;display:flex;align-items:center;padding:0 8px}.group{display:flex;align-items:center;height:28px;padding:0 6px 0 8px;font-weight:600;color:#55585e}.row{display:flex;align-items:center;gap:8px;height:27px;padding:0 8px;border-radius:6px}.row.on{background:#dcdee2}.line{height:.5px;margin:8px;background:#cfd1d5}.badge{padding:0 6px;border-radius:9px;background:#f6d9a4;font-size:12px}
main{flex:1;min-width:0;min-height:560px}header{display:flex;align-items:center;gap:9px;height:40px;padding:0 12px 0 18px;border-bottom:.5px solid #cfd1d5}
.button{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:26px;padding:0 11px;border:1px solid #cfd1d5;border-radius:6px;background:#fff}.button.main{border-color:#17181a;background:#17181a;color:#fff}.quiet-b{border-color:transparent}.wide{display:flex;width:100%;height:30px;margin-top:12px}.icon{display:grid;place-items:center;width:26px;height:26px;border-radius:6px}.link{display:flex;align-items:center;gap:3px;text-decoration:underline;text-underline-offset:3px}
.form{width:600px;margin:6px auto 0;padding:6px 0 24px}label{display:block;margin:14px 0 5px;font-weight:600}.field{display:flex;align-items:center;gap:8px;min-width:0;height:32px;padding:0 10px;border:1px solid #cfd1d5;border-radius:6px;background:#fff;white-space:nowrap}.field.focus{border-color:#3b82f6;box-shadow:0 0 0 1px #3b82f6}.field.flex{flex:1}
.sect{display:flex;align-items:baseline;gap:10px;margin:22px 0 8px}.value{position:relative;display:grid;grid-template-columns:190px 1fr;align-items:start;gap:12px;padding:5px 0}.name{display:flex;align-items:center;gap:8px;height:32px}.kind{display:flex;align-items:center;gap:4px;color:#5e6268}.set{position:relative}.tile{display:grid;place-items:center;flex:none;width:19px;height:19px;border-radius:5px;background:#e4ecfb;color:#2456b8}.add{display:flex;align-items:center;gap:6px;margin-top:8px;color:#45484d}
.menu{position:absolute;z-index:2;top:36px;left:0;width:300px;padding:5px;border:1px solid #cfd1d5;border-radius:9px;background:#fff;box-shadow:0 10px 26px #0003}.find{display:flex;gap:7px;align-items:center;height:28px;padding:0 7px;margin-bottom:4px;border-bottom:.5px solid #dfe1e5}.opt{display:flex;align-items:center;gap:7px;height:27px;padding:0 7px;border-radius:5px}.opt.head{font-weight:600}.opt.sub{padding-left:24px}.opt.on{background:#eceef0}
.two{display:flex;min-height:520px}.left{flex:1;min-width:0;padding:14px 18px}.right{flex:none;width:350px;padding:0 16px 16px;border-left:.5px solid #cfd1d5;background:#fafafb}.chips{display:flex;flex-wrap:wrap;gap:6px}.chips span{display:flex;align-items:center;gap:6px}.chips>span{padding:3px 9px 3px 4px;border:1px solid #d9dbdf;border-radius:7px;background:#fff}
.h{display:flex;align-items:center;gap:9px;height:32px;padding:0 9px;border-radius:6px}.h+.h{border-top:.5px solid #e7e8eb}.h.on{background:#e3ebfa}.when{flex:none;width:112px}.took{flex:none;width:56px;text-align:right;color:#686c72}.what{max-width:190px}.s{display:inline-grid;place-items:center;flex:none;color:#686c72}.ok{color:#1f8a4c}.bad{color:#c53030}.wait{color:#a86408}
.rhead{display:flex;align-items:center;gap:8px;height:40px;margin:0 -16px;padding:0 16px;border-bottom:.5px solid #dfe1e5}.rhead.flat{margin:8px 0 0;padding:0;border:0;height:30px}.box{padding:7px 10px;border:1px solid #d9dbdf;border-radius:6px;background:#fff}.log div{padding:1px 0}.again{margin-top:14px}
.widgets{display:flex;gap:26px}.widget{width:300px;min-height:520px;border:.5px solid #a9acb2;border-radius:9px;overflow:hidden;background:#fafafb;box-shadow:0 8px 26px #0002}.wtabs{display:flex;gap:4px;align-items:center;height:34px;padding:0 8px;border-bottom:.5px solid #cfd1d5}.wtabs .on{background:#dcdee2}.whead{display:flex;align-items:center;height:32px;padding:0 10px;border-bottom:.5px solid #dfe1e5}.res{display:flex;align-items:center;gap:4px;font-weight:600}.wrow{display:flex;gap:6px;padding:10px 10px 0}.iconb{display:grid;place-items:center;flex:none;width:32px;height:32px;border:1px solid #cfd1d5;border-radius:6px;background:#fff}.wbody{padding:8px 10px 14px}.wv{display:grid;grid-template-columns:64px 1fr;align-items:center;gap:8px;margin-top:7px}.wv q{justify-self:start}.widget .when{width:auto}.widget .h{padding:0 2px}.fold{display:flex;align-items:center;gap:6px;height:28px}.fold .cut{max-width:180px}
.items{padding:4px 6px}.item{display:flex;align-items:center;gap:9px;padding:7px 4px 7px 8px;border-radius:7px}.item+.item{border-top:.5px solid #e7e8eb}.item.needs{background:#fff3dc}.it{display:flex;flex-direction:column;flex:1;min-width:0}.when2{flex:none;font-size:12px}.play{display:grid;place-items:center;flex:none;width:28px;height:28px;border:1px solid #cfd1d5;border-radius:6px;background:#fff}.go{color:#2456b8}.find2{display:flex;align-items:center;gap:8px;height:32px;padding:0 12px;border-bottom:.5px solid #dfe1e5}.whead .icon{margin:0 -4px}.whead{gap:6px}
.askbox{margin-top:12px;padding:10px;border:1px solid #e3b768;border-radius:7px;background:#fff8ea}.askbox .quiet{display:flex;gap:6px;margin-bottom:5px}.btns{display:flex;gap:8px;margin-top:10px}.caps{display:flex;gap:26px;margin:0 0 8px}.caps span{width:300px;font-size:14px;color:#45484d}`;
writeFileSync(new URL("index.html", import.meta.url), `<!DOCTYPE html><html lang="ko"><meta charset="utf-8"><title>Runs and the Run widget (mockup)</title><style>${css}</style>
${frame("1. 새 실행 만들기", "Runs 옆의 +를 누르고 워크플로우를 고르면, 그 워크플로우에 필요한 값이 저절로 나옵니다. 리소스는 목록에서 고릅니다.", make)}
${frame("2. 실행 하나와 그 기록", "Run을 누를 때마다 기록이 남습니다. 기록을 고르면 그때 넣은 값, 결과, 로그가 오른쪽에 나옵니다.", shown)}
<section><h2>3. 위젯</h2><p>실행이 리스트로 나옵니다. 줄 끝의 ▷를 누르면 저장한 값으로 바로 돌고, 줄을 누르면 값을 바꾸거나 기록을 볼 수 있습니다.</p><div class="caps"><span>리스트</span><span>줄을 눌렀을 때</span><span>승인을 기다릴 때</span></div><div class="widgets">${list}${ready}${going}</div></section></html>`);
