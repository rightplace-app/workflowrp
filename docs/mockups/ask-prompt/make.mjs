// Draws the mockup of "ask" as a prompt: node make.mjs <folder>. Nothing here is in the Applet.
import { writeFileSync } from "node:fs";
const P = { down: '<path d="m6 9 6 6 6-6"/>', bot: '<path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2M20 14h2M15 13v2M9 13v2"/>', x: '<path d="M18 6 6 18M6 6l12 12"/>' };
const i = (n, s = 16) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${P[n]}</svg>`;
const face = '<span class="face">K</span>';
const FORMATS = ["Text", "JSON", "Number", "Yes / No"];
const panel = (format, prompt, more, name) => `<aside><div class="head">${i("bot")}<b>Ask</b><span class="grow"></span>${i("x")}</div><div class="body">
<label>Prompt</label><div class="prompt">${prompt}</div>
<label>Answered by</label><div class="field">${face}<span class="grow">Kai</span><span class="ok"><i></i>Ready</span>${i("down", 14)}</div>
<label>Comes back as</label><div class="seg">${FORMATS.map((f) => `<span class="${f === format ? "on" : ""}">${f}</span>`).join("")}</div>${more}
<label>Save as</label><div class="field">${name}</div></div></aside>`;
const card = (what, name) => `<main><div class="card">${i("bot")}<span><b>Ask</b> ${what}<br><small>Kai · ${name}</small></span></div></main>`;
const V = (s) => `<q>${s}</q>`;
const text = `<div class="shot">${card("“Write a short, friendly reply to this mail …”", "Text → $reply")}${panel("Text", `Write a short, friendly reply to this mail:<br><br>${V("$mail.text")}`, "", "$reply")}</div>`;
const json = `<div class="shot">${card("“Read this mail and tell me who it is from …”", "JSON → $info")}${panel("JSON", `Read this mail and tell me who it is from, whether it is about an invoice, and the amount.<br><br>${V("$mail.text")}`, `<div class="shape"><small>What it looks like (optional)</small><pre>{
  "from": "name",
  "isInvoice": true,
  "amount": 120
}</pre></div>`, "$info")}<div class="then">Then use it in the next steps: ${V("$info.from")} ${V("$info.isInvoice")} ${V("$info.amount")}</div></div>`;
const css = `*{box-sizing:border-box}body{margin:0;background:#000;color:#fafafa;font:14px/1.45 -apple-system,sans-serif}.shot{position:relative;width:1000px;height:560px;display:flex;overflow:hidden}svg{flex:none}b{font-weight:600}small{color:#a5a5ae;font-size:13px}q{quotes:none;color:#e6b574}.grow{flex:1}
main{flex:1;display:grid;place-items:center;background:radial-gradient(circle,#ffffff1c 1px,transparent 1px) 0 0/18px 18px}.card{width:430px;display:flex;gap:10px;padding:13px;border:1px solid #b9b9c4;box-shadow:0 0 0 1px #b9b9c4;border-radius:9px;background:#1b1b1f}
aside{width:400px;border-left:1px solid #ffffff22;background:#0b0b0b}.head{display:flex;align-items:center;gap:8px;height:40px;padding:0 14px;border-bottom:1px solid #ffffff22}.body{padding:4px 16px}label{display:block;margin:14px 0 6px;font-weight:600}.field,.prompt{display:flex;align-items:center;gap:8px;min-height:34px;padding:6px 10px;border:1px solid #ffffff2a;border-radius:7px;background:#000}.prompt{display:block;min-height:112px}
.face{display:grid;place-items:center;width:20px;height:20px;border-radius:50%;background:#b4583a;font-size:11px;font-weight:600}.ok{display:flex;align-items:center;gap:6px;color:#a5a5ae;font-size:13px}.ok i{width:7px;height:7px;border-radius:50%;background:#34c27b}.seg{display:flex;padding:2px;border:1px solid #ffffff2a;border-radius:8px;background:#1d1d21}.seg span{flex:1;text-align:center;padding:4px 0;border-radius:6px;color:#c4c4cc}.seg .on{background:#fafafa;color:#111;font-weight:600}
.shape{margin-top:9px}pre{margin:4px 0 0;padding:7px 10px;border:1px solid #ffffff2a;border-radius:7px;background:#000;font:inherit;line-height:1.35}.then{position:absolute;left:40px;bottom:24px;color:#a5a5ae}.then q{margin-left:6px}`;
const page = (body) => `<!DOCTYPE html><meta charset="utf-8"><title>ask as a prompt (mockup)</title><style>${css}</style>${body}`;
writeFileSync("index.html", page(text + '<div style="height:24px"></div>' + json));
if (process.argv[2]) for (const [n, b] of Object.entries({ text, json })) writeFileSync(`${process.argv[2]}/ask-${n}.html`, page(b));
