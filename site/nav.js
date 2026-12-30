/* Shared demo switcher: one small button on every page of this site. */
(() => {
  const me = document.currentScript, base = new URL(".", me.src);
  const pages = [
    ["r1/", "Release 1 demo (8 Jan)", "রিলিজ ১ ডেমো (৮ জানুয়ারি)"],
    ["demo/", "Full demo (all ideas)", "পুরো ডেমো (সব আইডিয়া)"],
    ["compare/", "Four designs compared", "চারটি ডিজাইনের তুলনা"],
    ["", "Penpot simulator", "Penpot সিমুলেটর"]
  ];
  const here = location.pathname.replace(/index\.html$/, ""), q = new URLSearchParams(location.search);
  let isCmp = false;
  const cur = p => p === "compare/" ? (isCmp || here.endsWith("/compare/")) : p ? here.endsWith("/" + p) : (here === base.pathname && !isCmp);
  const bn = () => document.body.classList.contains("bn");
  const keep = p => { if (!/^(r1|demo)\/$/.test(p)) return ""; const o = new URLSearchParams(location.search), n = new URLSearchParams();
    for (const k of ["lang", "v"]) if (o.get(k)) n.set(k, o.get(k)); const s = n.toString(); return s ? "?" + s : ""; };
  const css = `#dnav{position:fixed;left:14px;bottom:14px;z-index:9999;font:14px/1.3 system-ui,sans-serif}
#dnav>button{height:44px;padding:0 16px;border:0;border-radius:22px;background:#075E54;color:#fff;font:600 14px system-ui,sans-serif;box-shadow:0 2px 8px #0004;cursor:pointer}
#dnav>button:focus-visible,#dnav a:focus-visible{outline:3px solid #25D366;outline-offset:2px}
#dnav ul{display:none;position:absolute;left:0;bottom:52px;margin:0;padding:6px;list-style:none;background:#fff;color:#111;border-radius:12px;box-shadow:0 6px 24px #0005;min-width:250px}
#dnav.open ul{display:block}
#dnav a{display:block;padding:11px 12px;border-radius:8px;color:#111;text-decoration:none}
#dnav a:hover{background:#eef6f4}#dnav a[aria-current]{background:#075E54;color:#fff;font-weight:600}`;
  const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
  const box = document.createElement("nav"); box.id = "dnav"; box.setAttribute("aria-label", "Demos");
  const draw = () => {
    const L = bn() ? 2 : 1;
    box.innerHTML = `<button type="button" aria-expanded="${box.classList.contains("open")}">☰ ${bn() ? "ডেমো" : "Demos"}</button><ul>` +
      pages.map(p => `<li><a href="${new URL(p[0], base).href + keep(p[0])}"${cur(p[0]) ? ' aria-current="page"' : ""}>${p[L]}</a></li>`).join("") + "</ul>";
    box.firstChild.onclick = e => { e.stopPropagation(); box.classList.toggle("open"); draw(); };
  };
  document.addEventListener("click", e => { if (!box.contains(e.target) && box.classList.contains("open")) { box.classList.remove("open"); draw(); } });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && box.classList.contains("open")) { box.classList.remove("open"); draw(); } });
  new MutationObserver(draw).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  draw(); document.body.appendChild(box);
  if (q.has("sim")) fetch(new URL("sims/index.json", base), { cache: "no-store" }).then(r => r.json())
    .then(ix => { const c = ix.sims.find(x => x.kind === "compare"); isCmp = !!c && c.key === q.get("sim"); draw(); }).catch(() => {});
})();
