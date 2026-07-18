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
  try {
    let count = 0;
    if (!fs.existsSync(dirAbsPath)) return 0;
    const entries = fs.readdirSync(dirAbsPath, { withFileTypes: true });
    for (const entry of entries) {
      try {
        if (entry.isDirectory()) {
          count += countPhotosRecursive(path.join(dirAbsPath, entry.name));
        } else {
          const type = getFileType(entry.name);
          if (type === 'image' || type === 'video') count++;
        }
      } catch (innerE) {
        // 跳過無法讀取的子資料夾
      }
    }
    return count;
  } catch (e) {
    return 0;
  }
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
    const relPath = req.query.path || ''; // 改用 query parameter
    const root = req.driveRoot;

    const target = safeResolve(root, relPath);

    if (!fs.existsSync(target)) {
      console.error(`[錯誤] 路徑不存在: ${target}`);
      return res.status(404).json({ success: false, message: `路徑不存在: ${relPath}` });
    }

    const stats = fs.statSync(target);
    if (!stats.isDirectory()) {
      return res.status(400).json({ success: false, message: '請求的路徑不是資料夾' });
    }

    let entries = [];
    try {
      entries = fs.readdirSync(target, { withFileTypes: true });
    } catch (readErr) {
      if (readErr.code === 'EPERM' || readErr.code === 'EACCES') {
        return res.status(403).json({ success: false, message: '系統拒絕存取此資料夾 (權限不足)' });
      }
      throw readErr;
    }

    const subfolders = entries
      .filter((e) => e.isDirectory())
      .map((e) => e.name);

    const files = entries
      .filter((e) => e.isFile())
      .map((e) => {
        const fileType = getFileType(e.name);
        if (fileType === 'other') return null;

        const relativeFilePath = toUnixSlash(path.join(relPath, e.name));
        const key = metaKey(req.drive.id, relativeFilePath);
        const meta = db.prepare('SELECT * FROM photo_metadata WHERE relative_path = ?').get(key);

        // 縮圖路徑強制加上 .jpg 後綴
        return {
          filename: e.name,
          file_type: fileType,
          uploaded_by: meta ? meta.uploaded_by : null,
          uploaded_at: meta ? meta.uploaded_at : null,
          thumbnail_url: `/api/drives/${req.drive.id}/thumbnail?path=${encodeURIComponent(relativeFilePath)}`,
          file_url: `/api/drives/${req.drive.id}/file?path=${encodeURIComponent(relativeFilePath)}`
        };
      })
      .filter(Boolean);

    // 如果是根目錄且 App 呼叫的是舊版的 getFolders，我們回傳 folders 陣列
    if (relPath === '' && !req.query.full) {
      const folders = entries
        .filter((e) => e.isDirectory())
        .map((e) => {
          const fullPath = path.join(target, e.name);
          const s = fs.statSync(fullPath);
          return {
            name: e.name,
            photo_count: countPhotosRecursive(fullPath),
            last_modified: s.mtime.toISOString().slice(0, 10)
          };
        });
      return res.json({ folders });
    }

    res.json({ current_path: relPath, subfolders, files });
  } catch (e) {
    console.error('[伺服器錯誤]', e);
    res.status(500).json({ success: false, message: '讀取資料失敗: ' + e.message });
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
router.post('/upload', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: '沒有收到檔案' });
    }

    const relFolderPath = req.query.path || ''; // 從 query 拿目標資料夾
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
      const thumbnailPath = safeResolve(thumbnailRootFor(req.drive.id), relativeFilePath + '.jpg');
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

// ===== 刪除資料夾/項目 (整合單一與批次) =====
router.delete('/', (req, res) => {
  try {
    const relPath = req.query.path;
    if (!relPath) return res.status(400).json({ success: false, message: '請提供 path' });

    const target = safeResolve(req.driveRoot, relPath);

    if (!fs.existsSync(target)) {
      return res.status(404).json({ success: false, error_code: 'NOT_FOUND', message: '找不到此項目' });
    }

    const stats = fs.statSync(target);
    if (stats.isDirectory()) {
      fs.rmSync(target, { recursive: true, force: true });
      const prefix = metaKey(req.drive.id, relPath) + '/';
      db.prepare('DELETE FROM photo_metadata WHERE relative_path LIKE ?').run(prefix + '%');
      // 也要刪除該資料夾對應的所有縮圖
      const thumbDir = safeResolve(thumbnailRootFor(req.drive.id), relPath);
      if (fs.existsSync(thumbDir)) fs.rmSync(thumbDir, { recursive: true, force: true });
    } else {
      fs.unlinkSync(target);
      const key = metaKey(req.drive.id, relPath);
      db.prepare('DELETE FROM photo_metadata WHERE relative_path = ?').run(key);
      const thumbFile = safeResolve(thumbnailRootFor(req.drive.id), relPath + '.jpg');
      if (fs.existsSync(thumbFile)) fs.unlinkSync(thumbFile);
    }

    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: '刪除失敗: ' + e.message });
  }
});

