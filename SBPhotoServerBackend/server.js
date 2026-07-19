// server.js (v3: 支援多硬碟區域)
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const fs = require('fs');

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.includes('請改成')) {
  console.error('❌ 請先複製 .env.example 為 .env,並設定一個安全的 JWT_SECRET 再啟動伺服器');
  process.exit(1);
}
if (!process.env.SYSTEM_ROOT) {
  console.error('❌ 請在 .env 裡設定 SYSTEM_ROOT(資料庫/縮圖存放位置)');
  process.exit(1);
}

if (!fs.existsSync(process.env.SYSTEM_ROOT)) {
  fs.mkdirSync(process.env.SYSTEM_ROOT, { recursive: true });
}

const { router: authRouter } = require('./src/auth');
const { getAllDrives } = require('./src/drives');
const { requireAuth } = require('./src/auth');
const foldersRouter = require('./src/folders');
const { thumbnailRouter, fileRouter } = require('./src/files');

const app = express();

app.use(cors());
app.use(express.json());

app.use('/api/login', authRouter);

// ===== 取得硬碟區域列表(v3新增) =====
app.get('/api/drives', requireAuth, (req, res) => {
  const drives = getAllDrives().map((d) => ({ id: d.id, name: d.name }));
  res.json({ drives });
});

// ===== 每個硬碟區域底下,掛上原本v2那套資料夾/檔案路由 =====
// mergeParams讓子路由能讀到這裡的 :driveId
app.use('/api/drives/:driveId/folders', foldersRouter);
app.use('/api/drives/:driveId/thumbnail', thumbnailRouter);
app.use('/api/drives/:driveId/file', fileRouter);

app.get('/api/health', (req, res) => {
  res.json({ success: true, message: 'SB照片伺服器運作中' });
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ success: false, message: err.message || '伺服器發生未預期的錯誤' });
});

const PORT = process.env.PORT || 19999;
app.listen(PORT, () => {
  console.log(`✅ SB照片伺服器已啟動,監聽 port ${PORT}`);
  console.log(`   系統資料夾: ${process.env.SYSTEM_ROOT}`);
  console.log(`   硬碟區域設定請見 src/drives.js`);
});

