// src/auth.js
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('./db');

const router = express.Router();

const JWT_SECRET = process.env.JWT_SECRET;
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '7d';
const MAX_LOGIN_ATTEMPTS = parseInt(process.env.MAX_LOGIN_ATTEMPTS || '5', 10);
const LOCKOUT_MINUTES = parseInt(process.env.LOCKOUT_MINUTES || '15', 10);

// ===== 6.1 登入 =====
router.post('/login', (req, res) => {
  const { username, password } = req.body || {};

  if (!username || !password) {
    return res.status(400).json({ success: false, message: '請輸入帳號密碼' });
  }

  // 先檢查這個帳號目前是否被鎖定
  const attempt = db.prepare('SELECT * FROM login_attempts WHERE username = ?').get(username);
  if (attempt && attempt.locked_until) {
    const lockedUntil = new Date(attempt.locked_until + 'Z'); // SQLite存的是UTC時間
    if (lockedUntil > new Date()) {
      const minutesLeft = Math.ceil((lockedUntil - new Date()) / 60000);
      return res.status(423).json({
        success: false,
        message: `登入失敗次數過多,帳號已鎖定,請 ${minutesLeft} 分鐘後再試`
      });
    }
  }

  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);

  const passwordMatches = user ? bcrypt.compareSync(password, user.password_hash) : false;

  if (!user || !passwordMatches) {
    if (!user) {
      console.log(`[${new Date().toLocaleTimeString()}] 登入失敗: 找不到使用者 "${username}"`);
    } else {
      console.log(`[${new Date().toLocaleTimeString()}] 登入失敗: 使用者 "${username}" 密碼錯誤`);
    }
    recordLoginFailure(username);
    return res.status(401).json({ success: false, message: '帳號或密碼錯誤' });
  }

  // 登入成功,清除失敗紀錄
  db.prepare('DELETE FROM login_attempts WHERE username = ?').run(username);

  const token = jwt.sign(
    { userId: user.id, username: user.username, displayName: user.display_name, role: user.role },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN }
  );

  return res.json({
    success: true,
    token,
    user: { id: user.id, display_name: user.display_name, role: user.role }
  });
});

function recordLoginFailure(username) {
  const existing = db.prepare('SELECT * FROM login_attempts WHERE username = ?').get(username);

  if (!existing) {
    db.prepare('INSERT INTO login_attempts (username, fail_count) VALUES (?, 1)').run(username);
    return;
  }

  const newCount = existing.fail_count + 1;

  if (newCount >= MAX_LOGIN_ATTEMPTS) {
    const lockedUntil = new Date(Date.now() + LOCKOUT_MINUTES * 60000).toISOString();
    db.prepare('UPDATE login_attempts SET fail_count = ?, locked_until = ? WHERE username = ?')
      .run(newCount, lockedUntil, username);
  } else {
    db.prepare('UPDATE login_attempts SET fail_count = ? WHERE username = ?').run(newCount, username);
  }
}

// ===== 給其他路由使用的驗證middleware =====
// 檢查請求的 Authorization: Bearer {token} 是否有效
function requireAuth(req, res, next) {
  const authHeader = req.headers['authorization'] || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;

  if (!token) {
    console.log(`[${new Date().toLocaleTimeString()}] ❌ 拒絕請求: 缺少 Authorization Header`);
    return res.status(401).json({ success: false, error_code: 'UNAUTHORIZED', message: '請先登入' });
  }

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = payload; // 之後的路由可以用 req.user.displayName 等資訊
    next();
  } catch (e) {
    console.log(`[${new Date().toLocaleTimeString()}] ❌ 拒絕請求: Token 無效或過期 (${e.message})`);
    return res.status(401).json({ success: false, error_code: 'UNAUTHORIZED', message: 'token無效或已過期,請重新登入' });
  }
}

module.exports = { router, requireAuth };
