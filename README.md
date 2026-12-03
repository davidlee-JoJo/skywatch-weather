# SkyWatch · 即時天氣觀測

一個可以直接分享給朋友的天氣觀測網頁：可拖動的互動地圖、RainViewer 雷達回波時間軸、Open-Meteo 即時天氣，以及用 WebGL 繪製的 3D 降雨／雲層效果。

**Live Demo：** <https://davidlee-jojo.github.io/skywatch-weather/>

![SkyWatch 介面](public/screenshot.jpeg)

![SkyWatch](https://img.shields.io/badge/MapLibre-WebGL2-5eead4) ![Vite](https://img.shields.io/badge/Vite-8-646cff) ![License](https://img.shields.io/badge/license-MIT-94a3b8)

## 功能

- **可拖動地圖**：MapLibre GL JS，支援拖曳、縮放、旋轉、傾斜與慣性。
- **即時天氣**：Open-Meteo 免金鑰 API，顯示氣溫、體感、濕度、風向風速、降雨與雲量。
- **雷達時間軸**：RainViewer 過去約 2 小時的雷達回波，可播放、暫停、拖動時間軸。
- **3D 天氣效果**：原生 WebGL2 custom layer，在地圖上繪製 3D 雨／雪粒子與兩層動態雲層；會依目前天氣自動切換雨／雪與雲量。
- **3D 測站**：可選的 fill-extrusion 測站柱狀圖，高度依風速、顏色依氣溫。
- **城市搜尋**：Open-Meteo Geocoding，台灣城市優先；點擊結果會飛到該地點。
- **城市溫度標記**：16 個台灣城市的即時氣溫，會自動避開重疊。
- **展示模式**：按「預覽降雨效果」可強制顯示 9 秒 3D 降雨，乾燥天氣也能看到效果。
- **RWD**：桌面與手機版皆可用；尊重 `prefers-reduced-motion`。

## 技術棧

- [Vite](https://vite.dev/) + TypeScript
- [MapLibre GL JS](https://maplibre.org/)（WebGL2 地圖）
- 原生 WebGL2 custom layer（不依賴 Three.js）
- [Open-Meteo](https://open-meteo.com/)（天氣與地理編碼）
- [RainViewer](https://www.rainviewer.com/)（雷達圖磚）
- [CARTO Dark Matter](https://carto.com/basemaps/)（底圖）

## 本機開發

需要 Node.js 22 以上。

```bash
npm install
npm run dev
```

開啟 `http://127.0.0.1:5173/`。

```bash
npm run build    # type check + production build
npm run preview  # 預覽 dist/
```

## 部署到 GitHub Pages

這個專案已包含 `.github/workflows/deploy.yml`，推上 GitHub 後會自動建置並部署到 Pages。

1. 在 GitHub 建立一個新的 repository（public 或 private 皆可，Pages 需要對應權限）。
2. 在本機設定 remote 並推送：

   ```bash
   git remote add origin https://github.com/<你的帳號>/<repo-name>.git
   git push -u origin main
   ```

3. 到 repository 的 **Settings → Pages → Build and deployment**，把 **Source** 設為 **GitHub Actions**。
4. 回到 **Actions** 頁面，等待 `Deploy to GitHub Pages` 完成。
5. 網站會位於：

   ```
   https://<你的帳號>.github.io/<repo-name>/
   ```

> `vite.config.ts` 使用 `base: './'`，所以無論 repo 名稱是什麼、或部署在子路徑，都能正常載入資產。

### 使用 GitHub CLI 快速建立 repo

如果已安裝並登入 `gh`：

```bash
gh auth login
gh repo create skywatch-weather --public --source=. --remote=origin --push
```

然後到 **Settings → Pages** 把 Source 設為 **GitHub Actions**。

## 專案結構

```
.
├─ index.html
├─ src/
│  ├─ main.ts                 # 應用程式入口、UI 與資料流程
│  ├─ style.css               # 玻璃擬態 UI、RWD
│  ├─ map/
│  │  ├─ createMap.ts         # MapLibre 初始化與控制項
│  │  └─ weatherLayer.ts      # WebGL2 3D 雨/雪/雲 custom layer
│  ├─ data/
│  │  ├─ weather.ts           # Open-Meteo 天氣與 WMO code 對應
│  │  ├─ radar.ts             # RainViewer 雷達幀
│  │  └─ places.ts            # 台灣城市座標與距離計算
│  └─ ui/
│     └─ icons.ts             # 天氣 SVG 圖示
├─ public/favicon.svg
├─ .github/workflows/deploy.yml
├─ vite.config.ts
└─ tsconfig.json
```

## 資料來源與限制

- **Open-Meteo** 提供的是網格模型資料（current weather），不是官方測站觀測。若需要台灣中央氣象署的真實測站觀測，需申請 CWA Open Data API key，並建議加一個後端 proxy 隱藏金鑰與統一 CORS。
- **RainViewer** 雷達圖磚目前支援到 zoom 7；程式將來源 `maxzoom` 設為 7，讓 MapLibre 放大既有圖磚，避免 z=8 的 placeholder。
- 3D 雨／雪是依照目前天氣代碼與降雨量驅動的視覺效果，不是流體模擬；雲層是程序化產生的 2.5D 雲毯，不是真實衛星雲圖。
- 所有資料請求都是前端直接發出，沒有 API key、沒有後端；適合靜態託管與朋友分享。
- 請保留地圖與資料來源的 attribution（頁面右下角與 footer 已包含）。

## 授權

程式碼採用 MIT License。地圖圖磚、天氣與雷達資料依各自來源的授權條款使用：

- OpenStreetMap contributors © CARTO
- Open-Meteo
- RainViewer

---

Built with [Modern Web Guidance](https://github.com/GoogleChrome/modern-web-guidance) performance guidance.
