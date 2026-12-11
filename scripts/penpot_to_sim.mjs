// Penpot -> simulator data. Reads the Play page of each group file through the Penpot RPC API
// and writes site/data.json. Token comes only from the env var PENPOT_TOKEN (GitHub secret). Never print it.
// Usage: node scripts/penpot_to_sim.mjs            (API mode)
//        node scripts/penpot_to_sim.mjs --snap dir  (offline: dir/A.json, dir/B.json = page objects snapshots)
import fs from "node:fs";
import crypto from "node:crypto";

const cfg = JSON.parse(fs.readFileSync(new URL("../sim.config.json", import.meta.url)));
const ROOT = "00000000-0000-0000-0000-000000000000";
const args = process.argv.slice(2);
const snapDir = args.includes("--snap") ? args[args.indexOf("--snap") + 1] : null;

async function rpc(cmd, params) {
  const token = process.env.PENPOT_TOKEN;
  if (!token) throw new Error("PENPOT_TOKEN is not set");
  const r = await fetch(`${cfg.penpotBase}/api/rpc/command/${cmd}`, {
    method: "POST",
    headers: { "Authorization": `Token ${token}`, "Content-Type": "application/json", "Accept": "application/json" },
    body: JSON.stringify(params),
  });
  if (!r.ok) throw new Error(`${cmd} failed: HTTP ${r.status} ${(await r.text()).slice(0, 300)}`);
  return r.json();
}

async function loadPage(g) {
  if (snapDir) return JSON.parse(fs.readFileSync(`${snapDir}/${g}.json`));
  const gc = cfg.groups[g];
  let pageId = gc.pageId;
  if (!pageId) { // find the page by name
    const file = await rpc("get-file", { id: gc.fileId });
    const idx = file.data.pagesIndex;
    pageId = Object.keys(idx).find(k => idx[k].name === cfg.pageName);
    if (!pageId) throw new Error(`Group ${g}: page "${cfg.pageName}" not found`);
    gc.pageId = pageId;
    return { id: pageId, ...idx[pageId] };
  }
  const page = await rpc("get-page", { fileId: gc.fileId, pageId });
  return { id: pageId, ...page };
}

// ---------- helpers on page objects ----------
function textOf(o) {
  if (typeof o.characters === "string") return o.characters;
  const out = [];
  const walk = (n, depth) => {
    if (!n) return;
    if (typeof n.text === "string") { out.push(n.text); return; }
    for (const c of n.children || []) walk(c, depth + 1);
    if (n.type === "paragraph") out.push("\n");
  };
  walk(o.content, 0);
  return out.join("").replace(/\n+$/,"");
}
function pluginVal(o, key) {
  const pd = o.pluginData || {};
  if (typeof pd[key] === "string") return pd[key];
  for (const ns of Object.values(pd)) if (ns && typeof ns === "object" && typeof ns[key] === "string") return ns[key];
  return null;
}

