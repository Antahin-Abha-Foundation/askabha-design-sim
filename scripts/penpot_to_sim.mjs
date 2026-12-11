// Penpot -> simulator data.
// Scans every project of the Penpot team, finds pages whose name matches "pageMatch" (default "play")
// and that hold phone boards (a board with a child board named "Chat"), and writes:
//   site/sims/index.json          list of simulators (project, file, page)
//   site/sims/<key>.json          screens, overlays, flows, board positions
// Token comes only from the env var PENPOT_TOKEN (GitHub secret). Never print it.
// Offline test: node scripts/penpot_to_sim.mjs --snap <file.json>  (one page-objects snapshot)
import fs from "node:fs";
import crypto from "node:crypto";

const cfg = JSON.parse(fs.readFileSync(new URL("../sim.config.json", import.meta.url)));
const ROOT = "00000000-0000-0000-0000-000000000000";
const args = process.argv.slice(2);
const snap = args.includes("--snap") ? args[args.indexOf("--snap") + 1] : null;

export async function rpc(cmd, params) {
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

// ---------- helpers on page objects ----------
function textOf(o) {
  if (typeof o.characters === "string") return o.characters;
  const out = [];
  const walk = (n) => {
    if (!n) return;
    if (typeof n.text === "string") { out.push(n.text); return; }
    for (const c of n.children || []) walk(c);
    if (n.type === "paragraph") out.push("\n");
  };
  walk(o.content);
  return out.join("").replace(/\n+$/, "");
}
function pluginVal(o, key) {
  const pd = o.pluginData || {};
  if (typeof pd[key] === "string") return pd[key];
  for (const ns of Object.values(pd)) if (ns && typeof ns === "object" && typeof ns[key] === "string") return ns[key];
  return null;
}
const isPhone = (O, o) => o && o.type === "frame" && (o.shapes || []).some(id => O[id]?.name === "Chat");

export function convert(page) {
  const O = page.objects;
  const kids = (o) => (o.shapes || []).map(id => O[id]).filter(Boolean);
  const isRow = (o) => (o.layoutFlexDir || "").toString().startsWith("row");
  const ordered = (o) => kids(o).sort((a, b) => isRow(o) ? (Math.round(a.y / 40) - Math.round(b.y / 40)) || a.x - b.x : a.y - b.y || a.x - b.x);
  const allTexts = (o) => o.type === "text" ? [textOf(o)] : ordered(o).flatMap(allTexts);
  const tops = Object.values(O).filter(o => o.type === "frame" && o.parentId === ROOT && o.id !== ROOT);
  const key = (o) => pluginVal(o, "id") || o.id;
  const byId = Object.fromEntries(tops.map(o => [o.id, o]));
  const clickable = (o) => (o.interactions || []).some(i => (i.eventType || "click") === "click");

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
  // texts that are not inside a clickable board, and the clickable boards (deep)
  const split = (o) => {
    const texts = [], btns = [];
    const walk = (n) => { for (const c of ordered(n)) { if (c.type === "frame" && clickable(c)) btns.push(button(c)); else if (c.type === "text") texts.push(textOf(c)); else walk(c); } };
    walk(o); return { texts, btns };
  };

  const card = (o) => {
    const title = (o.name || "").replace(/^Card:\s*/, "");
    const btns = ordered(o).filter(c => clickable(c) || (c.name || "").startsWith("Card button")).map(button);
    const img = ordered(o).find(c => c.name === "Card image");
    if (img) {
      const body = ordered(o).find(c => c.name === "Card text");
      const it = ordered(img).filter(c => c.type === "text").map(textOf);
      const ti = it.findIndex(t => t.trim() === title.trim());
      const icon = ti > 0 ? it[0] : "", sub = ti >= 0 ? (it[ti + 1] || "") : (it[2] || "");
      return { icon, title, sub, color: img.fills?.[0]?.fillColor || "#0CA678", text: body ? allTexts(body).join("\n") : "", buttons: btns };
    }
    const tx = ordered(o).filter(c => c.type === "text");
    const head = tx[0] ? textOf(tx[0]) : title;
    const icon = head.endsWith(title) ? head.slice(0, head.length - title.length).trim() : "";
    const parts = tx[1] ? textOf(tx[1]).split(" · ") : [""];
    return { icon, title, sub: parts.slice(0, -1).join(" · "), color: tx[0]?.fills?.[0]?.fillColor || "#0CA678", text: parts.slice(-1)[0], buttons: btns };
  };
  const orderedCards = (o) => { const list = []; const walk = (n) => { for (const c of ordered(n)) { if (c.name?.startsWith("Card:")) list.push(card(c)); else walk(c); } }; walk(o); return list; };

  const screens = {}, overlays = {}, boards = {};
  for (const top of tops) {
    const id = key(top);
    boards[id] = { id: top.id, x: Math.round(top.x), y: Math.round(top.y), w: Math.round(top.width || 360) };
    const chat = kids(top).find(c => c.name === "Chat");
    if (chat) {
      const header = kids(top).find(c => c.name === "Header");
      const st = header ? allTexts(header) : [];
      const status = st.find(t => /online|typing/i.test(t)) || "online";
      const items = [];
      for (const c of ordered(chat)) {
        const n = c.name || "";
        if (n.startsWith("Note")) items.push({ note: allTexts(c).join(" ") });
        else if (n === "Teacher message") {
          const re = ordered(c).find(x => x.name?.startsWith("Bot reaction"));
          const t = allTexts(c).filter((x, i, a) => !(re && allTexts(re).includes(x))).join(" ").replace(/\s*✓✓\s*/g, " ").trim();
          items.push({ user: t, read: true, react: re ? allTexts(re).join("") : "" });
        }
        else if (n === "Typing indicator") items.push({ typing: true });
        else if (n.startsWith("Carousel")) {
          const tag = ordered(chat).find(x => x.name === "Swipe tag");
          items.push({ carousel: orderedCards(c), fullFrom: (tag && action(tag)?.ov) || null });
        }
        else if (n === "Swipe tag") continue;
        else if (clickable(c)) items.push({ btn: button(c), hi: n === "Say Hi" });
        else {
          const { texts, btns } = split(c);
          const t = texts.join("\n").trim();
          if (t || btns.length) items.push({ bot: t, buttons: btns, form: n === "Form message" });
        }
      }
      const after = (top.interactions || []).find(i => i.eventType === "after-delay" && byId[i.destination]);
      screens[id] = { id, name: top.name, status, items, after: after ? { go: key(byId[after.destination]), ms: after.delay || 1200 } : null };
    } else {
      const tt = kids(top).find(c => c.name === "Overlay title" || c.name === "List title");
      const title = (tt ? allTexts(tt)[0] : null) || top.name;
      const rowsBox = (n) => { const r = []; const walk = (m) => { for (const c of ordered(m)) { if (c.name?.startsWith("Row:")) r.push(c); else if (c.type === "frame") walk(c); } }; walk(n); return r; };
      const rows = rowsBox(top).map(r => { const t = allTexts(r); return { title: t[0] || "", sub: t[1] || "", ...action(r) }; });
      const fields = ordered(top).filter(c => c.name?.startsWith("Field:")).map(f => ({ label: f.name.slice(7), value: allTexts(f).join("\n") }));
      const submit = ordered(top).find(c => c.name?.startsWith("Form button"));
      const grid = kids(top).find(c => c.name === "Cards");
      const kind = rows.length ? "list" : fields.length ? "form" : grid ? "cards" : "toast";
      overlays[id] = { id, name: top.name, kind, title, rows, fields, submit: submit ? button(submit) : null,
        cards: grid ? orderedCards(grid) : [], text: kind === "toast" ? allTexts(top).slice(0, 4) : [] };
    }
  }
  for (const s of Object.values(screens)) for (const it of s.items) if (it.carousel && it.fullFrom && overlays[it.fullFrom]?.cards.length) {
    const rich = Object.fromEntries(it.carousel.map(c => [c.title, c]));
    it.carousel = overlays[it.fullFrom].cards.map(c => rich[c.title] ? { ...c, ...rich[c.title], buttons: c.buttons.length ? c.buttons : rich[c.title].buttons } : c);
  }
  const fl = page.options?.flows || page.flows || [];
  let flows = (Array.isArray(fl) ? fl : Object.values(fl)).map(f => ({ name: f.name, start: byId[f.startingFrame] ? key(byId[f.startingFrame]) : null })).filter(f => f.start && screens[f.start]);
  if (!flows.length) { const first = Object.values(screens).sort((a, b) => boards[a.id].y - boards[b.id].y || boards[a.id].x - boards[b.id].x)[0]; if (first) flows = [{ name: "Start", start: first.id }]; }
  return { flows, screens, overlays, boards };
}

function linkCheck(d) {
  let tot = 0; const un = [];
  const chk = (where) => (a) => { tot++; if (!a.go && !a.ov && !a.close) un.push(`${where} "${a.label || a.title}"`); };
  for (const s of Object.values(d.screens)) for (const it of s.items) { (it.buttons || []).forEach(chk(s.id)); if (it.btn) chk(s.id)(it.btn); (it.carousel || []).forEach(c => c.buttons.forEach(chk(s.id + " card " + c.title))); }
  for (const o of Object.values(d.overlays)) { o.rows.forEach(chk(o.id)); (o.cards || []).forEach(c => c.buttons.forEach(chk(o.id + " card " + c.title))); if (o.submit) chk(o.id)(o.submit); }
  return { tot, un };
}

async function discover() {
  const re = new RegExp(cfg.pageMatch || "play", "i");
  const found = [];
  const projects = await rpc("get-projects", { teamId: cfg.teamId });
  for (const p of projects) {
    if ((cfg.excludeProjects || []).includes(p.name) || (cfg.excludeProjects || []).includes(p.id)) continue;
    const files = await rpc("get-project-files", { projectId: p.id });
    for (const f of files) {
      let file;
      try { file = await rpc("get-file", { id: f.id }); } catch (e) { console.error(`skip file "${f.name}": ${e.message}`); continue; }
      const idx = file.data?.pagesIndex || {};
      const order = file.data?.pages || Object.keys(idx);
      for (const pid of order) {
        const pg = idx[pid]; if (!pg || !re.test(pg.name || "")) continue;
        const O = pg.objects || {};
        const phones = Object.values(O).filter(o => o.parentId === ROOT && isPhone(O, o)).length;
        if (phones < (cfg.minPhones || 3)) continue;
        found.push({ project: p.name, projectId: p.id, file: f.name, fileId: f.id, page: pg.name, pageId: pid, modifiedAt: f.modifiedAt || null, data: { id: pid, ...pg } });
      }
    }
  }
  return found;
}

// Share link (view + comment by any Penpot user) and the Penpot comments of this page.
async function penpotExtras(s, d) {
  const out = {};
  const bundle = await rpc("get-view-only-bundle", { fileId: s.fileId });
  const names = {}; for (const u of [...(bundle.users || []), ...(bundle.profiles || [])]) if (u?.id) names[u.id] = u.fullname || u.name || "";
  if (cfg.shareLinks) {
    let link = (bundle.shareLinks || []).find(l => (l.pages || []).includes(s.pageId) && l.whoComment === "all");
    if (!link) { link = await rpc("create-share-link", { fileId: s.fileId, whoComment: "all", whoInspect: "team", pages: [s.pageId] }); console.log("  created share link"); }
    out.shareId = link.id;
  }
  if (cfg.showComments) {
    const byBoard = Object.fromEntries(Object.entries(d.boards).map(([k, b]) => [b.id, k]));
    const threads = (await rpc("get-comment-threads", { fileId: s.fileId })).filter(t => t.pageId === s.pageId);
    out.comments = [];
    for (const t of threads) {
      let items = [{ name: t.ownerFullname || names[t.ownerId] || "Reviewer", text: t.content, at: t.createdAt }];
      if ((t.countComments || 1) > 1) {
        const cs = await rpc("get-comments", { threadId: t.id });
        items = cs.map(c => ({ name: c.ownerFullname || names[c.ownerId] || "Reviewer", text: c.content, at: c.createdAt }));
      }
      out.comments.push({ id: t.id, seqn: t.seqn, screenKey: byBoard[t.frameId] || null, resolved: !!t.isResolved, items });
    }
    console.log(`  ${out.comments.length} Penpot comment threads`);
  }
  return out;
}

async function main() {
  const list = snap ? [{ project: "Snapshot", projectId: "snap", file: "Snapshot", fileId: "snap", page: "Play", pageId: "snap", data: JSON.parse(fs.readFileSync(snap)) }] : await discover();
  fs.rmSync("site/sims", { recursive: true, force: true });
  fs.mkdirSync("site/sims", { recursive: true });
  const index = [];
  for (const s of list) {
    let d;
    try { d = convert(s.data); } catch (e) { console.error(`convert failed for ${s.file} / ${s.page}: ${e.message}`); continue; }
    const k = crypto.createHash("sha1").update(s.fileId + "/" + s.pageId).digest("hex").slice(0, 12);
    const label = cfg.labels?.[s.fileId] || s.file;
    const body = { key: k, project: s.project, file: s.file, label, page: s.page, fileId: s.fileId, pageId: s.pageId, ...d };
    if (!snap) { try { Object.assign(body, await penpotExtras(s, d)); } catch (e) { console.error(`  share link / comments: ${e.message}`); } }
    fs.writeFileSync(`site/sims/${k}.json`, JSON.stringify(body));
    const { tot, un } = linkCheck(d);
    index.push({ key: k, project: s.project, projectId: s.projectId, file: s.file, label, page: s.page, fileId: s.fileId, pageId: s.pageId,
      screens: Object.keys(d.screens).length, overlays: Object.keys(d.overlays).length, flows: d.flows.length, taps: tot, unlinked: un.length,
      hash: crypto.createHash("sha256").update(JSON.stringify(body)).digest("hex").slice(0, 12) });
    console.log(`${s.project} / ${s.file} / ${s.page}: ${Object.keys(d.screens).length} screens, ${Object.keys(d.overlays).length} overlays, ${d.flows.length} flows, ${tot} taps, ${un.length} not linked`);
    un.slice(0, 8).forEach(u => console.log("  not linked: " + u));
  }
  const dup = index.map(i => i.key).filter((k, i, a) => a.indexOf(k) !== i); if (dup.length) { console.error("Duplicate keys: " + dup.join(", ")); process.exit(1); }
  if (!index.length) { console.error("No simulator page found. Stop."); process.exit(1); }
  index.sort((a, b) => a.project.localeCompare(b.project) || a.label.localeCompare(b.label));
  const hash = crypto.createHash("sha256").update(JSON.stringify(index.map(i => i.hash))).digest("hex").slice(0, 16);
  fs.writeFileSync("site/sims/index.json", JSON.stringify({ penpotBase: cfg.penpotBase, teamId: cfg.teamId, commentsWebApp: cfg.commentsWebApp || "", builtAt: new Date().toISOString(), hash, sims: index }));
  fs.writeFileSync("site/data.json", JSON.stringify({ hash })); // used by the workflow to skip unchanged deploys
  console.log(`${index.length} simulators, hash ${hash}`);
}
if (import.meta.url === `file://${process.argv[1]}`) main().catch(e => { console.error(e.message); process.exit(1); });
