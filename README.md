# POE2 價格查詢＋炸墳流言表

給朋友一起用的小工具：查 POE2 通貨與傳奇價格（中文／英文名、縮圖、D／C／E 單位切換），
加上探險炸墳流言表。價格每小時自動更新。

- 聯盟：Conquerors of Wraeclast（國際服）
- 價格來源：[poe.ninja](https://poe.ninja) economy API（整理 GGG 官方每小時通貨交易所成交摘要，
  所以最即時約 1 小時延遲；傳奇為全 roll 中位參考價）
- 中文名：[poe2db.tw](https://poe2db.tw) 國際服繁體中文翻譯
- 流言表：[DevilCat 探險全攻略](https://devilcatpoe.com/leagues/expedition-0-5-5)＋1.0 修正

## 部署到 GitHub Pages（一次性設定，約 5 分鐘）

1. 在 GitHub 建一個新的 **Public** repo（例如取名 `poe2-price`），不要勾選初始化 README。
2. 把本資料夾所有檔案上傳到 repo（網頁版：repo 頁面 **Add file → Upload files**，
   把檔案拖進去；注意 `.github/workflows/update-prices.yml` 要連資料夾一起上傳，
   若網頁上傳不接受隱藏資料夾，改用 **Add file → Create new file**，
   檔名輸入 `.github/workflows/update-prices.yml` 再貼上內容）。
3. repo → **Settings → Pages**：Source 選 **Deploy from a branch**，
   Branch 選 **main**、資料夾選 **/ (root)**，按 Save。
4. repo → **Settings → Actions → General → Workflow permissions**：
   選 **Read and write permissions**，按 Save（每小時更新價格需要寫入權限）。
5. 等 1–2 分鐘，網站網址就是：
   `https://<你的 GitHub 帳號>.github.io/<repo 名>/`
   把這個連結傳給朋友即可，手機直接開。

## 自動更新怎麼運作

`.github/workflows/update-prices.yml` 每小時跑一次 `scripts/fetch-prices.mjs`，
抓 poe.ninja 最新價格與 poe2db.tw 中文名，寫入 `data/prices.json` 並 commit；
GitHub Pages 隨即更新。GitHub 的排程可能延遲數分鐘到數十分鐘，屬正常現象；
頁面上會標示資料時間。也可以到 repo 的 **Actions** 頁手動按 **Run workflow** 立即更新。

## 本機測試

```bash
node scripts/fetch-prices.mjs   # 更新 data/prices.json（Node 18+，無需安裝套件）
python3 -m http.server 8000     # 然後開 http://localhost:8000
```

## 檔案

- `index.html` — 網站本體（價格查詢＋炸墳流言表兩分頁）
- `data/prices.json` — 價格資料（自動更新，勿手改）
- `scripts/fetch-prices.mjs` — 抓價腳本
- `.github/workflows/update-prices.yml` — 每小時自動更新排程

非官方粉絲工具，與 Grinding Gear Games 無關。物品圖示外連 poe.ninja／GGG CDN。
