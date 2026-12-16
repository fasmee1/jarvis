'use strict';
// Models for the face lock, downloaded once into userData/vision when the user registers a face.
// Recognition then runs on this computer only. Each file must match its known SHA-256.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { download } = require('./download');

const FACE_MODELS = {
  // 478 face points + blink score (MediaPipe, Apache 2.0)
  landmarker: {
    file: 'face_landmarker.task',
    url: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
    sha256: '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff',
  },
  // face → 128 numbers (SFace from OpenCV Zoo, Apache 2.0)
  sface: {
    file: 'face_recognition_sface_2021dec.onnx',
    url: 'https://github.com/opencv/opencv_zoo/raw/main/models/face_recognition_sface/face_recognition_sface_2021dec.onnx',
    sha256: '0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79',
  },
};

class FaceAssets {
  constructor({ dataDir, models = FACE_MODELS, get = download }) {
    this.dataDir = dataDir;
    this.models = models;
    this.get = get;
    this.installing = null;
  }

  file(name) {
    return path.join(this.dataDir, this.models[name].file);
  }

  ready() {
    return Object.keys(this.models).every((n) => fs.existsSync(this.file(n)));
  }

  install(onProgress = () => {}) {
    if (!this.installing) {
      this.installing = (async () => {
        for (const [n, m] of Object.entries(this.models)) {
          if (fs.existsSync(this.file(n))) continue;
          const tmp = this.file(n) + '.new';
          await this.get(m.url, tmp, { onProgress: (p) => onProgress({ step: n, ...p }) });
          const sum = crypto.createHash('sha256').update(fs.readFileSync(tmp)).digest('hex');
          if (sum !== m.sha256) {
            fs.rmSync(tmp, { force: true });
            throw new Error('ไฟล์โมเดลใบหน้าไม่ตรงกับต้นฉบับ จึงไม่ใช้');
          }
          fs.renameSync(tmp, this.file(n));
        }
        return { ok: true };
      })()
        .catch((err) => ({ ok: false, error: err.message }))
        .finally(() => { this.installing = null; });
    }
    return this.installing;
  }

  read(name) {
    return fs.readFileSync(this.file(name));
  }
}

module.exports = { FaceAssets, FACE_MODELS };
