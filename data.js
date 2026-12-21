// 初始資料：第一次打開、還沒連 Google 試算表時用。
// 連上試算表後，資料以試算表為準（試算表是空的時候會自動把這裡的資料寫進去）。
window.SEED = {
  trips: [
    { id: "busan", name: "釜山", start: "2027-01-20", end: "2027-01-24", currency: "KRW", rate: 45 },
    { id: "seoul", name: "首爾", start: "2027-01-29", end: "2027-02-04", currency: "KRW", rate: 45 }
  ],
  itinerary: [
    { id: "i1", trip: "seoul", date: "2027-01-29", time: "", place: "松山機場 → 金浦機場", note: "去程" },
    { id: "i2", trip: "seoul", date: "2027-01-29", time: "", place: "入住 Grand Mercure Ambassador Residences 龍山", note: "兩房套房，住 6 晚" },
    { id: "i3", trip: "seoul", date: "2027-02-04", time: "", place: "仁川機場 → 桃園機場", note: "回程（晚班）" }
  ],
  expenses: [],
  packing: [
    "護照", "機票 / 電子登機證", "韓元現金", "信用卡", "T-money 交通卡", "網卡 / eSIM",
    "轉接頭（韓國 220V 圓腳）", "行動電源", "手機充電線", "羽絨外套", "發熱衣", "手套", "毛帽",
    "圍巾", "暖暖包", "保濕乳液 / 護唇膏", "常備藥", "牙刷牙膏", "換洗衣物", "雨傘"
  ].flatMap(function (item, n) {
    return ["busan", "seoul"].map(function (t) {
      return { id: "p" + t + n, trip: t, item: item, owner: "", done: false };
    });
  }),
  bookings: [
    { id: "b1", trip: "seoul", type: "機票", title: "去程 松山 → 金浦", when: "2027-01-29T00:00", code: "", note: "Trip.com 機加酒" },
    { id: "b2", trip: "seoul", type: "飯店", title: "Grand Mercure Ambassador Residences 龍山", when: "2027-01-29T15:00", code: "", note: "兩房套房，1/29–2/4 共 6 晚" },
    { id: "b3", trip: "seoul", type: "機票", title: "回程 仁川 → 桃園", when: "2027-02-04T00:00", code: "", note: "晚班" }
  ]
};
