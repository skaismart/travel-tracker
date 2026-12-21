# 旅行手帳（可共同編輯版）

手機 App 風格的行程網頁：每日行程、旅遊記帳、行前清單、資訊。旅伴拿到網址就能看、能改，資料存在 Google 試算表。

- `index.html`：網頁（Apps Script 的 HTML 檔，名稱要叫 `index`）
- `Code.gs`：Apps Script 後端。初始行程資料（SEED）不放在 repo，部署時另外貼。

部署：試算表 → 擴充功能 → Apps Script → 貼上兩個檔案 → 部署 → 網頁應用程式（執行身分：我；存取：任何人）。
網址加 `?t=seoul` 或 `?t=busan`。
