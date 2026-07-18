// src/db.js
// 負責建立/連線 SQLite 資料庫,並確保需要的資料表都存在
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const SYSTEM_ROOT = process.env.SYSTEM_ROOT || './PhotoServer_System';

// 確保系統資料夾存在
if (!fs.existsSync(SYSTEM_ROOT)) {
  fs.mkdirSync(SYSTEM_ROOT, { recursive: true });
}

const dbPath = path.join(SYSTEM_ROOT, 'database.db');
const db = new Database(dbPath);

db.pragma('journal_mode = WAL'); // 提高多人同時讀寫時的穩定度

// ===== users 使用者表 =====
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    display_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'member',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )
`);

// ===== photo_metadata 照片額外資訊表(誰上傳的) =====
db.exec(`
  CREATE TABLE IF NOT EXISTS photo_metadata (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    relative_path TEXT UNIQUE NOT NULL,
    uploaded_by TEXT,
    uploaded_at TEXT NOT NULL DEFAULT (datetime('now'))
  )
`);

// ===== login_attempts 登入失敗紀錄表(防暴力破解用) =====
db.exec(`
  CREATE TABLE IF NOT EXISTS login_attempts (
    username TEXT PRIMARY KEY,
    fail_count INTEGER NOT NULL DEFAULT 0,
    locked_until TEXT
  )
`);

module.exports = db;
