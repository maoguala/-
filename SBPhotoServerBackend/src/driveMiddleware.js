// src/driveMiddleware.js
const { getDriveById } = require('./drives');

// 檢查路由裡的 :driveId 是否合法,合法的話把對應的實際路徑掛到 req.driveRoot
// 這是v3新增的安全檢查層,drive_id本身也要當成使用者輸入驗證,不可以直接信任
function resolveDrive(req, res, next) {
  const drive = getDriveById(req.params.driveId);
  if (!drive) {
    return res.status(404).json({ success: false, error_code: 'NOT_FOUND', message: '找不到這個硬碟區域' });
  }
  req.drive = drive;
  req.driveRoot = drive.path;
  next();
}

module.exports = { resolveDrive };
