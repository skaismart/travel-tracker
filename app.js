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
    renderEssentials(t); renderExchange(t); renderFood(t); renderWeather(t);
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

  function renderEssentials(t) {
    var isSeoul = t.id === "seoul";
    var checklist = [
        { title: "護照有效期與姓名拼音", text: "確認護照有效、姓名與機票／飯店完全一致。", urgent: "出發前 2 週" },
        { title: "入境資料申請", text: "出發前至韓國官方入境／申報網站確認是否需填寫電子入境卡（Q-Code、旅客申報等），不要只依第三方連結。", urgent: "出發前 3 天" },
        { title: "快速通關／自動通關", text: "確認是否符合 Smart Pass 或自動通關資格；若需登記，先檔案留存，不要預設可直接通關。", urgent: "出發前確認" },
        { title: "旅行保險與緊急聯絡", text: "保單、血型／過敏資訊、家人聯絡方式及飯店地址各人隨身保存。", urgent: "出發前 1 天" },
        { title: "信用卡與現金備份", text: "通知銀行出國、多張卡分開保管；實際現金依消費習慣帶，但保留小額 KRW。", urgent: "出發前" }
    ];
    $("#entryChecklist").innerHTML = checklist.map(function (x) {
        return '<article class="info-card"><span class="tag">' + esc(x.urgent) + "</span><h3>" + esc(x.title) +
          "</h3><p>" + esc(x.text) + "</p></article>";
    }).join("");

    var transport = isSeoul ? [
        { title: "金浦機場 → 市區", text: "機場鐵道 AREX、機場巴士或計程車；若要住龍山，確認列車／公車是否經過目的地站。", label: "機場交通" },
        { title: "仁川機場 → 首爾", text: "AREX 一般列車較便宜直達首爾站；直達列車較快。機場巴士依飯店附近站牌選擇。", label: "機場交通" },
        { title: "市區交通卡", text: "建議全員準備實體 T-money；部分便利商店可補卡，地鐵與公車可共用。", label: "交通卡" },
        { title: "龍山 ↔ 西面／明洞", text: "依 Airbnb／飯店最接近站點規劃；地鐵換乘前先查即時出口與步行距離。", label: "市區移動" }
    ] : [
        { title: "金海機場 → 西面", text: "可搭輕軟鐵／地鐵；若有行李，機場巴士或計程車可能更省力。", label: "機場交通" },
        { title: "釜山市區交通卡", text: "使用 T-money；地鐵、一般巴士可以共用，不同優惠與退卡規則需現場確認。", label: "交通卡" },
        { title: "西面中心區", text: "西面地鐵站出口密集；先記住飯店所在出口或最近出口再出站。", label: "住宿移動" },
        { title: "海雲台／廣安里", text: "地鐵＋步行較省錢；晚間或多人可比算計程車與公車時間。", label: "市區移動" }
    ];
    $("#transportGuide").innerHTML = transport.map(function (x) {
        return '<article class="card"><div class="type">' + esc(x.label) + "</div><div class=\"title\">" +
          esc(x.title) + "</div><div class=\"meta\">" + esc(x.text) + "</div></article>";
    }).join("");
  }

  function renderExchange(t) {
    $("#calcRate").value = t.rate || 45;
    var twdInput = $("#calcTwd");
    var rateInput = $("#calcRate");
    function calculate() {
        var twd = Math.max(0, parseFloat(twdInput.value) || 0);
        var rate = Math.max(0, parseFloat(rateInput.value) || 0);
        $("#calcResult").innerHTML =
          '<b>約 ₩' + fmt(twd * rate) + "</b>" +
          "<span>以 1 TWD = " + rate + " KRW 試算；實際依櫃位即時匯率及手續費而定。</span>";
    }
    twdInput.oninput = calculate;
    rateInput.oninput = calculate;
    calculate();

    var advice = t.id === "seoul" ? [
        "建議原則：信用卡為主，韓元現金為補充；不要把所有現金放在同一處。",
        "機場只換少量（約 NT$ 1,500–3,000 等值），使用交通卡、餐飲與緊急計程車。",
        "其他現金分批在市區銀行或大型換匯櫃位比；以即時匯率、手續費合併比較。",
        "多人行程可分開攜帶：每人至少帶一張可刷卡、另一張備用卡，並記下緊急解卡方式。",
        "若行程 7 天、多人且多餐飲／購物，實際預算應依你們的飯店、門票與購物安排另列。"
    ] : [
        "建議原則：信用卡為主，韓元現金為補充；西面便利商店與交通仍建議保留小額現金。",
        "機場只換少量（約 NT$ 1,500–3,000 等值），主要預算交給市區換匯、信用卡或提款。",
        "烤肉、豬肉湯飯、海鮮與咖啡店可分別設定每日餐飲上限。",
        "行李、購物與交通以外，再預留每人約 10% 緊急預算。",
        "多人行程可由一人記帳、付款人分攔，定期匯整花費。"
    ];
    $("#cashAdvice").innerHTML = advice.map(function (x) {
        return '<div class="advice-item"><span>✓</span><p>' + esc(x) + "</p></div>";
    }).join("");
  }

  function renderFood(t) {
    var seoul = t.id === "seoul";
    $("#foodTitle").text = seoul ? "首爾美食推薦" : "西面美食推薦";
    $("#foodTitle").textContent = seoul ? "首爾美食推薦" : "西面美食推薦";
    $("#foodHint").textContent = seoul ?
        "龍山／市區為主的參考清單；營業日、預約與最後點餐請出發前重新確認。" :
        "西面地區為主，適合烤肉、豬肉湯飯與夜市／商圈散策。";

    var busan = [
        { name: "西面豬肉湯飯", type: "必吃", text: "選位於西面地鐵站附近、營業時間與Google Maps評價一致的店。先確認是否現場排隊、可否多人入座。", area: "西面" },
        { name: "西面韓式烤肉", type: "烤肉", text: "優先找炭烤／現場代烤、明確公價與人均費用的店；兩人份以上可比較套餐。", area: "西面" },
        { name: "南浦洞 BIFF 街小吃", type: "小吃", text: "魚糕、糖餅、辣炒年糕、章魚等適合散步試吃；國際市場也可搭配午餐。", area: "南浦洞" },
        { name: "札嘎其市場海鮮", type: "海鮮", text: "選擁有明確價目／重量的攤位，先問每份價格與清潔費；海鮮是否料理也要先確認。", area: "札嘎其" },
        { name: "甘川文化村咖啡／茶點", text: "", type: "下午茶", area: "甘川洞" }
    ];
    var seo = [
        { name: "龍山／明洞烤肉", type: "烤肉", text: "飯店附近先找熟客評價，確認是否需要預約、是否另收服務費及煙火通風。", area: "龍山／明洞" },
        { name: "豬肉湯飯／雪濃湯", type: "韓式定食", text: "選營業中且價格透明的店；首爾多為單人用餐友善，也適合大人隨到隨吃。", area: "市區" },
        { name: "廣藏市場小吃", type: "傳統市場", text: "生拌腸、紫菜飯捲、韓式煎餅可分食；注意衛生與座位排隊。", area: "鐘路" },
        { name: "弘大／梨泰院美食街", type: "夜間", text: "適合晚餐、甜點與夜間散步；選地鐵末班前或預留回程交通。", area: "弘大／梨泰院" }
    ];
    var list = seoul ? seo : busan;
    $("#foodList").innerHTML = list.map(function (x) {
        return '<article class="card"><div class="type">' + esc(x.type) + " · " + esc(x.area) +
          "</div><div class=\"title\">" + esc(x.name) + "</div>" +
          (x.text ? '<div class="meta">' + esc(x.text) + "</div>" : "") +
          '<a class="map-link" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=' +
          encodeURIComponent((seoul ? "首爾 " : "釜山 西面 ") + x.name) + '">在 Google 地圖查看</a></article>';
    }).join("");
  }

  function weatherCode(code) {
    if (code === 0) return "晴朗";
    if (code >= 1 && code <= 3) return "多雲";
    if (code >= 45 && code <= 48) return "霧";
    if (code >= 51 && code <= 67) return "雨";
    if (code >= 71 && code <= 77) return "雪";
    if (code >= 80 && code <= 82) return "陣雨";
    if (code >= 95) return "雷雨";
    return "天氣變化";
  }

  function renderWeather(t) {
    var isSeoul = t.id === "seoul";
    var lat = isSeoul ? 37.5665 : 35.1796;
    var lon = isSeoul ? 126.9780 : 129.0756;
    $("#weatherGrid").innerHTML = '<div class="empty">選擇「更新即時預報」載入釜山／首爾天氣。</div>';
    $("#btnWeather").onclick = function () {
        var url = "https://api.open-meteo.com/v1/forecast?latitude=" + lat + "&longitude=" + lon +
          "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=Asia%2FSeoul&forecast_days=7";
        $("#weatherGrid").innerHTML = '<div class="empty">載入預報中…</div>';
        fetch(url).then(function (r) { if (!r.ok) throw new Error("weather"); return r.json(); })
          .then(function (d) {
            var daily = d.daily;
            $("#weatherGrid").innerHTML = daily.time.map(function (date, i) {
              return '<article class="weather-card"><b>' + date.slice(5).replace("-", "/") + "</b><span>" +
                weatherCode(daily.weather_code[i]) + "</span><strong>" + Math.round(daily.temperature_2m_min[i]) +
                "° / " + Math.round(daily.temperature_2m_max[i]) + "°C</strong><small>降雨率 " +
                (daily.precipitation_probability_max[i] || 0) + "%</small></article>";
            }).join("");
            var now = new Date();
            $("#weatherUpdated").textContent = "更新：" + now.toLocaleString("zh-TW");
          }).catch(function () {
            $("#weatherGrid").innerHTML = '<div class="empty">無法取得即時預報；請直接查看中央氣象／韓國氣象廳。</div>';
          });
    };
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
