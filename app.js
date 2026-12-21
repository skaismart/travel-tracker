// 旅遊追蹤 — 前端
// 資料存在 localStorage；設定 Apps Script 網址後，會和 Google 試算表雙向同步。
(function () {
  "use strict";

  var SHEETS = ["trips", "itinerary", "expenses", "packing", "bookings"];
  var LS_DATA = "tt.data", LS_QUEUE = "tt.queue", LS_CFG = "tt.cfg", LS_UI = "tt.ui";

  var state = load(LS_DATA) || clone(window.SEED);
  var queue = load(LS_QUEUE) || [];          // 尚未送到試算表的變更
  var cfg = load(LS_CFG) || { url: "", key: "" };
  var ui = load(LS_UI) || { trip: state.trips[0] && state.trips[0].id, sec: "itinerary" };

  // ---------- 小工具 ----------
  function $(s) { return document.querySelector(s); }
  function load(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function fmt(n) { return Math.round(n).toLocaleString("zh-TW"); }
  function isTrue(v) { return v === true || v === "TRUE" || v === "true"; }
  function trip() { return state.trips.find(function (t) { return t.id === ui.trip; }) || state.trips[0]; }
  function rows(sheet) { return state[sheet].filter(function (r) { return r.trip === ui.trip; }); }
  var WEEK = ["日", "一", "二", "三", "四", "五", "六"];
  function dayLabel(d) {
    var dt = new Date(d + "T00:00:00");
    return (dt.getMonth() + 1) + "/" + dt.getDate() + "（" + WEEK[dt.getDay()] + "）";
  }
  function datesOf(t) {
    var out = [], d = new Date(t.start + "T00:00:00"), e = new Date(t.end + "T00:00:00");
    while (d <= e) {
      out.push(d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"));
      d.setDate(d.getDate() + 1);
    }
    return out;
  }
  function toTWD(r) {
    var amt = parseFloat(r.amount) || 0;
    if (r.currency === "TWD") return amt;
    var rate = parseFloat(trip().rate) || 0;
    return rate ? amt / rate : 0;
  }

  // ---------- 資料操作 ----------
  function persist() { save(LS_DATA, state); save(LS_QUEUE, queue); }

  function upsert(sheet, row) {
    var list = state[sheet], i = list.findIndex(function (r) { return r.id === row.id; });
    if (i >= 0) list[i] = row; else list.push(row);
    queue.push({ action: "upsert", sheet: sheet, row: row });
    persist(); render(); flush();
  }
  function remove(sheet, id) {
    state[sheet] = state[sheet].filter(function (r) { return r.id !== id; });
    queue.push({ action: "delete", sheet: sheet, id: id });
    persist(); render(); flush();
  }

  // ---------- 同步 ----------
  function setStatus(text, cls) { var b = $("#syncStatus"); b.textContent = text; b.className = "badge " + (cls || ""); }

  function api(body) {
    // 用 text/plain 避免 CORS preflight（Apps Script 不支援 OPTIONS）
    return fetch(cfg.url, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(Object.assign({ key: cfg.key }, body))
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j.ok) throw new Error(j.error || "同步失敗");
      return j;
    });
  }

  var flushing = false;
  function flush() {
    if (!cfg.url) { setStatus("本機模式"); queue = []; persist(); return Promise.resolve(); }
    if (flushing || !queue.length) return Promise.resolve();
    flushing = true;
    setStatus("同步中…", "warn");
    var batch = queue.slice();
    return api({ action: "batch", ops: batch }).then(function () {
      queue = queue.slice(batch.length);
      persist();
      setStatus(queue.length ? "待同步 " + queue.length : "已同步", queue.length ? "warn" : "ok");
    }).catch(function (e) {
      setStatus("離線，待同步 " + queue.length, "bad");
      console.warn(e);
    }).then(function () { flushing = false; });
  }

  function pull() {
    if (!cfg.url) { setStatus("本機模式"); return Promise.resolve(); }
    setStatus("同步中…", "warn");
    return flush().then(function () { return api({ action: "all" }); }).then(function (j) {
      var d = j.data, empty = SHEETS.every(function (s) { return !(d[s] && d[s].length); });
      if (empty) {
        // 試算表是空的：把目前資料整批寫進去
        return api({ action: "seed", data: state }).then(function () { setStatus("已同步", "ok"); });
      }
      SHEETS.forEach(function (s) { state[s] = d[s] || []; });
      state.packing.forEach(function (r) { r.done = isTrue(r.done); });
      if (!trip()) ui.trip = state.trips[0] && state.trips[0].id;
      persist(); render();
      setStatus(queue.length ? "待同步 " + queue.length : "已同步", queue.length ? "warn" : "ok");
    }).catch(function (e) {
      setStatus("無法連線試算表", "bad");
      console.warn(e);
    });
  }

  // ---------- 畫面 ----------
  function render() {
    save(LS_UI, ui);
    var t = trip();
    if (!t) return;

    // 行程分頁
    $("#tripTabs").innerHTML = state.trips.map(function (x) {
      return '<button data-trip="' + esc(x.id) + '" class="' + (x.id === t.id ? "active" : "") + '">' +
        esc(x.name) + "</button>";
    }).join("");

    // 摘要
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var start = new Date(t.start + "T00:00:00"), end = new Date(t.end + "T00:00:00");
    var days = Math.round((start - today) / 864e5), status;
    if (days > 0) status = "還有 " + days + " 天出發";
    else if (today <= end) status = "旅行中，第 " + (1 - days) + " 天";
    else status = "已結束";
    var spent = rows("expenses").reduce(function (s, r) { return s + toTWD(r); }, 0);
    var pk = rows("packing"), pkDone = pk.filter(function (r) { return r.done; }).length;
    $("#tripSummary").innerHTML =
      '<div><span class="k">日期</span><b>' + dayLabel(t.start) + " – " + dayLabel(t.end) + "</b></div>" +
      '<div><span class="k">倒數</span><b>' + status + "</b></div>" +
      '<div><span class="k">已花費</span><b>NT$ ' + fmt(spent) + "</b></div>" +
      '<div><span class="k">行李</span><b>' + pkDone + " / " + pk.length + "</b></div>";

    // 區塊分頁
    document.querySelectorAll(".section-tabs button").forEach(function (b) {
      b.classList.toggle("active", b.dataset.sec === ui.sec);
    });
    document.querySelectorAll(".sec").forEach(function (s) {
      s.classList.toggle("active", s.id === "sec-" + ui.sec);
    });

    // 表單日期範圍
    document.querySelectorAll('input[type=date]').forEach(function (inp) {
      inp.min = t.start; inp.max = t.end;
      if (!inp.value || inp.value < t.start || inp.value > t.end) inp.value = defaultDate(t);
    });

    renderItinerary(t); renderExpenses(t); renderPacking(); renderBookings();
  }

  function defaultDate(t) {
    var d = new Date(), s = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    return s >= t.start && s <= t.end ? s : t.start;
  }

  function renderItinerary(t) {
    var list = rows("itinerary");
    $("#listItinerary").innerHTML = datesOf(t).map(function (d, n) {
      var items = list.filter(function (r) { return r.date === d; })
        .sort(function (a, b) { return (a.time || "99").localeCompare(b.time || "99"); });
      return '<div class="day"><h3>' + dayLabel(d) + '<span class="dn">Day ' + (n + 1) + "</span></h3>" +
        (items.length ? items.map(function (r) {
          var map = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(r.place);
          return '<div class="row"><span class="t">' + esc(r.time || "") + '</span><div class="main">' + esc(r.place) +
            (r.note ? '<div class="note">' + esc(r.note) + "</div>" : "") + "</div>" +
            '<a href="' + map + '" target="_blank" rel="noopener">地圖</a>' +
            '<button class="del" data-del="itinerary" data-id="' + esc(r.id) + '" title="刪除">✕</button></div>';
        }).join("") : '<div class="empty">尚未安排</div>') + "</div>";
    }).join("");
  }

  function renderExpenses(t) {
    var list = rows("expenses").sort(function (a, b) { return b.date.localeCompare(a.date); });
    $("#rate").value = t.rate || "";
    var byCat = {}, byPayer = {}, total = 0;
    list.forEach(function (r) {
      var v = toTWD(r); total += v;
      byCat[r.category] = (byCat[r.category] || 0) + v;
      var p = r.payer || "未填";
      byPayer[p] = (byPayer[p] || 0) + v;
    });
    $("#expenseTotals").innerHTML = '<span><b>合計 NT$ ' + fmt(total) + "</b></span>" +
      Object.keys(byCat).map(function (k) { return "<span>" + esc(k) + " NT$ " + fmt(byCat[k]) + "</span>"; }).join("") +
      (Object.keys(byPayer).length > 1 ? Object.keys(byPayer).map(function (k) {
        return "<span>" + esc(k) + "付 NT$ " + fmt(byPayer[k]) + "</span>";
      }).join("") : "");
    $("#listExpenses").innerHTML = list.length ? list.map(function (r) {
      return "<tr><td>" + esc(r.date.slice(5).replace("-", "/")) + "</td><td>" + esc(r.item) + "</td><td>" + esc(r.category) +
        '</td><td class="num">' + esc(r.currency) + " " + fmt(parseFloat(r.amount) || 0) +
        '</td><td class="num">' + fmt(toTWD(r)) + "</td><td>" + esc(r.payer) +
        '</td><td><button class="del" data-del="expenses" data-id="' + esc(r.id) + '" title="刪除">✕</button></td></tr>';
    }).join("") : '<tr><td colspan="7" class="empty">還沒有記帳</td></tr>';
  }

  function renderPacking() {
    var list = rows("packing");
    var done = list.filter(function (r) { return r.done; }).length;
    $("#packingProgress").innerHTML = "<span>已準備 " + done + " / " + list.length + "</span>";
    $("#listPacking").innerHTML = list.map(function (r) {
      return '<li class="' + (r.done ? "done" : "") + '"><input type="checkbox" data-check="' + esc(r.id) + '"' +
        (r.done ? " checked" : "") + '><span class="lbl">' + esc(r.item) + "</span>" +
        (r.owner ? '<span class="own">' + esc(r.owner) + "</span>" : "") +
        '<button class="del" data-del="packing" data-id="' + esc(r.id) + '" title="刪除">✕</button></li>';
    }).join("") || '<li class="empty">清單是空的</li>';
  }

  function renderBookings() {
    var list = rows("bookings").sort(function (a, b) { return (a.when || "").localeCompare(b.when || ""); });
    $("#listBookings").innerHTML = list.map(function (r) {
      var when = r.when ? r.when.replace("T", " ").replace(" 00:00", "") : "";
      return '<div class="card"><button class="del" data-del="bookings" data-id="' + esc(r.id) + '" title="刪除">✕</button>' +
        '<div class="type">' + esc(r.type) + '</div><div class="title">' + esc(r.title) + "</div>" +
        (when ? '<div class="meta">' + esc(when) + "</div>" : "") +
        (r.code ? '<div class="meta">確認碼 <span class="code">' + esc(r.code) + "</span></div>" : "") +
        (r.note ? '<div class="meta">' + esc(r.note) + "</div>" : "") + "</div>";
    }).join("") || '<div class="empty">還沒有訂位資料</div>';
  }

  // ---------- 事件 ----------
  function formData(form) {
    var o = {};
    new FormData(form).forEach(function (v, k) { o[k] = String(v).trim(); });
    return o;
  }
  function bindForm(id, sheet, extra) {
    $(id).addEventListener("submit", function (e) {
      e.preventDefault();
      var row = Object.assign({ id: uid(), trip: ui.trip }, formData(e.target), extra || {});
      upsert(sheet, row);
      e.target.querySelectorAll("input:not([type=date])").forEach(function (i) { i.value = ""; });
    });
  }
  bindForm("#formItinerary", "itinerary");
  bindForm("#formExpenses", "expenses");
  bindForm("#formPacking", "packing", { done: false });
  bindForm("#formBookings", "bookings");

  document.addEventListener("click", function (e) {
    var b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.trip) { ui.trip = b.dataset.trip; render(); }
    else if (b.dataset.sec) { ui.sec = b.dataset.sec; render(); }
    else if (b.dataset.del) { if (confirm("確定刪除？")) remove(b.dataset.del, b.dataset.id); }
  });
  document.addEventListener("change", function (e) {
    var id = e.target.dataset && e.target.dataset.check;
    if (id) {
      var r = state.packing.find(function (x) { return x.id === id; });
      if (r) upsert("packing", Object.assign({}, r, { done: e.target.checked }));
    }
  });
  $("#rate").addEventListener("change", function (e) {
    var v = parseFloat(e.target.value);
    if (v > 0) upsert("trips", Object.assign({}, trip(), { rate: v }));
  });

  $("#btnSync").addEventListener("click", pull);
  $("#btnSettings").addEventListener("click", function () {
    $("#setUrl").value = cfg.url; $("#setKey").value = cfg.key;
    $("#dlgSettings").showModal();
  });
  $("#dlgSettings").addEventListener("close", function () {
    if ($("#dlgSettings").returnValue !== "ok") return;
    cfg = { url: $("#setUrl").value.trim(), key: $("#setKey").value.trim() };
    save(LS_CFG, cfg);
    pull();
  });

  render();
  pull();
})();
