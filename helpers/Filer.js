const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const { randomUUID } = require('node:crypto');
const os = require('node:os');
const path = require('node:path');
const multer = require('multer');
const { registrarFallo } = require('./registroOperativo');

const MAX_BYTES = 5 * 1024 * 1024;
const pngHeader = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const pngEnd = Buffer.from('0000000049454e44ae426082', 'hex');

function formatoAdjunto(bytes) {
  if (bytes.length >= 45 && bytes.subarray(0, 8).equals(pngHeader)
    && bytes.readUInt32BE(8) === 13 && bytes.toString('ascii', 12, 16) === 'IHDR'
    && bytes.subarray(-12).equals(pngEnd)) return 'png';

  if (bytes.length >= 10 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
    && bytes[bytes.length - 2] === 255 && bytes[bytes.length - 1] === 217) return 'jpg';

  if (bytes.length >= 24 && bytes.toString('ascii', 4, 8) === 'ftyp') {
    const size = bytes.readUInt32BE(0);
    const major = bytes.toString('ascii', 8, 12);
    const known = /^(isom|iso[2-9]|mp4[12]|avc1|dash|M4V |MSNV)$/;
    if (size >= 16 && size <= bytes.length && size % 4 === 0 && known.test(major)) return 'mp4';
  }

  let start = 0;
  if (bytes.length >= 10 && bytes.toString('ascii', 0, 3) === 'ID3') {
    const size = bytes.subarray(6, 10);
    if (bytes[3] < 2 || bytes[3] > 4 || size.some(byte => byte > 127)) return null;
    start = 10 + size.reduce((total, byte) => total * 128 + byte, 0);
    if (bytes[3] === 4 && (bytes[5] & 16)) start += 10;
  }
  if (start + 4 <= bytes.length && bytes[start] === 255 && (bytes[start + 1] & 224) === 224
    && (bytes[start + 1] & 24) !== 8 && (bytes[start + 1] & 6) === 2
    && (bytes[start + 2] & 240) > 0 && (bytes[start + 2] & 240) < 240
    && (bytes[start + 2] & 12) !== 12) return 'mp3';

  return null;
}

const types = { jpg: 'image/jpeg', png: 'image/png', mp3: 'audio/mpeg', mp4: 'video/mp4' };

class Filer {
  constructor(foldername = 'other', validation = 'other') {
    this.foldername = foldername;
    this.validation = validation;
    this.upload = multer({
      storage: multer.diskStorage({
        destination: (req, _file, cb) => cb(null, req.uploadStaging),
        filename: (_req, _file, cb) => cb(null, randomUUID()),
      }),
      limits: { fileSize: MAX_BYTES + 1 },
    });
  }

  sigleUpload(fieldname) {
    return this._validar(this.upload.single(fieldname));
  }

  arrayUpload(fieldname, limit) {
    return this._validar(this.upload.array(fieldname, limit));
  }

  tripleUpload(firstImageName, secondImageName, kmlName) {
    return this._validar(this.upload.fields([
      { name: firstImageName, maxCount: 1 },
      { name: secondImageName, maxCount: 1 },
      { name: kmlName, maxCount: 1 },
    ]));
  }

  _validar(upload) {
    return async (req, res, next) => {
      const moved = [];
      let staging;
      try {
        staging = await fs.mkdtemp(path.join(os.tmpdir(), 'levantamiento-'));
        req.uploadStaging = staging;
        await new Promise((resolve, reject) => {
          upload(req, res, error => error ? reject(error) : resolve());
        });
        const files = req.file ? [req.file] : Object.values(req.files || {}).flat();
        const formats = [];
        for (const file of files) {
          if (file.size > MAX_BYTES) {
            return res.status(413).json({ message: 'Cada adjunto debe pesar como máximo 5 MB.' });
          }
          const format = formatoAdjunto(await fs.readFile(file.path));
          const extension = path.extname(file.originalname).toLowerCase();
          const matches = format === 'jpg' ? ['.jpg', '.jpeg'].includes(extension) : extension === '.' + format;
          const image = format === 'jpg' || format === 'png';
          if (!format || !matches || (this.validation === 'imagen' && !image)) {
            const allowed = this.validation === 'imagen' ? 'JPG o PNG' : 'JPG, PNG, MP3 o MP4';
            return res.status(415).json({ message: 'El contenido y la extensión deben corresponder a un archivo ' + allowed + '.' });
          }
          formats.push(format);
        }

        for (const [index, file] of files.entries()) {
          const format = formats[index];
          const projectId = String(req.body.id_project || req.body.id_proyecto || '');
          const image = format === 'jpg' || format === 'png';
          const folder = image ? (/^d+$/.test(projectId) ? projectId : 'images') : format === 'mp3' ? 'audio' : 'video';
          const destination = './uploads/' + this.foldername + '/' + folder;
          await fs.mkdir(destination, { recursive: true });
          const filename = randomUUID() + '.' + format;
          const finalPath = destination + '/' + filename;
          await fs.copyFile(file.path, finalPath, constants.COPYFILE_EXCL);
          moved.push(finalPath);
          Object.assign(file, { path: finalPath, destination, filename, mimetype: types[format] });
        }
        res.once('finish', () => {
          if (res.statusCode >= 400) {
            for (const file of moved) fs.rm(file, { force: true }).catch(error => registrarFallo(req, 'limpiar_adjunto', error));
          }
        });
      } catch (error) {
        await Promise.allSettled(moved.map(file => fs.rm(file, { force: true })));
        if (error.code === 'LIMIT_FILE_SIZE') {
          return res.status(413).json({ message: 'Cada adjunto debe pesar como máximo 5 MB.' });
        }
        if (error instanceof multer.MulterError) {
          return res.status(400).json({ message: 'Revisa la cantidad de adjuntos y usa los campos del formulario.' });
        }
        return next(error);
      } finally {
        if (staging) await fs.rm(staging, { recursive: true, force: true }).catch(error => registrarFallo(req, 'limpiar_temporales', error));
        delete req.uploadStaging;
      }
      return next();
    };
  }
}

module.exports = Filer;
