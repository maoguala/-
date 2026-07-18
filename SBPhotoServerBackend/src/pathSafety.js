// src/pathSafety.js
// 這支檔案是整個系統最重要的安全防線:
// 因為前端傳來的路徑會直接對應到硬碟真實路徑,
// 一定要擋掉 "../" 這種試圖跳出根目錄的寫法,否則有心人可能存取根目錄以外的檔案。
const path = require('path');

/**
 * 把使用者傳來的相對路徑(例如 "墾丁旅遊/IMG_0001.jpg")轉成安全的絕對路徑。
 * 如果偵測到路徑企圖跳出 rootDir,會丟出錯誤,呼叫端要接住並回傳 400/403。
 */
function safeResolve(rootDir, relativePath) {
  const decoded = decodeURIComponent(relativePath || '');

  // 正規化路徑(把 "./" ".." 這類符號解析清楚)
  const normalized = path.normalize(decoded).replace(/^([/\\])+/, '');

  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(resolvedRoot, normalized);

  // 關鍵檢查:解析完的絕對路徑,一定要落在 rootDir 底下,否則視為攻擊,直接拒絕
  if (resolvedTarget !== resolvedRoot && !resolvedTarget.startsWith(resolvedRoot + path.sep)) {
    throw new Error('INVALID_PATH');
  }

  return resolvedTarget;
}

module.exports = { safeResolve };
