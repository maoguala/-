# SB照片伺服器 — 後端(Windows伺服器程式)

對應《相簿伺服器API規格文件 v3》,用 Node.js + Express + SQLite 撰寫,支援多硬碟區域。

## 安裝與啟動步驟(在 Host B / Windows 11 Pro 上執行)

### 1. 安裝 Node.js
到 https://nodejs.org 下載 LTS 版本安裝(建議 Node 20 以上)。

### 2. 安裝套件
在專案資料夾裡開啟命令提示字元或PowerShell:
```
npm install
```

### 3. 設定環境變數
複製 `.env.example` 為 `.env`,打開編輯:
- `JWT_SECRET`:改成一長串隨機亂碼(可以用密碼產生器生一組32字元以上的亂碼)
- `SYSTEM_ROOT`:資料庫跟縮圖要存放的位置(建議用 `M:/PhotoServer_System`,不要跟 D:/E: 的照片混在一起)
- `PORT`:預設19999(對應你要求的port範圍)

### 4. 確認硬碟區域設定
打開 `src/drives.js`,確認三個區域的路徑跟你實際的資料夾一致:
```js
d_media: { path: 'D:/MediaShare' }
e_photo: { path: 'E:/MediaShare_' }
m_misc:  { path: 'M:/' }
```

### 5. 建立第一個使用者帳號(你自己)
```
npm run create-user -- gay 你的密碼 顯示名稱 admin
```
之後幫朋友建帳號,一樣用這個指令,role 填 `member` 就好。

### 6. 啟動伺服器
```
npm start
```
看到 `✅ SB照片伺服器已啟動,監聽 port 19999` 就代表成功了。

### 7. 測試
瀏覽器打開 `http://localhost:19999/api/health`,應該會看到:
```json
{"success": true, "message": "SB照片伺服器運作中"}
```

## 開機自動啟動(選用)

建議之後用 `pm2` 或 Windows 工作排程器,讓 Host B 開機時自動啟動這支伺服器,不用每次手動下指令:
```
npm install -g pm2
pm2 start server.js --name sb-photo-server
pm2 save
pm2-startup install
```

## 資料夾結構

```
SBPhotoServerBackend/
├── server.js              進入點
├── src/
│   ├── db.js               資料庫初始化(users, photo_metadata, login_attempts)
│   ├── auth.js              登入、JWT驗證、登入失敗鎖定
│   ├── drives.js            硬碟區域對照表(v3新增)
│   ├── driveMiddleware.js   驗證drive_id合法性(v3新增)
│   ├── pathSafety.js        防止../路徑跳脫攻擊
│   ├── thumbnail.js         縮圖產生(sharp處理圖片、ffmpeg處理影片)
│   ├── folders.js           資料夾相關API(列表、新增、刪除、上傳)
│   └── files.js             檔案相關API(縮圖、原始檔、刪除)
└── scripts/
    └── createUser.js        建立使用者帳號的指令列工具
```

## 尚待你確認/處理的事項

- `src/drives.js` 裡的路徑,請依照你實際硬碟的資料夾名稱再次確認
- 這支伺服器目前是 **http**(明文),沒有加密。如果要對外開放給朋友使用,建議加一層反向代理(例如 Caddy)做 HTTPS
- Android App 端的程式碼,目前還是對應 v2(單一根目錄)版本的路由,**還沒更新成 v3 的多硬碟區域路由**,這部分我會在下一步幫你更新 App 端程式碼
