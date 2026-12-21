/**
 * 旅遊手帳 — Google Apps Script 後端（Google 試算表當資料庫）
 *
 * 安裝：
 * 1. 新建一個 Google 試算表 → 擴充功能 → Apps Script
 * 2. 把這整個檔案貼進 Code.gs（取代原本內容）→ 存檔
 * 3. 部署 → 新增部署作業 → 類型選「網頁應用程式」（不要選「程式庫」）
 *    執行身分：我　　誰可以存取：所有人
 * 4. 複製結尾是 /exec 的網址，貼到 HTML 的 DEFAULT_GAS_URL
 *
 * 之後改了這個檔案：部署 → 管理部署作業 → 編輯（鉛筆）→ 版本選「新版本」→ 部署（網址不變）
 *
 * 資料表「trips」：A 欄行程代碼、B 欄更新時間、C 欄起放 JSON（太長會自動分到後面幾欄）
 */

var SHEET_NAME = "trips";
var CHUNK = 45000; // 每格上限 50,000 字，留一點空間

// 讀取：GET ?code=SEOUL2027
function doGet(e) {
  var code = String((e && e.parameter && e.parameter.code) || "").trim();
  if (!code) return out_({ status: "ok", msg: "旅遊手帳 API 運作中，請帶 ?code=行程代碼" });
  var rec = read_(code);
  return out_({ status: "ok", code: code, data: rec ? rec.data : null, updatedAt: rec ? rec.updatedAt : null });
}

// 寫入：POST（Content-Type: text/plain）內容為 JSON
//   { code, action: "init", data }            試算表裡還沒有這個代碼時，寫入初始資料
//   { code, action: "ops", ops: [...] }       套用變更（新增／修改／刪除／排序），回傳最新完整資料
//   { code, action: "replace", data }         整份覆蓋（手動匯入用）
function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var q = JSON.parse(e.postData.contents);
    var code = String(q.code || "").trim();
    if (!code) return out_({ status: "error", error: "缺少行程代碼" });
    var rec = read_(code), data = rec ? rec.data : null;

    if (q.action === "init") {
      if (!data) data = q.data || {};
    } else if (q.action === "ops") {
      if (!data) data = q.base || {};
      (q.ops || []).forEach(function (op) { apply_(data, op); });
    } else if (q.action === "replace") {
      data = q.data || {};
    } else {
      return out_({ status: "error", error: "未知動作：" + q.action });
    }
    var at = write_(code, data);
    return out_({ status: "ok", code: code, data: data, updatedAt: at });
  } catch (err) {
    return out_({ status: "error", error: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

// 套用一個變更
//   { type: "upsert", col: "items", item: {...} }   依 id 新增或取代
//   { type: "delete", col: "items", id: "..." }
//   { type: "reorder", col: "items", ids: [...] }    依陣列順序寫入 order
//   { type: "set", key: "rate", value: 0.025 }       設定單一欄位
function apply_(data, op) {
  if (op.type === "set") { data[op.key] = op.value; return; }
  var list = data[op.col] = data[op.col] || [];
  if (op.type === "upsert") {
    var i = indexOf_(list, op.item.id);
    if (i >= 0) list[i] = op.item; else list.push(op.item);
  } else if (op.type === "delete") {
    var j = indexOf_(list, op.id);
    if (j >= 0) list.splice(j, 1);
  } else if (op.type === "reorder") {
    op.ids.forEach(function (id, n) { var k = indexOf_(list, id); if (k >= 0) list[k].order = n; });
  }
}
function indexOf_(list, id) { for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return i; return -1; }

function sheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME);
    sh.getRange(1, 1, 1, 3).setValues([["code", "updatedAt", "json"]]).setFontWeight("bold");
    sh.setFrozenRows(1);
  }
  return sh;
}
function rowOf_(sh, code) {
  var n = sh.getLastRow() - 1;
  if (n < 1) return -1;
  var codes = sh.getRange(2, 1, n, 1).getDisplayValues();
  for (var i = 0; i < codes.length; i++) if (codes[i][0] === code) return i + 2;
  return -1;
}
function read_(code) {
  var sh = sheet_(), r = rowOf_(sh, code);
  if (r < 0) return null;
  var w = sh.getLastColumn(), vals = sh.getRange(r, 1, 1, Math.max(w, 3)).getValues()[0];
  var json = vals.slice(2).join("");
  if (!json) return null;
  return { data: JSON.parse(json), updatedAt: String(vals[1]) };
}
function write_(code, data) {
  var sh = sheet_(), r = rowOf_(sh, code), at = new Date().toISOString();
  var json = JSON.stringify(data), parts = [];
  for (var i = 0; i < json.length; i += CHUNK) parts.push(json.slice(i, i + CHUNK));
  if (r < 0) r = sh.getLastRow() + 1;
  var oldW = Math.max(sh.getLastColumn(), 3);
  sh.getRange(r, 1, 1, oldW).clearContent();
  sh.getRange(r, 1, 1, 2 + parts.length).setNumberFormat("@").setValues([[code, at].concat(parts)]);
  return at;
}
function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
