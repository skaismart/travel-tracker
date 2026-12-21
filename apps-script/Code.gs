/**
 * 旅遊追蹤 — Google 試算表後端（Google Apps Script）
 *
 * 1. 在試算表選「擴充功能 → Apps Script」，把這個檔案的內容整個貼上。
 * 2. 左邊「專案設定 → 指令碼屬性」新增 API_KEY，值自己設一串密碼。
 * 3. 「部署 → 新增部署作業 → 網頁應用程式」：執行身分 = 我，存取權 = 任何人。
 * 4. 把部署網址和 API_KEY 填到網頁右上角的 ⚙ 設定。
 */

var COLUMNS = {
  trips:     ["id", "name", "start", "end", "currency", "rate"],
  itinerary: ["id", "trip", "date", "time", "place", "note"],
  expenses:  ["id", "trip", "date", "item", "category", "amount", "currency", "payer"],
  packing:   ["id", "trip", "item", "owner", "done"],
  bookings:  ["id", "trip", "type", "title", "when", "code", "note"]
};

function doGet() {
  return json({ ok: true, msg: "旅遊追蹤 API 運作中" });
}

function doPost(e) {
  try {
    var req = JSON.parse(e.postData.contents);
    var key = PropertiesService.getScriptProperties().getProperty("API_KEY");
    if (!key || req.key !== key) return json({ ok: false, error: "密鑰錯誤" });

    var lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      switch (req.action) {
        case "all":   return json({ ok: true, data: readAll() });
        case "batch": req.ops.forEach(applyOp); return json({ ok: true });
        case "seed":  seed(req.data); return json({ ok: true });
        default:      return json({ ok: false, error: "未知動作 " + req.action });
      }
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    return json({ ok: false, error: String(err) });
  }
}

function json(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/** 取得分頁，不存在就建立；全部設成純文字格式，避免日期、時間被自動轉換。 */
function sheet(name) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    var cols = COLUMNS[name];
    sh.getRange(1, 1, sh.getMaxRows(), cols.length).setNumberFormat("@");
    sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight("bold");
    sh.setFrozenRows(1);
  }
  return sh;
}

function readAll() {
  var out = {};
  Object.keys(COLUMNS).forEach(function (name) {
    var cols = COLUMNS[name], sh = sheet(name), n = sh.getLastRow() - 1;
    out[name] = n < 1 ? [] : sh.getRange(2, 1, n, cols.length).getDisplayValues()
      .filter(function (r) { return r[0]; })
      .map(function (r) {
        var o = {};
        cols.forEach(function (c, i) { o[c] = r[i]; });
        return o;
      });
  });
  return out;
}

function toRow(name, obj) {
  return COLUMNS[name].map(function (c) { return obj[c] == null ? "" : String(obj[c]); });
}

function findRow(sh, id) {
  var n = sh.getLastRow() - 1;
  if (n < 1) return -1;
  var ids = sh.getRange(2, 1, n, 1).getDisplayValues();
  for (var i = 0; i < ids.length; i++) if (ids[i][0] === id) return i + 2;
  return -1;
}

function applyOp(op) {
  if (!COLUMNS[op.sheet]) throw new Error("未知分頁 " + op.sheet);
  var sh = sheet(op.sheet);
  if (op.action === "upsert") {
    var row = toRow(op.sheet, op.row), r = findRow(sh, op.row.id);
    if (r > 0) sh.getRange(r, 1, 1, row.length).setValues([row]);
    else sh.appendRow(row);
  } else if (op.action === "delete") {
    var d = findRow(sh, op.id);
    if (d > 0) sh.deleteRow(d);
  }
}

function seed(data) {
  Object.keys(COLUMNS).forEach(function (name) {
    var rows = (data[name] || []).map(function (o) { return toRow(name, o); });
    if (rows.length) sheet(name).getRange(2, 1, rows.length, COLUMNS[name].length).setValues(rows);
  });
}