export function convert(page, g) {
  const O = page.objects;
  const kids = (o) => (o.shapes || []).map(id => O[id]).filter(Boolean);
  const isRow = (o) => (o.layoutFlexDir || o.layout_flex_dir || "").toString().startsWith("row");
  const ordered = (o) => kids(o).sort((a, b) => isRow(o) ? (Math.round(a.y / 40) - Math.round(b.y / 40)) || a.x - b.x : a.y - b.y || a.x - b.x);
  const allTexts = (o) => o.type === "text" ? [textOf(o)] : ordered(o).flatMap(allTexts);
  const tops = Object.values(O).filter(o => o.type === "frame" && o.parentId === ROOT && o.id !== ROOT);
  const key = (o) => pluginVal(o, "id") || o.id;
  const byId = Object.fromEntries(tops.map(o => [o.id, o]));

  const action = (o) => {
    const it = (o.interactions || []).find(i => (i.eventType || "click") === "click");
    if (!it) return null;
    const t = it.actionType;
    if (t === "close-overlay") return { close: true };
    if (!it.destination || !byId[it.destination]) return null;
    if (t === "navigate") return { go: key(byId[it.destination]) };
    if (t === "open-overlay" || t === "toggle-overlay") return { ov: key(byId[it.destination]) };
    return null;
  };
  const button = (o) => ({ label: allTexts(o).join(" ").trim(), ...action(o) });

  const card = (o) => {
    const title = (o.name || "").replace(/^Card:\s*/, "");
    const btns = ordered(o).filter(c => (c.interactions || []).length || (c.name || "").startsWith("Card button")).map(button);
    const img = ordered(o).find(c => c.name === "Card image");
    if (img) { // rich card (phone view)
      const body = ordered(o).find(c => c.name === "Card text");
      const it = ordered(img).filter(c => c.type === "text").map(textOf);
      const ti = it.findIndex(t => t.trim() === title.trim());
      const icon = ti > 0 ? it[0] : "", sub = ti >= 0 ? (it[ti + 1] || "") : (it[2] || "");
      return { icon, title, sub, color: img.fills?.[0]?.fillColor || "#0CA678", text: body ? allTexts(body).join("\n") : "", buttons: btns };
    }
    // light card (overlay grid): "icon title" + "sub · sub · text"
    const tx = ordered(o).filter(c => c.type === "text");
    const head = tx[0] ? textOf(tx[0]) : title;
    const icon = head.endsWith(title) ? head.slice(0, head.length - title.length).trim() : "";
    const parts = tx[1] ? textOf(tx[1]).split(" · ") : [""];
    return { icon, title, sub: parts.slice(0, -1).join(" · "), color: tx[0]?.fills?.[0]?.fillColor || "#0CA678", text: parts.slice(-1)[0], buttons: btns };
  };
  const cardsIn = (o) => {
    const out = [];
    const walk = (n) => { if (n.name?.startsWith("Card:")) out.push(card(n)); else kids(n).forEach(walk); };
    walk(o); return out.sort((a, b) => 0);
  };
  const orderedCards = (o) => { const list = []; const walk = (n) => { for (const c of ordered(n)) { if (c.name?.startsWith("Card:")) list.push(card(c)); else walk(c); } }; walk(o); return list; };

  const screens = {}, overlays = {};
  for (const top of tops) {
    const id = key(top);
    const chat = kids(top).find(c => c.name === "Chat");
    if (chat) {
      const status = allTexts(kids(top).find(c => c.name === "Header") || {}).slice(-1)[0] || "online";
      const items = [];
      for (const c of ordered(chat)) {
        const n = c.name || "";
        if (n === "Note") items.push({ note: allTexts(c).join(" ") });
        else if (n === "Teacher message") {
          const bubble = ordered(c).find(x => x.name?.startsWith("Bubble"));
          const t = bubble ? ordered(bubble).filter(x => x.type === "text" && !x.name?.startsWith("Read receipt")).map(textOf).join(" ") : "";
          const re = ordered(c).find(x => x.name?.startsWith("Bot reaction"));
          items.push({ user: t, read: true, react: re ? allTexts(re).join("") : "" });
        }
        else if (n === "Typing indicator") items.push({ typing: true });
        else if (n.startsWith("Carousel")) {
          const tag = ordered(chat).find(x => x.name === "Swipe tag");
          const ov = tag && action(tag)?.ov;
          items.push({ carousel: orderedCards(c), fullFrom: ov || null });
        }
        else if (n === "Swipe tag") continue;
        else if (n === "AskAbha message" || n === "Form message") {
          const parts = ordered(c);
          const text = parts.filter(x => x.type === "text").map(textOf).join("\n");
          const btns = parts.filter(x => x.type === "frame" && (x.interactions || []).length).map(button);
          items.push({ bot: text, buttons: btns, form: n === "Form message" });
        }
        else if ((c.interactions || []).length) items.push({ btn: button(c), hi: n === "Say Hi" });
        else { const t = allTexts(c).join("\n").trim(); if (t) items.push({ bot: t, buttons: [] }); }
      }
      const after = (top.interactions || []).find(i => i.eventType === "after-delay" && byId[i.destination]);
      screens[id] = { id, name: top.name, status, items, after: after ? { go: key(byId[after.destination]), ms: after.delay || 1200 } : null };
    } else {
      const title = allTexts(kids(top).find(c => c.name === "Overlay title") || {})[0] || top.name;
      const rows = ordered(top).filter(c => c.name?.startsWith("Row:")).map(r => { const t = allTexts(r); return { title: t[0] || "", sub: t[1] || "", ...action(r) }; });
      const fields = ordered(top).filter(c => c.name?.startsWith("Field:")).map(f => ({ label: f.name.slice(7), value: allTexts(f).join("\n") }));
      const submit = ordered(top).find(c => c.name?.startsWith("Form button"));
      const grid = kids(top).find(c => c.name === "Cards");
      let kind = rows.length ? "list" : fields.length ? "form" : grid ? "cards" : "toast";
      overlays[id] = { id, name: top.name, kind, title, rows, fields, submit: submit ? button(submit) : null,
        cards: grid ? orderedCards(grid) : [], text: kind === "toast" ? allTexts(top) : [] };
    }
  }
  // full carousel = the overlay cards (the phone shows only the first 2)
  for (const s of Object.values(screens)) for (const it of s.items) if (it.carousel && it.fullFrom && overlays[it.fullFrom]?.cards.length) {
    const rich = Object.fromEntries(it.carousel.map(c => [c.title, c]));
    it.carousel = overlays[it.fullFrom].cards.map(c => rich[c.title] ? { ...c, ...rich[c.title], buttons: c.buttons.length ? c.buttons : rich[c.title].buttons } : c);
  }
  const fl = page.options?.flows || page.flows || [];
  const flows = (Array.isArray(fl) ? fl : Object.values(fl)).map(f => ({ name: f.name, start: byId[f.startingFrame] ? key(byId[f.startingFrame]) : null })).filter(f => f.start);
  return { label: cfg.groups[g].label, fileId: cfg.groups[g].fileId, pageId: page.id, flows, screens, overlays,
    boards: Object.fromEntries(tops.map(o => [key(o), o.id])) };
}

