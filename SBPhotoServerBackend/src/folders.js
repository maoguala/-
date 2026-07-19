// src/folders.js (v3: 支援多硬碟區域,路由前綴為 /api/drives/:driveId/folders)
const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const db = require('./db');
const { requireAuth } = require('./auth');
const { resolveDrive } = require('./driveMiddleware');
const { safeResolve } = require('./pathSafety');
const { getFileType, generateThumbnail } = require('./thumbnail');

// mergeParams: true 讓這個router能讀到父層路由(server.js掛載時)給的 :driveId
const router = express.Router({ mergeParams: true });

const SYSTEM_ROOT = process.env.SYSTEM_ROOT;

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 500 * 1024 * 1024 } });

router.use(requireAuth);
router.use(resolveDrive); // 先驗證drive_id合法,並把 req.driveRoot 準備好

function toUnixSlash(p) {
  return p.split(path.sep).join('/');
}

function countPhotosRecursive(dirAbsPath) {
  let count = 0;
  const entries = fs.readdirSync(dirAbsPath, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) {
      count += countPhotosRecursive(path.join(dirAbsPath, entry.name));
    } else {
      const type = getFileType(entry.name);
      if (type === 'image' || type === 'video') count++;
    }
  }
  return count;
}

// metadata表用 "driveId/相對路徑" 當作唯一鍵,避免不同硬碟同名檔案互相蓋掉
function metaKey(driveId, relPath) {
  return toUnixSlash(path.join(driveId, relPath));
}

function thumbnailRootFor(driveId) {
  return path.join(SYSTEM_ROOT, 'thumbnails', driveId);
}

// ===== 取得該硬碟區域的相簿(資料夾)列表(根目錄第一層) =====
router.get('/', (req, res) => {
  try {
    const root = req.driveRoot;
    if (!fs.existsSync(root)) fs.mkdirSync(root, { recursive: true });

    const entries = fs.readdirSync(root, { withFileTypes: true });
    const folders = entries
      .filter((e) => e.isDirectory())
      .map((e) => {
        const fullPath = path.join(root, e.name);
        const stat = fs.statSync(fullPath);
        return {
          name: e.name,
          photo_count: countPhotosRecursive(fullPath),
          last_modified: stat.mtime.toISOString().slice(0, 10)
        };
      });
    res.json({ folders });
  } catch (e) {
    res.status(500).json({ success: false, message: '讀取相簿列表失敗: ' + e.message });
  }
});

// ===== 新增資料夾 =====
router.post('/', (req, res) => {
  const { path: newPath } = req.body || {};
  if (!newPath) {
    return res.status(400).json({ success: false, message: '請提供資料夾路徑(path)' });
  }
  try {
    const target = safeResolve(req.driveRoot, newPath);
    fs.mkdirSync(target, { recursive: true });
    res.json({ success: true });
  } catch (e) {
    if (e.message === 'INVALID_PATH') {
      return res.status(400).json({ success: false, error_code: 'INVALID_PATH', message: '路徑不合法' });
    }
    res.status(500).json({ success: false, message: '新增資料夾失敗: ' + e.message });
  }
});

// ===== 上傳照片/影片 =====
router.post('/:p(.*)/upload', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: '沒有收到檔案' });
    }

    const relFolderPath = req.params.p;
    const targetFolder = safeResolve(req.driveRoot, relFolderPath);

    if (!fs.existsSync(targetFolder)) fs.mkdirSync(targetFolder, { recursive: true });

    const safeFilename = path.basename(req.file.originalname);
    const fileType = getFileType(safeFilename);

    if (fileType === 'other') {
      return res.status(400).json({ success: false, message: '不支援的檔案類型' });
    }

    const targetFilePath = path.join(targetFolder, safeFilename);
    fs.writeFileSync(targetFilePath, req.file.buffer);

    const relativeFilePath = [relFolderPath, safeFilename].filter(Boolean).join('/');

    try {
      const thumbnailPath = path.join(thumbnailRootFor(req.drive.id), relativeFilePath);
      await generateThumbnail(targetFilePath, thumbnailPath, fileType);
    } catch (thumbErr) {
      console.error('縮圖產生失敗:', thumbErr.message);
    }

    const key = metaKey(req.drive.id, relativeFilePath);
    const displayName = req.user.displayName;
    db.prepare(`
      INSERT INTO photo_metadata (relative_path, uploaded_by, uploaded_at)
      VALUES (?, ?, datetime('now'))
      ON CONFLICT(relative_path) DO UPDATE SET uploaded_by = excluded.uploaded_by, uploaded_at = excluded.uploaded_at
    `).run(key, displayName);

    res.json({ success: true, filename: safeFilename });
  } catch (e) {
    if (e.message === 'INVALID_PATH') {
      return res.status(400).json({ success: false, error_code: 'INVALID_PATH', message: '路徑不合法' });
    }
    res.status(500).json({ success: false, message: '上傳失敗: ' + e.message });
  }
});

// ===== 取得指定資料夾內容(子資料夾 + 檔案) =====
router.get('/:p(.*)', (req, res) => {
  try {
    const relPath = req.params.p;
    const target = safeResolve(req.driveRoot, relPath);

    if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) {
      return res.status(404).json({ success: false, error_code: 'NOT_FOUND', message: '找不到這個資料夾' });
    }

    const entries = fs.readdirSync(target, { withFileTypes: true });
    const subfolders = entries.filter((e) => e.isDirectory()).map((e) => e.name);

    const files = entries
      .filter((e) => e.isFile())
      .map((e) => {
        const fileType = getFileType(e.name);
        if (fileType === 'other') return null;

        const relativeFilePath = toUnixSlash(path.join(relPath, e.name));
        const key = metaKey(req.drive.id, relativeFilePath);
        const meta = db.prepare('SELECT * FROM photo_metadata WHERE relative_path = ?').get(key);

        const encodedPath = encodeURIComponent(relativeFilePath).replace(/%2F/g, '/');

        return {
          filename: e.name,
          file_type: fileType,
          uploaded_by: meta ? meta.uploaded_by : null,
          uploaded_at: meta ? meta.uploaded_at : null,
          thumbnail_url: `/api/drives/${req.drive.id}/thumbnail/${encodedPath}`,
          file_url: `/api/drives/${req.drive.id}/file/${encodedPath}`
        };
      })
      .filter(Boolean);

    res.json({ current_path: toUnixSlash(relPath), subfolders, files });
  } catch (e) {
    if (e.message === 'INVALID_PATH') {
      return res.status(400).json({ success: false, error_code: 'INVALID_PATH', message: '路徑不合法' });
    }
    res.status(500).json({ success: false, message: '讀取資料夾失敗: ' + e.message });
  }
});

// ===== 刪除資料夾 =====
router.delete('/:p(.*)', (req, res) => {
  try {
    const relPath = req.params.p;
    const target = safeResolve(req.driveRoot, relPath);

    if (!fs.existsSync(target)) {
      return res.status(404).json({ success: false, error_code: 'NOT_FOUND', message: '找不到這個資料夾' });
    }

    fs.rmSync(target, { recursive: true, force: true });

    const prefix = metaKey(req.drive.id, relPath) + '/';
    db.prepare('DELETE FROM photo_metadata WHERE relative_path LIKE ?').run(prefix + '%');

    res.json({ success: true });
  } catch (e) {
    if (e.message === 'INVALID_PATH') {
      return res.status(400).json({ success: false, error_code: 'INVALID_PATH', message: '路徑不合法' });
    }
    res.status(500).json({ success: false, message: '刪除資料夾失敗: ' + e.message });
  }
});

module.exports = router;
