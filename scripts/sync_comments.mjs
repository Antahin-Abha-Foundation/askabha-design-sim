// Sheet -> Penpot: posts new simulator comments as Penpot comment threads on the exact board.
// Needs env SHEET_SYNC_KEY (GitHub secret) and PENPOT_TOKEN; the web app URL comes from sim.config.json.
// Skips quietly when not configured. Never prints secrets.
import fs from "node:fs";
import { rpc } from "./penpot_to_sim.mjs";

const cfg = JSON.parse(fs.readFileSync(new URL("../sim.config.json", import.meta.url)));
const url = cfg.commentsWebApp, key = process.env.SHEET_SYNC_KEY;
if (!url || !key) { console.log("Comments sync not configured (commentsWebApp or SHEET_SYNC_KEY missing). Skip."); process.exit(0); }

const res = await (await fetch(`${url}?action=pending&key=${encodeURIComponent(key)}`)).json();
if (!res.ok) { console.error("Sheet answered: " + res.error); process.exit(1); }
const rows = res.rows || [];
console.log(`${rows.length} new comments`);
// board positions from the built simulator files
const pos = {};
for (const f of fs.existsSync("site/sims") ? fs.readdirSync("site/sims") : []) {
  if (f === "index.json") continue;
  const d = JSON.parse(fs.readFileSync(`site/sims/${f}`));
  for (const b of Object.values(d.boards || {})) pos[b.id] = b;
}
const perBoard = {}, done = [];
for (const r of rows) {
  try {
    const b = pos[r.boardId];
    if (!r.fileId || !r.pageId || !r.boardId || !b) { done.push({ id: r.id, status: "no board", thread: "" }); continue; }
    const n = (perBoard[r.boardId] = (perBoard[r.boardId] || 0) + 1);
    const content = `💬 Simulator comment from ${r.name || "a reviewer"}:\n${r.text}`.slice(0, 2000);
    const t = await rpc("create-comment-thread", { fileId: r.fileId, pageId: r.pageId, frameId: r.boardId,
      position: { x: b.x + b.w - 40, y: b.y + 90 + (n - 1) * 44 }, content });
    done.push({ id: r.id, status: "in Penpot", thread: t?.id || "" });
  } catch (e) { console.error(`comment ${r.id}: ${e.message}`); }
}
if (done.length) {
  const m = await (await fetch(url, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ action: "mark", key, done }) })).json();
  console.log(`marked ${done.length}: ${m.ok ? "ok" : m.error}`);
}
