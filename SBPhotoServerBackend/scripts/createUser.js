// scripts/createUser.js
// 用法: node scripts/createUser.js <帳號> <密碼> <顯示名稱> [role]
// 例如: node scripts/createUser.js xiaoming mypassword123 小明 member
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const bcrypt = require('bcryptjs');
const db = require('../src/db');

const [, , username, password, displayName, role] = process.argv;

if (!username || !password || !displayName) {
  console.log('用法: node scripts/createUser.js <帳號> <密碼> <顯示名稱> [role: admin或member,預設member]');
  process.exit(1);
}

const passwordHash = bcrypt.hashSync(password, 10);

try {
  db.prepare(`
    INSERT INTO users (username, password_hash, display_name, role)
    VALUES (?, ?, ?, ?)
  `).run(username, passwordHash, displayName, role || 'member');

  console.log(`✅ 已建立使用者「${displayName}」(帳號: ${username})`);
} catch (e) {
  if (e.message.includes('UNIQUE')) {
    console.error(`❌ 帳號 "${username}" 已經存在了`);
  } else {
    console.error('❌ 建立失敗: ' + e.message);
  }
  process.exit(1);
}
