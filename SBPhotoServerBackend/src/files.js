// src/files.js (v3: 支援多硬碟區域)
const express = require('express');
const fs = require('fs');
const path = require('path');
const db = require('./db');
const { requireAuth } = require('./auth');
const { resolveDrive } = require('./driveMiddleware');
const { safeResolve } = require('./pathSafety');
const { getFileType, generateThumbnail } = require('./thumbnail');

const SYSTEM_ROOT = process.env.SYSTEM_ROOT;

function thumbnailRootFor(driveId) {
  return path.join(SYSTEM_ROOT, 'thumbnails', driveId);
}
function toUnixSlash(p) {
  return p.split(path.sep).join('/');
}
function metaKey(driveId, relPath) {
  return toUnixSlash(path.join(driveId, relPath));
}

const thumbnailRouter = express.Router({ mergeParams: true });
const fileRouter = express.Router({ mergeParams: true });

thumbnailRouter.use(requireAuth, resolveDrive);
fileRouter.use(requireAuth, resolveDrive);

// ===== 取得縮圖 (改用 query path) =====
thumbnailRouter.get('/', async (req, res) => {
  try {
    const relPath = req.query.path;
    if (!relPath) return res.status(400).send('path is required');

    const originalPath = safeResolve(req.driveRoot, relPath);
    // 縮圖快取檔案強制使用 .jpg 副檔名
    const thumbnailPath = safeResolve(thumbnailRootFor(req.drive.id), relPath + '.jpg');

    if (!fs.existsSync(originalPath)) {
      return res.status(404).json({ success: false, error_code: 'NOT_FOUND', message: '找不到這個檔案' });
    }

    if (!fs.existsSync(thumbnailPath)) {
      const fileType = getFileType(relPath);
      await generateThumbnail(originalPath, thumbnailPath, fileType);
    }

    res.sendFile(thumbnailPath, (err) => {
      if (err) console.error(`[縮圖傳送失敗] ${thumbnailPath}:`, err.message);
    });
  } catch (e) {
    res.status(500).json({ success: false, message: '取得縮圖失敗: ' + e.message });
  }
});

// ===== 取得原始檔 (改用 query path) =====
fileRouter.get('/', (req, res) => {
  try {
    const relPath = req.query.path;
    if (!relPath) return res.status(400).send('path is required');

    const originalPath = safeResolve(req.driveRoot, relPath);

    if (!fs.existsSync(originalPath)) {
      return res.status(404).json({ success: false, error_code: 'NOT_FOUND', message: '找不到這個檔案' });
    }

    res.sendFile(originalPath, (err) => {
      if (err) console.error(`[檔案傳送失敗] ${originalPath}:`, err.message);
    });
  } catch (e) {
    res.status(500).json({ success: false, message: '取得檔案失敗: ' + e.message });
  }
});

// ===== 刪除照片/影片 =====
fileRouter.delete('/:p(.*)', (req, res) => {
  try {
    const relPath = req.params.p;
    const originalPath = safeResolve(req.driveRoot, relPath);
    const thumbnailPath = safeResolve(thumbnailRootFor(req.drive.id), relPath);

    if (fs.existsSync(originalPath)) fs.unlinkSync(originalPath);
    if (fs.existsSync(thumbnailPath)) fs.unlinkSync(thumbnailPath);

    const key = metaKey(req.drive.id, relPath);
    db.prepare('DELETE FROM photo_metadata WHERE relative_path = ?').run(key);

    res.json({ success: true });
  } catch (e) {
    if (e.message === 'INVALID_PATH') {
      return res.status(400).json({ success: false, error_code: 'INVALID_PATH', message: '路徑不合法' });
    }
    res.status(500).json({ success: false, message: '刪除失敗: ' + e.message });
  }
});

module.exports = { thumbnailRouter, fileRouter };
