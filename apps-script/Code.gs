/**
 * AskAbha simulator comments: Google Sheet + Apps Script web app (the middle step).
 * Setup (once): Extensions -> Apps Script -> paste this file -> Project settings -> Script properties:
 *   TEAM_CODE = a short passcode for the team (they type it once on the simulator page)
 *   SYNC_KEY  = a long random text (also saved as GitHub secret SHEET_SYNC_KEY)
 * Deploy -> New deployment -> Web app -> Execute as: Me -> Who has access: Anyone -> copy the URL.
 */
const SHEET = 'Comments';
const COLS = ['id', 'at', 'name', 'text', 'project', 'file', 'fileId', 'pageId', 'boardId', 'screenKey', 'screen', 'status', 'penpotThread'];

function sheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET);
  if (!sh) { sh = ss.insertSheet(SHEET); sh.appendRow(COLS); sh.setFrozenRows(1); }
  return sh;
}
function rows_() {
  const v = sheet_().getDataRange().getValues(); const h = v.shift();
  return v.map((r, i) => { const o = { _row: i + 2 }; h.forEach((k, j) => o[k] = r[j]); return o; });
}
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function prop_(k) { return PropertiesService.getScriptProperties().getProperty(k) || ''; }
const clean_ = (s, n) => String(s || '').replace(/[\u0000-\u001f]/g, ' ').slice(0, n);

function doGet(e) {
  const p = e.parameter || {};
  if (p.action === 'pending') {
    if (!prop_('SYNC_KEY') || p.key !== prop_('SYNC_KEY')) return out_({ ok: false, error: 'bad key' });
    return out_({ ok: true, rows: rows_().filter(r => r.status === 'new') });
  }
  if (p.action === 'list') {
    if (p.code !== prop_('TEAM_CODE')) return out_({ ok: false, error: 'bad passcode' });
    const rows = rows_().filter(r => !p.fileId || r.fileId === p.fileId)
      .map(r => ({ id: r.id, at: r.at, name: r.name, text: r.text, screenKey: r.screenKey, screen: r.screen, status: r.status }));
    return out_({ ok: true, rows });
  }
  return out_({ ok: true, service: 'askabha-sim-comments' });
}

function doPost(e) {
  let b = {};
  try { b = JSON.parse(e.postData.contents); } catch (x) { return out_({ ok: false, error: 'bad json' }); }
  const lock = LockService.getScriptLock(); lock.waitLock(10000);
  try {
    if (b.action === 'add') {
      if (b.code !== prop_('TEAM_CODE')) return out_({ ok: false, error: 'bad passcode' });
      if (!clean_(b.text, 2000).trim()) return out_({ ok: false, error: 'empty' });
      const id = Utilities.getUuid();
      sheet_().appendRow([id, new Date().toISOString(), clean_(b.name, 80), clean_(b.text, 2000), clean_(b.project, 120), clean_(b.file, 120),
        clean_(b.fileId, 40), clean_(b.pageId, 40), clean_(b.boardId, 40), clean_(b.screenKey, 80), clean_(b.screen, 160), 'new', '']);
      return out_({ ok: true, id });
    }
    if (b.action === 'mark') {
      if (!prop_('SYNC_KEY') || b.key !== prop_('SYNC_KEY')) return out_({ ok: false, error: 'bad key' });
      const sh = sheet_(); const st = COLS.indexOf('status') + 1, th = COLS.indexOf('penpotThread') + 1;
      const map = {}; rows_().forEach(r => map[r.id] = r._row);
      (b.done || []).forEach(d => { const r = map[d.id]; if (r) { sh.getRange(r, st).setValue(d.status || 'in Penpot'); sh.getRange(r, th).setValue(d.thread || ''); } });
      return out_({ ok: true });
    }
    return out_({ ok: false, error: 'unknown action' });
  } finally { lock.releaseLock(); }
}
