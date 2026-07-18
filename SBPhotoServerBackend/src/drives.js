// src/drives.js
// 這裡定義所有合法的硬碟區域(drive_id -> 實際路徑)。
// 之後如果要增加/修改分享區域,只要改這個檔案,不用動其他程式碼。
//
// ⚠️ 安全性重點:所有路由收到 drive_id 時,都必須先查這張表確認合法,
// 不合法的 drive_id 一律拒絕,不可以直接把使用者傳來的字串拼進路徑。

const DRIVES = {
  d_media: {
    id: 'd_media',
    name: 'Photo Disk 01',
    path: 'D:/MediaShare'
  },
  e_photo: {
    id: 'e_photo',
    name: 'Photo Disk 02',
    path: 'E:/MediaShare_'
  },
  m_misc: {
    id: 'm_misc',
    name: 'Misc',
    path: 'M:/'
  }
};

function getDriveById(driveId) {
  return DRIVES[driveId] || null;
}

function getAllDrives() {
  return Object.values(DRIVES);
}

module.exports = { getDriveById, getAllDrives };