async function main() {
  const out = { teamId: cfg.teamId, penpotBase: cfg.penpotBase, builtAt: new Date().toISOString(), groups: {} };
  for (const g of Object.keys(cfg.groups)) {
    try { out.groups[g] = convert(await loadPage(g), g); }
    catch (e) { console.error(`Group ${g}: ${e.message}`); }
  }
  if (!Object.keys(out.groups).length) { console.error("No group could be read. Stop."); process.exit(1); }
  const body = JSON.stringify({ ...out, builtAt: undefined });
  out.hash = crypto.createHash("sha256").update(body).digest("hex").slice(0, 16);
  fs.mkdirSync("site", { recursive: true });
  fs.writeFileSync("site/data.json", JSON.stringify(out));
  for (const [g, d] of Object.entries(out.groups)) { const s1 = Object.values(d.screens)[0]; if (process.env.SIM_DEBUG) console.log(g, JSON.stringify(s1).slice(0, 800)); } 
  for (const [g, d] of Object.entries(out.groups)) {
    let tot = 0; const un = [];
    const chk = (where) => (a) => { tot++; if (!a.go && !a.ov && !a.close) un.push(`${where} "${a.label || a.title}"`); };
    for (const s of Object.values(d.screens)) for (const it of s.items) { (it.buttons || []).forEach(chk(s.id)); if (it.btn) chk(s.id)(it.btn); (it.carousel || []).forEach(c => c.buttons.forEach(chk(s.id + " card " + c.title))); }
    for (const o of Object.values(d.overlays)) { o.rows.forEach(chk(o.id)); (o.cards || []).forEach(c => c.buttons.forEach(chk(o.id + " card " + c.title))); if (o.submit) chk(o.id)(o.submit); }
    console.log(`Group ${g}: ${Object.keys(d.screens).length} screens, ${Object.keys(d.overlays).length} overlays, ${d.flows.length} flows, ${tot} taps, ${un.length} not linked`);
    un.slice(0, 15).forEach(u => console.log("  not linked: " + u));
  }
  console.log(`hash ${out.hash}`);
}
if (import.meta.url === `file://${process.argv[1]}`) main();