// ===== [NEW] 重新命名 (支援資料夾與檔案) =====
router.post('/rename', (req, res) => {
  const { oldPath, newName } = req.body || {};
  if (!oldPath || !newName) {
    return res.status(400).json({ success: false, message: '請提供 oldPath 與 newName' });
  }

  try {
    const targetOld = safeResolve(req.driveRoot, oldPath);
    const parentDir = path.dirname(targetOld);
    const targetNew = path.join(parentDir, newName);

    if (!fs.existsSync(targetOld)) {
      return res.status(404).json({ success: false, message: '原始檔案/資料夾不存在' });
    }
    if (fs.existsSync(targetNew)) {
      return res.status(400).json({ success: false, message: '目標名稱已存在' });
    }

    fs.renameSync(targetOld, targetNew);

    // 同步更新資料庫中的 metadata (如果有)
    const oldKey = metaKey(req.drive.id, oldPath);
    const isDir = fs.statSync(targetNew).isDirectory();

    if (isDir) {
      // 資料夾更名, 批次更新路徑前綴
      const newPathPrefix = toUnixSlash(path.join(path.dirname(oldPath), newName));
      const newKeyPrefix = metaKey(req.drive.id, newPathPrefix);

      const records = db.prepare('SELECT relative_path FROM photo_metadata WHERE relative_path LIKE ?').all(oldKey + '/%');
      const updateStmt = db.prepare('UPDATE photo_metadata SET relative_path = ? WHERE relative_path = ?');

      db.transaction(() => {
        for (const r of records) {
          const newRelPath = r.relative_path.replace(oldKey, newKeyPrefix);
          updateStmt.run(newRelPath, r.relative_path);
        }
      })();
    } else {
      // 單一檔案更名
      const newRelPath = toUnixSlash(path.join(path.dirname(oldPath), newName));
      const newKey = metaKey(req.drive.id, newRelPath);
      db.prepare('UPDATE photo_metadata SET relative_path = ? WHERE relative_path = ?').run(newKey, oldKey);
    }

    res.json({ success: true });
  } catch (e) {
    res.status(500).json({ success: false, message: '重新命名失敗: ' + e.message });
  }
});

// ===== [NEW] 批次刪除 =====
router.post('/batch-delete', (req, res) => {
  const { paths } = req.body || {};
  if (!Array.isArray(paths) || paths.length === 0) {
    return res.status(400).json({ success: false, message: '請提供路徑列表(paths)' });
  }

  const results = { success: 0, fail: 0 };
  for (const relPath of paths) {
    try {
      const target = safeResolve(req.driveRoot, relPath);
      if (fs.existsSync(target)) {
        const stats = fs.statSync(target);
        if (stats.isDirectory()) {
          fs.rmSync(target, { recursive: true, force: true });
          const prefix = metaKey(req.drive.id, relPath) + '/';
          db.prepare('DELETE FROM photo_metadata WHERE relative_path LIKE ?').run(prefix + '%');
        } else {
          fs.unlinkSync(target);
          const key = metaKey(req.drive.id, relPath);
          db.prepare('DELETE FROM photo_metadata WHERE relative_path = ?').run(key);
        }
        results.success++;
      } else {
        results.fail++;
      }
    } catch (e) {
      results.fail++;
    }
  }

  res.json({ success: true, message: `處理完成。成功: ${results.success}, 失敗: ${results.fail}` });
});

// ===== [NEW] 移動項目 (支援批次移動檔案與資料夾) =====
router.post('/move', (req, res) => {
  const { sourcePaths, targetFolderPath } = req.body || {};
  if (!Array.isArray(sourcePaths) || sourcePaths.length === 0 || targetFolderPath === undefined) {
    return res.status(400).json({ success: false, message: '請提供 sourcePaths (陣列) 與 targetFolderPath' });
  }

  try {
    const targetBase = safeResolve(req.driveRoot, targetFolderPath);
    if (!fs.existsSync(targetBase)) {
      fs.mkdirSync(targetBase, { recursive: true });
    }

    const results = { success: 0, fail: 0 };

    db.transaction(() => {
      for (const relSrcPath of sourcePaths) {
        try {
          const srcAbsPath = safeResolve(req.driveRoot, relSrcPath);
          const filename = path.basename(relSrcPath);
          const destAbsPath = path.join(targetBase, filename);

          if (!fs.existsSync(srcAbsPath)) {
            results.fail++;
            continue;
          }
          if (fs.existsSync(destAbsPath)) {
            results.fail++;
            continue;
          }

          // 物理移動
          fs.renameSync(srcAbsPath, destAbsPath);

          // 更新資料庫
          const oldRelPathPrefix = toUnixSlash(relSrcPath);
          const newRelPathPrefix = toUnixSlash(path.join(targetFolderPath, filename));

          const oldKeyPrefix = metaKey(req.drive.id, oldRelPathPrefix);
          const newKeyPrefix = metaKey(req.drive.id, newRelPathPrefix);

          // 1. 更新精確匹配的項目 (如果是檔案)
          db.prepare('UPDATE photo_metadata SET relative_path = ? WHERE relative_path = ?')
            .run(newKeyPrefix, oldKeyPrefix);

          // 2. 如果是資料夾，更新所有子項目的前綴
          const subRecords = db.prepare('SELECT relative_path FROM photo_metadata WHERE relative_path LIKE ?')
            .all(oldKeyPrefix + '/%');
          const updateStmt = db.prepare('UPDATE photo_metadata SET relative_path = ? WHERE relative_path = ?');

          for (const r of subRecords) {
            const newSubRelPath = r.relative_path.replace(oldKeyPrefix, newKeyPrefix);
            updateStmt.run(newSubRelPath, r.relative_path);
          }

          results.success++;
        } catch (e) {
          results.fail++;
        }
      }
    })();

    res.json({ success: true, message: `移動完成。成功: ${results.success}, 失敗: ${results.fail}` });
  } catch (e) {
    res.status(500).json({ success: false, message: '移動操作失敗: ' + e.message });
  }
});

module.exports = router;
