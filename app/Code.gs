/**
 * 旅行手帳 — Google Apps Script（網頁＋試算表）
 * 1. 新建 Google 試算表 → 擴充功能 → Apps Script
 * 2. 貼上這個 Code.gs，另外新增 HTML 檔案「index」貼上 index.html
 * 3. 部署 → 新增部署作業 → 網頁應用程式；執行身分：我；誰可以存取：任何人
 * 4. 網址後面加 ?t=seoul 或 ?t=busan，分享給旅伴
 */
var SEED = {};
var COLS = ["id","trip","kind","date","time","cat","tag","sub","title","kr","note","meta","amount","currency","done","sort","by","updated"];

function doGet(e) {
  var t = (e && e.parameter && e.parameter.t) || "seoul";
  if (t !== "seoul" && t !== "busan") t = "seoul";
  var tpl = HtmlService.createTemplateFromFile("index");
  tpl.trip = t;
  return tpl.evaluate()
    .setTitle(t === "busan" ? "釜山・慶州 4天3夜手帳" : "首爾 7 天家庭手帳")
    .addMetaTag("viewport", "width=device-width, initial-scale=1, viewport-fit=cover")
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function sheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), s = ss.getSheetByName("items");
  if (!s) {
    s = ss.insertSheet("items");
    s.getRange(1, 1, s.getMaxRows(), COLS.length).setNumberFormat("@");
    s.getRange(1, 1, 1, COLS.length).setValues([COLS]).setFontWeight("bold");
    s.setFrozenRows(1);
  }
  return s;
}
function rows_() { var s = sheet_(), n = s.getLastRow() - 1; return n < 1 ? [] : s.getRange(2, 1, n, COLS.length).getDisplayValues(); }
function obj_(r) { var o = {}; COLS.forEach(function (c, i) { o[c] = r[i]; }); return o; }
function row_(it) { return COLS.map(function (c) { return it[c] == null ? "" : String(it[c]); }); }
function find_(id) { var r = rows_(); for (var i = 0; i < r.length; i++) if (r[i][0] === id) return i + 2; return -1; }
function lock_(fn) { var l = LockService.getScriptLock(); l.waitLock(20000); try { return fn(); } finally { l.releaseLock(); } }

function apiList(trip) {
  return lock_(function () {
    var list = rows_().filter(function (r) { return r[0] && r[1] === trip; });
    if (!list.length && SEED[trip]) {
      var now = new Date().toISOString(), s = sheet_();
      var data = SEED[trip].map(function (it) { it.updated = now; return row_(it); });
      s.getRange(s.getLastRow() + 1, 1, data.length, COLS.length).setNumberFormat("@").setValues(data);
      list = rows_().filter(function (r) { return r[0] && r[1] === trip; });
    }
    return list.map(obj_);
  });
}
function apiUpsert(it) {
  return lock_(function () {
    it.updated = new Date().toISOString();
    var s = sheet_(), at = find_(it.id), r = row_(it);
    if (at > 0) s.getRange(at, 1, 1, COLS.length).setValues([r]);
    else { var n = s.getLastRow() + 1; s.getRange(n, 1, 1, COLS.length).setNumberFormat("@").setValues([r]); }
    return true;
  });
}
function apiDelete(id) { return lock_(function () { var at = find_(id); if (at > 0) sheet_().deleteRow(at); return true; }); }
