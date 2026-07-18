# 登入問題修正完成

我已經修正了導致登入失敗的環境變數讀取與資料庫路徑問題，並強化了診斷日誌。

## 變更內容

### [scripts/createUser.js](file:///home/mao/AndriodDev/Proj-Spec-Files/Spec-files/SBPhotoServerBackend/scripts/createUser.js)
- **修正資料庫定位**：將 `dotenv` 設定為明確讀取父目錄的 `.env` 檔案。這確保了當你在 `scripts/` 資料夾下執行腳本時，它會正確存取 `M:/PhotoServer_System` 中的資料庫，而不是在腳本資料夾下建立一個空的虛假資料庫。

### [src/auth.js](file:///home/mao/AndriodDev/Proj-Spec-Files/Spec-files/SBPhotoServerBackend/src/auth.js)
- **增加診斷日誌**：現在當登入失敗時，伺服器終端機會明確標示是 `找不到使用者` 還是 `密碼錯誤`。

---

## 接下來請你執行的步驟

為了確保萬無一失，請在 AnyDesk 終端機執行以下操作：

1. **重新建立使用者**：
   切換到 `scripts` 資料夾後執行（這會確保帳號被寫入「正確」的伺服器資料庫）：
   ```cmd
   node createUser.js test1 test test
   ```

2. **重啟伺服器**：
   在執行 `server.js` 的終端機按下 `Ctrl + C`，然後重新啟動：
   ```cmd
   node server.js
   ```

3. **手機測試**：
   再次嘗試登入。如果還是失敗，請觀察伺服器終端機。
   - 如果顯示 `來自 192.168.137.x 的連線: POST /api/login` 代表連線成功。
   - 緊接著會顯示失敗原因，請根據原因調整帳密。
