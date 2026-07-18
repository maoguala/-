// src/thumbnail.js
const path = require('path');
const fs = require('fs');
const sharp = require('sharp');
const ffmpeg = require('fluent-ffmpeg');
const ffmpegPath = require('ffmpeg-static');

ffmpeg.setFfmpegPath(ffmpegPath);

const IMAGE_EXT = ['.jpg', '.jpeg', '.png', '.webp', '.heic', '.gif'];
const VIDEO_EXT = ['.mp4', '.mov', '.avi', '.mkv', '.3gp'];

function getFileType(filename) {
  const ext = path.extname(filename).toLowerCase();
  if (IMAGE_EXT.includes(ext)) return 'image';
  if (VIDEO_EXT.includes(ext)) return 'video';
  return 'other';
}

/**
 * 產生縮圖。originalPath是原始檔案的絕對路徑,thumbnailPath是縮圖要存的絕對路徑。
 * 如果縮圖資料夾不存在會自動建立。
 */
async function generateThumbnail(originalPath, thumbnailPath, fileType) {
  const thumbnailDir = path.dirname(thumbnailPath);
  if (!fs.existsSync(thumbnailDir)) {
    fs.mkdirSync(thumbnailDir, { recursive: true });
  }

  if (fileType === 'image') {
    await sharp(originalPath)
      .resize(320, 320, { fit: 'cover' })
      .jpeg({ quality: 75 })
      .toFile(thumbnailPath);
    return;
  }

  if (fileType === 'video') {
    // 影片縮圖:擷取第3秒的畫面 (避免開頭黑屏)
    await new Promise((resolve, reject) => {
      ffmpeg(originalPath)
        .on('end', () => {
          // 檢查檔案是否真的產生了 (有些情況ffmpeg沒報錯但沒存檔)
          if (fs.existsSync(thumbnailPath)) resolve();
          else reject(new Error('FFmpeg finished but thumbnail not found'));
        })
        .on('error', (err) => {
          console.error(`[FFmpeg 錯誤] ${originalPath}:`, err.message);
          reject(err);
        })
        .screenshots({
          timestamps: ['3'],
          filename: path.basename(thumbnailPath),
          folder: thumbnailDir,
          size: '320x?'
        });
    });
    return;
  }

  throw new Error('UNSUPPORTED_FILE_TYPE');
}

module.exports = { generateThumbnail, getFileType, IMAGE_EXT, VIDEO_EXT };
